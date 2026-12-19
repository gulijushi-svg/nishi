package com.fengkao.timetable.ui.pickup

import androidx.lifecycle.ViewModel
import com.fengkao.timetable.data.pickup.PlatformRegistry
import com.fengkao.timetable.data.pickup.SessionRepository
import com.fengkao.timetable.data.pickup.model.Credential
import com.fengkao.timetable.data.pickup.model.IdentityCode
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.PlatformError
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
    val needsActivation: Boolean = false,
) {
    val selected: Platform get() = entry.platform
}

class IdCodeViewModel(
    private val registry: PlatformRegistry,
    private val session: SessionRepository,
    private val now: () -> Long = System::currentTimeMillis,
) : ViewModel() {
    val loginStates = session.loginStates
    private data class Request(val entry: IdentityEntry, val revision: Long = 0) {
        val platform get() = entry.platform
    }
    private val request = MutableStateFlow(Request(
        IdentityEntry.primary(ID_CODE_PLATFORMS.firstOrNull { it in session.credentials.value } ?: Platform.SF),
    ))
    private var lastSeenAccounts = session.credentials.value.mapValues { it.value.capturedAt }
    private val _state = MutableStateFlow(IdCodeUiState(request.value.entry))
    val state = _state.asStateFlow()

    fun select(platform: Platform) = select(IdentityEntry.primary(platform))

    fun select(entry: IdentityEntry) {
        if (entry == request.value.entry) return
        _state.value = IdCodeUiState(entry, loading = true)
        request.value = Request(entry, revision = request.value.revision + 1)
    }

    fun refresh() {
        if (!_state.value.loading) request.value = request.value.copy(revision = request.value.revision + 1)
    }

    /** 由界面的 RESUMED 生命周期托管。切平台、换号、离开页面均取消旧请求和倒计时。 */
    suspend fun showWhileVisible() {
        // 从账号管理返回时优先显示新登录的平台，已有选择仍可用时保留用户选择。
        val accounts = session.credentials.value
        val available = ID_CODE_PLATFORMS.filter { it in accounts && loginStates.value[it]?.needRelogin != true }
        val recent = available.filter { lastSeenAccounts[it] != accounts[it]?.capturedAt }
            .maxByOrNull { accounts.getValue(it).capturedAt }
        lastSeenAccounts = accounts.mapValues { it.value.capturedAt }
        val preferred = recent ?: request.value.platform.takeIf { it in available } ?: available.firstOrNull()
        if (preferred != null && preferred != request.value.platform) select(preferred)
        try {
            combine(request, session.credentials, session.loginStates) { req, creds, states ->
                Triple(req, creds[req.platform]?.capturedAt, states[req.platform]?.needRelogin == true)
            }.distinctUntilChanged().collectLatest { (req, capturedAt, expired) ->
                val platform = req.platform
                val cred = session.credentials.value[platform]
                if (cred == null || expired || cred.capturedAt != capturedAt) {
                    _state.value = IdCodeUiState(req.entry, error = if (expired) "登录已失效，请重新登录" else null)
                    return@collectLatest
                }
                while (true) {
                    val current = session.credentials.value[platform]?.takeIf { it.capturedAt == capturedAt } ?: break
                    val loading = IdCodeUiState(req.entry, loggedIn = true, loading = true)
                    _state.value = loading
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
                        _state.value = loading.copy(
                            loading = false, loggedIn = e !is PlatformError.NeedRelogin,
                            needsActivation = platform == Platform.TAOBAO && e is PlatformError.NeedActivate,
                            error = when (e) {
                                is PlatformError.NeedRelogin -> "登录已失效，请重新登录"
                                is PlatformError.NeedActivate -> "请用同一淘宝账号，在菜鸟确认本人的收件手机号和取件授权。"
                                is PlatformError.ParseFailed -> "平台暂未提供可用的${req.entry.title}，请稍后重试。"
                                is PlatformError.RateLimited -> "请求过于频繁，请稍后再试"
                                else -> "获取身份码失败，请检查网络后刷新"
                            },
                        )
                        break
                    }
                    currentCoroutineContext().ensureActive()
                    if (!session.isCurrent(current) || request.value != req) break
                    if (code.platform != platform || code.content.isBlank() || code.content.length > 512 ||
                        code.content.equals("null", ignoreCase = true) || (code.expireAt ?: Long.MAX_VALUE) <= now()
                    ) {
                        _state.value = loading.copy(loading = false, error = "身份码无效或已过期，请手动刷新")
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
                        _state.value = loading.copy(loading = false, code = code, seconds = 1 + (remaining - 1) / 1000)
                        delay(minOf(1000L, remaining))
                    }
                }
            }
        } finally {
            _state.value = IdCodeUiState(request.value.entry)
        }
    }

    private fun rememberSegment(cred: Credential, code: IdentityCode) {
        val segment = code.content.substringAfter(SfAdapter.ACS, "")
        // 缓存可选，密钥库暂时不可用时仍可显示本次获取的有效码。
        runCatching { session.rememberSfSegment(cred, segment) }
    }
}
