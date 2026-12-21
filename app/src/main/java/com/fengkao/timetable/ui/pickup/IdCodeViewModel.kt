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
import com.fengkao.timetable.data.pickup.model.StationRequirement
import com.fengkao.timetable.data.pickup.platform.sf.SfAdapter
import com.fengkao.timetable.data.pickup.platform.taobao.CainiaoOutboundProvider
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged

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
    private val _state = MutableStateFlow(decorate(IdCodeUiState(request.value.entry)))
    val state = _state.asStateFlow()

    /** Account screen CTA is an explicit choice. Do not auto-select a different newly added platform. */
    fun openCainiao() {
        lastSeenAccounts = session.credentials.value.mapValues { it.value.capturedAt }
        if (IdentityEntry.CAINIAO !in identityChoices.current().enabled) {
            setEntryEnabled(IdentityEntry.CAINIAO, true)
        }
        select(IdentityEntry.CAINIAO)
    }

    fun returnFromStationWeb() {
        webForSelection = null
        awaitingLogin = false
        seenTaobao = session.credentials.value[Platform.TAOBAO]
        session.invalidateVerification(Platform.TAOBAO)
        lastSeenAccounts = session.credentials.value.mapValues { it.value.capturedAt }
        manuallySelected = true
        savedState?.set("identityEntry", IdentityEntry.CAINIAO.name)
        persistDefault(IdentityEntry.CAINIAO)
        if (request.value.entry == IdentityEntry.CAINIAO) request.value = request.value.copy(revision = request.value.revision + 1)
        else changeEntry(IdentityEntry.CAINIAO)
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
        persistDefault(entry)
        select(entry)
    }

    fun setEntryEnabled(entry: IdentityEntry, enabled: Boolean) {
        val current = identityChoices.current()
        if (!enabled && current.enabled.size <= 1) return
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
        val enabled = if (entry in current.enabled) current.enabled else current.enabled + entry
        identityChoices.save(IdentityChoice(enabled, entry))
        _state.value = decorate(_state.value)
    }

    private fun changeEntry(entry: IdentityEntry) {
        if (entry == request.value.entry) {
            _state.value = decorate(_state.value)
            return
        }
        _state.value = decorate(IdCodeUiState(entry, loading = true))
        request.value = Request(entry, revision = request.value.revision + 1)
    }

    fun refresh() {
        webForSelection = null
        if (!_state.value.loading) request.value = request.value.copy(revision = request.value.revision + 1)
    }

    /** 由界面的 RESUMED 生命周期托管。切平台、换号、离开页面均取消旧请求和倒计时。 */
    suspend fun showWhileVisible() {
        applyStoredChoice()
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
                Triple(req, creds[req.platform]?.capturedAt, states[req.platform]?.needRelogin == true)
            }.distinctUntilChanged().collectLatest { (req, capturedAt, expired) ->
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
                    _state.value = decorate(IdCodeUiState(req.entry, error = if (expired) "登录已失效，请重新登录" else null))
                    return@collectLatest
                }
                while (true) {
                    val current = session.credentials.value[platform]?.takeIf { it.capturedAt == capturedAt } ?: break
                    // Platform preferences may change during the request or the countdown.
                    val loading = IdCodeUiState(req.entry, loggedIn = true, loading = true)
                    _state.value = decorate(loading)
                    val code = try {
                        val adapter = registry.adapters.getValue(platform)
                        if (req.entry == IdentityEntry.CAINIAO) {
                            val provider = adapter as? CainiaoOutboundProvider
                                ?: throw PlatformError.ParseFailed(platform, "当前版本不支持菜鸟出库码")
                            provider.fetchCainiaoOutbound(current)
                        } else adapter.fetchIdentityCode(current)
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        currentCoroutineContext().ensureActive()
                        if (!session.isCurrent(current) || request.value != req) break
                        if (e is PlatformError.NeedRelogin) session.markChecked(current, false)
                        _state.value = decorate(loading.copy(
                            loading = false, loggedIn = e !is PlatformError.NeedRelogin,
                            offerStationWeb = allowWeb && e is PlatformError.NeedActivate &&
                                e.requirement in setOf(StationRequirement.CHECK_WEB, StationRequirement.VERIFICATION),
                            requirement = (e as? PlatformError.NeedActivate)?.requirement
                                ?.takeIf { platform == Platform.TAOBAO },
                            error = when (e) {
                                is PlatformError.NeedRelogin -> "登录已失效，请重新登录"
                                is PlatformError.NeedActivate -> if (platform == Platform.TAOBAO) e.requirement.instructions(req.entry)
                                    else "请在官方应用完成取件授权"
                                is PlatformError.ParseFailed -> "平台暂未提供可用的${req.entry.title}，请稍后重试。"
                                is PlatformError.RateLimited -> "请求过于频繁，请稍后再试"
                                else -> "获取身份码失败，请检查网络后刷新"
                            },
                        ))
                        break
                    }
                    currentCoroutineContext().ensureActive()
                    if (!session.isCurrent(current) || request.value != req) break
                    allowWeb = false
                    if (code.platform != platform || code.content.isBlank() || code.content.length > 512 ||
                        code.content.equals("null", ignoreCase = true) || (code.expireAt ?: Long.MAX_VALUE) <= now()
                    ) {
                        _state.value = decorate(loading.copy(loading = false, error = "身份码无效或已过期，请手动刷新"))
                        break
                    }
                    if (platform == Platform.SF) {
                        // 本地生成的码不能证明服务端会话仍有效。
                        if (current.extra["staticSeg"] == null) rememberSegment(current, code)
                    } else session.markChecked(current, true)
                    val deadline = code.expireAt ?: (now() + 180_000L)
                    while (true) {
                        val remaining = deadline - now()
                        if (remaining <= 0) break
                        _state.value = decorate(loading.copy(loading = false, code = code, seconds = 1 + (remaining - 1) / 1000))
                        delay(minOf(1000L, remaining))
                    }
                }
            }
        } finally {
            _state.value = decorate(IdCodeUiState(request.value.entry))
        }
    }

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
        return state.copy(enabledEntries = choice.orderedEnabled(), defaultEntry = choice.defaultEntry)
    }

    private fun rememberSegment(cred: Credential, code: IdentityCode) {
        val segment = code.content.substringAfter(SfAdapter.ACS, "")
        // 缓存可选，密钥库暂时不可用时仍可显示本次获取的有效码。
        runCatching { session.rememberSfSegment(cred, segment) }
    }
}
