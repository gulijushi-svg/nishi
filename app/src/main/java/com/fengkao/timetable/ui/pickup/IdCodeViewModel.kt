package com.fengkao.timetable.ui.pickup

import com.fengkao.timetable.data.pickup.StationLease
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import com.fengkao.timetable.data.pickup.PlatformRegistry
import com.fengkao.timetable.data.pickup.SessionRepository
import com.fengkao.timetable.data.pickup.model.Credential
import com.fengkao.timetable.data.pickup.model.IdentityCode
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.PlatformError
import com.fengkao.timetable.data.pickup.model.PlatformLoginState
import com.fengkao.timetable.data.pickup.model.StationRequirement
import com.fengkao.timetable.data.pickup.platform.sf.SfAdapter
import com.fengkao.timetable.data.pickup.platform.taobao.CainiaoOutboundProvider
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch

val ID_CODE_PLATFORMS: List<Platform> = listOf(Platform.SF, Platform.TAOBAO, Platform.PDD)

/** 账号有三个，驿站可扫描的码有四种。菜鸟单独出码，不重复保存淘宝账号。 */
enum class IdentityEntry(val platform: Platform, val label: String, val title: String) {
    SF(Platform.SF, "顺丰", "顺丰身份码"),
    TAOBAO(Platform.TAOBAO, "淘宝", "淘宝身份码"),
    CAINIAO(Platform.TAOBAO, "菜鸟", "菜鸟出库码"),
    PDD(Platform.PDD, "拼多多", "拼多多身份码");

    companion object {
        fun primary(platform: Platform): IdentityEntry = entries.first { it.platform == platform }
    }
}

data class IdCodeUiState(
    val entry: IdentityEntry,
    val code: IdentityCode? = null,
    val loggedIn: Boolean = false,
    val loading: Boolean = false,
    val error: String? = null,
    val seconds: Long? = null,
    val requirement: StationRequirement? = null,
    val offerStationWeb: Boolean = false,
    val enabledEntries: List<IdentityEntry> = IdentityEntry.entries.toList(),
    val defaultEntry: IdentityEntry? = null,
    val refreshNoticeId: Long = 0L,
    // Only the login that owns the in-page browser. Never hold a WebView or web barcode here.
    val inlineCainiaoOwner: Long? = null,
) {
    val selected: Platform get() = entry.platform
    val needsActivation: Boolean get() = requirement != null

    val stationLabel: String? get() = when (requirement) {
        StationRequirement.PROFILE -> "暂无档案"
        StationRequirement.MOBILE -> "待绑手机"
        StationRequirement.VERIFICATION -> "待验证"
        StationRequirement.AUTHORIZATION -> "待授权"
        StationRequirement.CHECK_WEB -> "看网页"
        null -> null
    }

    val title: String get() = when {
        loading -> entry.loadingMessage()
        requirement == StationRequirement.MOBILE -> "请绑定本人收件手机号"
        requirement == StationRequirement.PROFILE -> if (entry == IdentityEntry.TAOBAO)
            "淘宝暂未查到驿站档案" else "菜鸟暂未查到驿站档案"
        requirement == StationRequirement.CHECK_WEB -> "请在菜鸟网页查看出库码"
        requirement == StationRequirement.VERIFICATION -> "菜鸟要求验证当前账号"
        needsActivation -> "请先确认菜鸟取件授权"
        else -> entry.title
    }
}

internal fun StationRequirement.instructions(entry: IdentityEntry): String = when (this) {
    StationRequirement.PROFILE -> if (entry == IdentityEntry.TAOBAO)
        "淘宝身份码和菜鸟出库码分开查询。你可以直接切到菜鸟查看。"
    else "请在菜鸟官方网页核对收件账号。如果网页已出码，可直接出示。"
    StationRequirement.MOBILE -> "在官方网页核对本人收件手机号，按提示完成绑定。"
    StationRequirement.VERIFICATION -> "请在官方网页核对收件账号。已认证且能看到出库码时，可直接出示。"
    StationRequirement.AUTHORIZATION -> "请在官方网页核对收件手机号，按提示确认取件授权。"
    StationRequirement.CHECK_WEB -> "泥石暂时无法确认认证状态。网页已出码时可直接使用，无需重复绑定。"
}

class IdCodeViewModel(
    private val registry: PlatformRegistry,
    private val session: SessionRepository,
    private val savedState: SavedStateHandle? = null,
    private val identityChoices: IdentityChoiceController = IdentityChoiceController.transient(),
    private val now: () -> Long = System::currentTimeMillis,
) : ViewModel() {
    val loginStates = session.loginStates
    val identityChoice = identityChoices.choice
    internal val stationAccount get() = session.credentials.value[Platform.TAOBAO]?.capturedAt
    private data class Request(val entry: IdentityEntry, val revision: Long = 0) {
        val platform get() = entry.platform
    }
    /** 仅留在内存中的未过期码缓存。淘宝身份码和菜鸟出库码按 IdentityEntry 分开保存，绝不落盘。 */
    private data class CachedIdentityCode(
        val ownerCapturedAt: Long,
        val code: IdentityCode,
        val deadline: Long,
    )
    // The OS may recreate this screen after an official app visit. Only remember the tab, never the code.
    private val initialChoice = identityChoices.current()
    private val initialResolved = resolveInitialIdentityEntry(
        savedState?.get<String>("identityEntry"),
        initialChoice,
        session.credentials.value.keys,
    )
    private val restoredEntry = initialResolved.first
    private val request = MutableStateFlow(Request(restoredEntry))
    private var manuallySelected = initialResolved.second
    // The user's request for Cainiao can span a login. Never automatically continue
    // to a different owner, a background retry or a renewed barcode.
    private var awaitingLogin = false
    private var seenTaobao = session.credentials.value[Platform.TAOBAO]
    private var webForSelection: Long? = null
    private var lastSeenAccounts = session.credentials.value.mapValues { it.value.capturedAt }
    private val cachedCodes = mutableMapOf<IdentityEntry, CachedIdentityCode>()
    private data class InlineStation(val owner: Long, val requirement: StationRequirement) {
        fun asState() = IdCodeUiState(
            entry = IdentityEntry.CAINIAO,
            loggedIn = true,
            requirement = requirement,
            error = requirement.instructions(IdentityEntry.CAINIAO),
        )
    }
    private var inlineStation: InlineStation? = null
    private var refreshRequestedRevision: Long? = null
    private var refreshNoticeSeq: Long = 0L
    private val _state = MutableStateFlow(decorate(IdCodeUiState(request.value.entry)))
    val state = _state.asStateFlow()
    internal fun snapshotWithoutSeconds(): IdCodeUiState = _state.value.copy(seconds = null)

    override fun onCleared() {
        inlineStation = null
        cachedCodes.clear()
        super.onCleared()
    }

    /** Account screen CTA is an explicit choice. Do not auto-select a different newly added platform. */
    fun openCainiao() {
        lastSeenAccounts = session.credentials.value.mapValues { it.value.capturedAt }
        if (IdentityEntry.CAINIAO !in identityChoices.current().enabled) {
            setEntryEnabled(IdentityEntry.CAINIAO, true)
        }
        select(IdentityEntry.CAINIAO)
    }

    fun returnFromStationWeb() {
        inlineStation = null
        webForSelection = null
        awaitingLogin = false
        seenTaobao = session.credentials.value[Platform.TAOBAO]
        session.invalidateVerification(Platform.TAOBAO)
        lastSeenAccounts = session.credentials.value.mapValues { it.value.capturedAt }
        manuallySelected = true
        savedState?.set("identityEntry", IdentityEntry.CAINIAO.name)
        persistDefault(IdentityEntry.CAINIAO)
        cachedCodes.remove(IdentityEntry.CAINIAO)
        val nextRev = request.value.revision + 1
        refreshRequestedRevision = nextRev
        if (request.value.entry == IdentityEntry.CAINIAO) {
            request.value = request.value.copy(revision = nextRev)
        } else {
            changeEntry(IdentityEntry.CAINIAO, nextRev)
        }
    }

    fun consumeStationWeb(): Boolean {
        val current = _state.value
        if (!current.offerStationWeb) return false
        _state.value = current.copy(offerStationWeb = false)
        return true
    }

    fun select(platform: Platform) = select(IdentityEntry.primary(platform))

    fun select(entry: IdentityEntry) {
        val enabled = identityChoices.current().enabled
        val target = entry.takeIf { it in enabled } ?: identityChoices.current().orderedEnabled().first()
        manuallySelected = true
        seenTaobao = session.credentials.value[Platform.TAOBAO]
        awaitingLogin = target == IdentityEntry.CAINIAO && seenTaobao == null
        webForSelection = stationAccount?.takeIf {
            target == IdentityEntry.CAINIAO && session.loginStates.value[Platform.TAOBAO]?.needRelogin != true
        }
        savedState?.set("identityEntry", target.name)
        persistDefault(target)
        changeEntry(target)
    }

    fun setDefaultEntry(entry: IdentityEntry) {
        if (entry !in identityChoices.current().enabled) return
        select(entry)
    }

    fun setEntryEnabled(entry: IdentityEntry, enabled: Boolean) {
        val current = identityChoices.current()
        if (!enabled && current.enabled.size <= 1) return
        if (!enabled) cachedCodes.remove(entry)
        if (!enabled && entry == IdentityEntry.CAINIAO) inlineStation = null
        val nextEnabled = if (enabled) current.enabled + entry else current.enabled - entry
        var nextDefault = current.defaultEntry
        if (nextDefault != null && nextDefault !in nextEnabled) {
            nextDefault = IdentityEntry.entries.first { it in nextEnabled }
        }
        identityChoices.save(IdentityChoice(nextEnabled, nextDefault))
        val selected = request.value.entry
        if (selected !in nextEnabled) {
            select(IdentityEntry.entries.first { it in nextEnabled })
        } else {
            _state.value = decorate(_state.value)
        }
    }

    private fun persistDefault(entry: IdentityEntry) {
        val current = identityChoices.current()
        if (current.defaultEntry == entry && entry in current.enabled) return
        val enabled = if (entry in current.enabled) current.enabled else current.enabled + entry
        identityChoices.save(IdentityChoice(enabled, entry))
        _state.value = decorate(_state.value)
    }

    private fun changeEntry(entry: IdentityEntry, nextRevision: Long = request.value.revision + 1) {
        if (entry == request.value.entry) {
            _state.value = decorate(_state.value)
            return
        }
        pruneCache(session.credentials.value, session.loginStates.value)
        val cached = validCachedCode(entry)
        val station = inlineStation?.takeIf { entry == IdentityEntry.CAINIAO }
        val nextState = if (station != null) {
            station.asState()
        } else if (cached != null) {
            IdCodeUiState(
                entry = entry,
                code = cached.code,
                loggedIn = true,
                loading = false,
                seconds = remainingSeconds(cached.deadline - now()),
            )
        } else {
            val loggedIn = session.credentials.value[entry.platform] != null &&
                session.loginStates.value[entry.platform]?.needRelogin != true
            IdCodeUiState(entry, loggedIn = loggedIn, loading = loggedIn)
        }
        _state.value = decorate(nextState)
        request.value = Request(entry, revision = nextRevision)
    }

    fun refresh() {
        webForSelection = null
        val currentRev = request.value.revision
        if (!_state.value.loading && refreshRequestedRevision != currentRev) {
            val nextRev = currentRev + 1
            refreshRequestedRevision = nextRev
            request.value = request.value.copy(revision = nextRev)
        }
    }

    /** 由界面的 RESUMED 生命周期托管。切平台保留未过期码，换号、退出或登录失效立即清码，离开页面停止后台请求。 */
    suspend fun showWhileVisible(useInlineCainiao: Boolean = false) {
        applyStoredChoice()
        pruneCache(session.credentials.value, session.loginStates.value)
        // 从账号管理返回时优先显示新登录的平台，已有选择仍可用时保留用户选择。
        val accounts = session.credentials.value
        val enabled = identityChoices.current().enabled
        val available = ID_CODE_PLATFORMS.filter { platform ->
            platform in accounts && loginStates.value[platform]?.needRelogin != true &&
                entryForPlatform(platform, enabled) != null
        }
        val recent = available.filter { lastSeenAccounts[it] != accounts[it]?.capturedAt }
            .maxByOrNull { accounts.getValue(it).capturedAt }
        lastSeenAccounts = accounts.mapValues { it.value.capturedAt }
        // 如果用户刚选了菜鸟，取消登录、切后台或会话失效都不能偷偷切到另一家的码。
        val preferred = recent ?: request.value.platform.takeIf { manuallySelected || it in available }
            ?: available.firstOrNull()
        if (preferred != null && preferred != request.value.platform) {
            val next = entryForPlatform(preferred, enabled) ?: IdentityEntry.primary(preferred)
            if (next in enabled) {
                manuallySelected = false
                savedState?.remove<String>("identityEntry")
                changeEntry(next)
            }
        } else if (request.value.entry !in enabled) {
            val fallback = identityChoices.current().defaultEntry
                ?: identityChoices.current().orderedEnabled().first()
            changeEntry(fallback)
        }
        try {
            combine(request, session.credentials, session.loginStates) { req, creds, states ->
                pruneCache(creds, states)
                Triple(req, creds[req.platform]?.capturedAt, states[req.platform]?.needRelogin == true)
            }.distinctUntilChanged().collectLatest { (req, capturedAt, expired) ->
                if (req != request.value) return@collectLatest
                var manualRefresh = refreshRequestedRevision == req.revision
                if (manualRefresh) refreshRequestedRevision = null
                val platform = req.platform
                val cred = session.credentials.value[platform]
                val selectedStation = req.entry == IdentityEntry.CAINIAO
                val newLogin = selectedStation && cred != null && !expired &&
                    capturedAt != seenTaobao?.capturedAt &&
                    (awaitingLogin || StationLease.sameOwner(cred, seenTaobao))
                var allowWeb = selectedStation && capturedAt != null &&
                    (webForSelection == capturedAt || newLogin)
                if (selectedStation && cred?.capturedAt == capturedAt) {
                    seenTaobao = cred
                    if (cred != null) awaitingLogin = false
                }
                webForSelection = null
                if (cred == null || expired || cred.capturedAt != capturedAt) {
                    evictPlatform(platform)
                    _state.value = decorate(IdCodeUiState(req.entry, error = if (expired) "登录已失效，请重新登录" else null))
                    return@collectLatest
                }
                // A timer can resume after select() but before collectLatest cancels its job.
                // Gate both countdowns and network completions on the current selection and login.
                fun stillSelected() = request.value == req && session.isCurrent(cred) &&
                    loginStates.value[platform]?.needRelogin != true

                val station = inlineStation
                if (selectedStation && !manualRefresh && station != null && station.owner == capturedAt) {
                    _state.value = decorate(station.asState())
                    return@collectLatest
                }
                while (stillSelected()) {
                    val current = session.credentials.value[platform]?.takeIf { it.capturedAt == capturedAt } ?: break
                    val cached = validCachedCode(req.entry, capturedAt)
                    val activeCode: CachedIdentityCode
                    var refreshError: String? = null
                    var noticeId = _state.value.refreshNoticeId
                    if (!manualRefresh && cached != null) {
                        activeCode = cached
                        allowWeb = false
                    } else {
                        val preserved = cached?.takeIf { manualRefresh }
                        manualRefresh = false
                        val initialRemaining = preserved?.let { it.deadline - now() } ?: 0L
                        // Platform preferences may change during the request or the countdown.
                        val initialLoading = if (preserved != null && initialRemaining > 0L) {
                            IdCodeUiState(
                                entry = req.entry,
                                code = preserved.code,
                                loggedIn = true,
                                loading = true,
                                seconds = remainingSeconds(initialRemaining),
                                refreshNoticeId = noticeId,
                            )
                        } else {
                            IdCodeUiState(req.entry, loggedIn = true, loading = true)
                        }
                        _state.value = decorate(initialLoading)
                        val fetchedResult: Result<IdentityCode> = coroutineScope {
                            // Keep ticking the existing code during manual refresh; drop immediately if it expires mid-request.
                            val expiryGuard = if (preserved != null) {
                                launch {
                                    while (stillSelected()) {
                                        val left = preserved.deadline - now()
                                        if (left <= 0L) {
                                            evictIfSame(req.entry, preserved)
                                            _state.value = decorate(
                                                IdCodeUiState(req.entry, loggedIn = true, loading = true),
                                            )
                                            break
                                        }
                                        val secs = remainingSeconds(left)
                                        _state.value = decorate(
                                            IdCodeUiState(
                                                entry = req.entry,
                                                code = preserved.code,
                                                loggedIn = true,
                                                loading = true,
                                                seconds = secs,
                                                refreshNoticeId = noticeId,
                                            ),
                                        )
                                        delay(nextTickDelayMs(left, secs))
                                    }
                                }
                            } else null
                            try {
                                val adapter = registry.adapters.getValue(platform)
                                val fetched = if (req.entry == IdentityEntry.CAINIAO) {
                                    val provider = adapter as? CainiaoOutboundProvider
                                        ?: throw PlatformError.ParseFailed(platform, "当前版本不支持菜鸟出库码")
                                    provider.fetchCainiaoOutbound(current)
                                } else adapter.fetchIdentityCode(current)
                                Result.success(fetched)
                            } catch (e: CancellationException) {
                                throw e
                            } catch (e: Exception) {
                                Result.failure(e)
                            } finally {
                                expiryGuard?.cancel()
                            }
                        }
                        currentCoroutineContext().ensureActive()
                        if (!stillSelected()) break

                        val failure = fetchedResult.exceptionOrNull()
                        if (failure != null) {
                            if (failure is PlatformError.NeedRelogin) {
                                evictPlatform(platform)
                                session.markChecked(current, false)
                                _state.value = decorate(
                                    IdCodeUiState(
                                        entry = req.entry,
                                        loggedIn = false,
                                        loading = false,
                                        error = "登录已失效，请重新登录",
                                    ),
                                )
                                break
                            }
                            if (failure is PlatformError.NeedActivate) {
                                cachedCodes.remove(req.entry)
                                if (selectedStation && useInlineCainiao) {
                                    inlineStation = InlineStation(capturedAt, failure.requirement)
                                }
                                _state.value = decorate(
                                    IdCodeUiState(
                                        entry = req.entry,
                                        loggedIn = true,
                                        loading = false,
                                        offerStationWeb = allowWeb &&
                                            !useInlineCainiao &&
                                            failure.requirement in setOf(StationRequirement.CHECK_WEB, StationRequirement.VERIFICATION),
                                        requirement = failure.requirement.takeIf { platform == Platform.TAOBAO },
                                        error = if (platform == Platform.TAOBAO) failure.requirement.instructions(req.entry)
                                            else "请在官方应用完成取件授权",
                                    ),
                                )
                                break
                            }
                            val message = when (failure) {
                                is PlatformError.ParseFailed -> "平台暂未提供可用的${req.entry.title}，请稍后重试。"
                                is PlatformError.RateLimited -> "请求过于频繁，请稍后再试"
                                else -> "获取身份码失败，请检查网络后刷新"
                            }
                            val stillValid = preserved?.takeIf { now() < it.deadline }
                            if (stillValid != null) {
                                activeCode = stillValid
                                refreshError = message
                                noticeId = ++refreshNoticeSeq
                            } else {
                                if (preserved != null) evictIfSame(req.entry, preserved)
                                _state.value = decorate(
                                    IdCodeUiState(
                                        entry = req.entry,
                                        loggedIn = true,
                                        loading = false,
                                        error = message,
                                    ),
                                )
                                break
                            }
                        } else {
                            allowWeb = false
                            val code = fetchedResult.getOrThrow()
                            if (code.platform != platform ||
                                !canRenderIdentityCode(code.content, code.type) ||
                                (code.expireAt ?: Long.MAX_VALUE) <= now()
                            ) {
                                val message = "身份码无效或已过期，请手动刷新"
                                val stillValid = preserved?.takeIf { now() < it.deadline }
                                if (stillValid != null) {
                                    activeCode = stillValid
                                    refreshError = message
                                    noticeId = ++refreshNoticeSeq
                                } else {
                                    if (preserved != null) evictIfSame(req.entry, preserved)
                                    _state.value = decorate(
                                        IdCodeUiState(
                                            entry = req.entry,
                                            loggedIn = true,
                                            loading = false,
                                            error = message,
                                        ),
                                    )
                                    break
                                }
                            } else {
                                if (platform == Platform.SF) {
                                    // 本地生成的码不能证明服务端会话仍有效。
                                    if (current.extra["staticSeg"] == null) rememberSegment(current, code)
                                } else session.markChecked(current, true)
                                val deadline = code.expireAt ?: (now() + 180_000L)
                                if (selectedStation) inlineStation = null
                                activeCode = CachedIdentityCode(capturedAt, code, deadline)
                                cachedCodes[req.entry] = activeCode
                            }
                        }
                    }

                    while (stillSelected()) {
                        val remaining = activeCode.deadline - now()
                        if (remaining <= 0L) {
                            evictIfSame(req.entry, activeCode)
                            // 过期后立即清掉旧码并收起全屏层，再在前台可见时重新取码。
                            _state.value = decorate(IdCodeUiState(req.entry, loggedIn = true, loading = false))
                            break
                        }
                        val secs = remainingSeconds(remaining)
                        _state.value = decorate(
                            IdCodeUiState(
                                entry = req.entry,
                                code = activeCode.code,
                                loggedIn = true,
                                loading = false,
                                error = refreshError,
                                seconds = secs,
                                refreshNoticeId = noticeId,
                            ),
                        )
                        delay(nextTickDelayMs(remaining, secs))
                    }
                }
            }
        } finally {
            inlineStation = null
            pruneCache(session.credentials.value, session.loginStates.value)
            _state.value = decorate(IdCodeUiState(request.value.entry))
        }
    }

    internal fun releaseHiddenStation(owner: Long) {
        if (request.value.entry != IdentityEntry.CAINIAO && inlineStation?.owner == owner) {
            inlineStation = null
            _state.value = decorate(_state.value)
        }
    }

    private fun pruneCache(
        credentials: Map<Platform, Credential>,
        loginStates: Map<Platform, PlatformLoginState>,
    ) {
        val station = inlineStation
        if (station != null && (credentials[Platform.TAOBAO]?.capturedAt != station.owner ||
                loginStates[Platform.TAOBAO]?.needRelogin == true ||
                IdentityEntry.CAINIAO !in identityChoices.current().enabled)
        ) {
            inlineStation = null
            // An account can also be revoked while another platform is selected.
            _state.value = decorate(_state.value)
        }
        val currentNow = now()
        val iterator = cachedCodes.entries.iterator()
        while (iterator.hasNext()) {
            val (entry, cached) = iterator.next()
            val cred = credentials[entry.platform]
            val needRelogin = loginStates[entry.platform]?.needRelogin == true
            if (cred == null || needRelogin || cred.capturedAt != cached.ownerCapturedAt || cached.deadline <= currentNow) {
                iterator.remove()
            }
        }
    }

    private fun validCachedCode(entry: IdentityEntry, expectedCapturedAt: Long? = null): CachedIdentityCode? {
        val cached = cachedCodes[entry] ?: return null
        val cred = session.credentials.value[entry.platform]
        val needRelogin = session.loginStates.value[entry.platform]?.needRelogin == true
        val ownerOk = cred != null && !needRelogin &&
            cred.capturedAt == cached.ownerCapturedAt &&
            (expectedCapturedAt == null || expectedCapturedAt == cached.ownerCapturedAt)
        if (!ownerOk || cached.deadline <= now()) {
            cachedCodes.remove(entry)
            return null
        }
        return cached
    }

    private fun evictPlatform(platform: Platform) {
        if (platform == Platform.TAOBAO) inlineStation = null
        val iterator = cachedCodes.entries.iterator()
        while (iterator.hasNext()) {
            if (iterator.next().key.platform == platform) iterator.remove()
        }
    }

    private fun evictIfSame(entry: IdentityEntry, expected: CachedIdentityCode) {
        if (cachedCodes[entry] === expected) cachedCodes.remove(entry)
    }

    private fun remainingSeconds(remainingMs: Long): Long = 1L + (remainingMs - 1L) / 1000L

    private fun nextTickDelayMs(remainingMs: Long, displayedSeconds: Long): Long =
        (remainingMs - (displayedSeconds - 1L) * 1000L).coerceAtLeast(1L)

    private fun applyStoredChoice() {
        val stored = identityChoices.current()
        _state.value = decorate(_state.value)
        if (request.value.entry !in stored.enabled) {
            val fallback = stored.defaultEntry ?: stored.orderedEnabled().first()
            manuallySelected = true
            savedState?.set("identityEntry", fallback.name)
            changeEntry(fallback)
        }
    }

    private fun decorate(state: IdCodeUiState): IdCodeUiState {
        val choice = identityChoices.current()
        return state.copy(
            enabledEntries = choice.orderedEnabled(),
            defaultEntry = choice.defaultEntry,
            inlineCainiaoOwner = inlineStation?.owner,
        )
    }

    private fun rememberSegment(cred: Credential, code: IdentityCode) {
        val segment = code.content.substringAfter(SfAdapter.ACS, "")
        // 缓存可选，密钥库暂时不可用时仍可显示本次获取的有效码。
        runCatching { session.rememberSfSegment(cred, segment) }
    }
}
