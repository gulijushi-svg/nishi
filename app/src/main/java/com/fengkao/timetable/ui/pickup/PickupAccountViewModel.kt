package com.fengkao.timetable.ui.pickup

import com.fengkao.timetable.data.pickup.StationLease
import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.fengkao.timetable.data.pickup.PlatformRegistry
import com.fengkao.timetable.data.pickup.SessionRepository
import com.fengkao.timetable.data.pickup.model.Credential
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.PlatformLoginState
import com.fengkao.timetable.data.pickup.model.PlatformError
import com.fengkao.timetable.data.pickup.platform.taobao.TaobaoAdapter
import com.fengkao.timetable.data.pickup.platform.taobao.TaobaoLoginException
import com.fengkao.timetable.data.pickup.platform.taobao.TaobaoLoginIssue
import com.fengkao.timetable.data.pickup.platform.api.CapturedRequest
import com.fengkao.timetable.data.pickup.platform.api.PlatformAdapter
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

data class MineUiState(
    val loginStates: Map<Platform, PlatformLoginState> = emptyMap(),
    val message: String? = null,          // 操作结果提示（Toast/内联）
    val smsSentTo: String = "",          // 淘宝本次发码的手机号
    val busy: Boolean = false,
    // ---- 顺丰短信验证码登录（官方小程序链路，去 YYB，sf.md §2.5）----
    val sfSmsSentTo: String = "",        // 顺丰本次发码的手机号
    val sfGeetestOpen: Boolean = false,   // 顺丰极验滑块弹窗开启中（发码前先过验证，errorCode 70000）
    val sfSavedMobile: String = "",       // 已登录过的顺丰手机号，过期重登时自动回填
    // ---- 拼多多扫码登录（AUTH_LOGIN 扫码不踢 App 下线；54002 二次验证 Text 原生输码/其余 WebView 官方页）----
    val pddQrOpen: Boolean = false,       // 扫码登录弹窗开启中
    val pddQrContent: String? = null,     // 二维码内容（down_scan.html 链接，Compose 渲染成 QR）
    val pddQrHint: String? = null,        // 弹窗内提示文案（轮询中/已过期重刷/验证类型等）
    val pddSmsVerifySent: Boolean = false,// 二次验证为短信码且已下发（可输码）
    val pddVerifyUrl: String? = null,     // 非 Text 类型：官方验证页 URL（WebView 手动过）
    val pddQuiz: com.fengkao.timetable.data.pickup.platform.pdd.PddQrClient.QuizQuestion? = null, // type=101 知识验证题（原生弹窗作答）
    val pddQuizOrder: Int = 1,            // challenge_verify 的 question_order_number，提交后 +1
    val pddQuizMsg: String? = null,       // 答题反馈（答错提示等）
    // ---- 淘宝多账号选择（手机号绑定多个淘宝账号时，原生弹窗选择后收尾登录）----
    val tbAccounts: List<com.fengkao.timetable.data.pickup.platform.taobao.TbAccountOption> = emptyList(),
    // ---- 淘宝 iv 风控页 / 完整网页版登录兜底 ----
    val tbError: String? = null,
    val tbCheckOfficial: Boolean = false,
    val tbMobileSuffix: String? = null, // 仅作为登录账号线索，不能推断菜鸟主号
    val tbChecking: Boolean = false,
    val tbRiskUrl: String? = null,
    val tbRiskIsFullLogin: Boolean = false,
    val tbWebviewCookies: List<Pair<String, String>> = emptyList(), // (url, setCookie串) 预置注入
) {
    fun taobaoSmsHint(phone: String): String? {
        val suffix = taobaoMobileSuffix(smsSentTo) ?: return null
        return if (smsSentTo == phone) "验证码已发至尾号 $suffix，请填写最新的 4 位验证码"
        else "手机号已更改，请重新获取验证码"
    }

    fun canSubmitSms(platform: Platform, phone: String, code: String): Boolean {
        if (busy || !isPickupMobile(phone) || code.isBlank()) return false
        return when (platform) {
            Platform.TAOBAO -> phone == smsSentTo && validTaobaoCode(code)
            Platform.SF -> phone == sfSmsSentTo
            Platform.PDD -> false
        }
    }
}

internal fun validTaobaoCode(code: String) = code.length == 4 && code.all { it in '0'..'9' }

internal fun taobaoMobileSuffix(phone: String?): String? =
    phone?.trim()?.takeIf(::isPickupMobile)?.takeLast(4)

private fun isPickupMobile(phone: String) = phone.length == 11 && phone.startsWith('1') && phone.all { it in '0'..'9' }

class PickupAccountViewModel constructor(
    registry: PlatformRegistry,
    private val session: SessionRepository,
    private val pddQrClient: com.fengkao.timetable.data.pickup.platform.pdd.PddQrClient,
    private val appContext: Context,
) : ViewModel() {

    private val adapters: Map<Platform, PlatformAdapter> = registry.adapters
    internal val stationAccount get() = session.credentials.value[Platform.TAOBAO]?.capturedAt

    private val _state = MutableStateFlow(MineUiState())
    val state: StateFlow<MineUiState> = _state.asStateFlow()

    private var captchaPhone = ""

    init {
        // 持续消费 SessionRepository 的共享登录态（凭据恢复已移至 SessionRepository 构造）
        viewModelScope.launch {
            session.loginStates.collect { states ->
                if (states.isNotEmpty()) {
                    _state.value = _state.value.copy(loginStates = states)
                }
            }
        }
        // 自动记住上次登录的顺丰手机号，便于会话失效重登时一键回填
        viewModelScope.launch {
            session.credentials.collect { creds ->
                val savedPhone = creds[Platform.SF]?.extra?.get("mobile").orEmpty()
                val suffix = taobaoMobileSuffix(creds[Platform.TAOBAO]?.extra?.get("mobile"))
                _state.value = _state.value.copy(sfSavedMobile = savedPhone, tbMobileSuffix = suffix)
            }
        }
        session.consumeStorageWarning()?.let { warning ->
            _state.value = _state.value.copy(message = warning)
        }
        refreshLoginStates()
    }

    /**
     * 登录态总览：触发 SessionRepository.verifyAll（force 忽略 10 分钟节流），
     * 结果经 init 中的 collect 流回 UI。
     */
    fun refreshLoginStates(force: Boolean = false) {
        session.verifyAll(adapters, force = force)
    }

    /** WebView cookie 判定（PDD：出现 PDDAccessToken 即成功） */
    fun pddDetectLogin(cookies: Map<String, String>): Credential? =
        adapters.getValue(Platform.PDD).detectLoginSuccess(CapturedRequest("", "GET", emptyMap()), cookies)

    private val taobao: TaobaoAdapter get() = adapters.getValue(Platform.TAOBAO) as TaobaoAdapter

    private fun saveTaobao(credential: Credential, candidate: StationLease? = null) {
        val previous = StationLease.current(session.credentials.value[Platform.TAOBAO])
        try {
            session.upsertVerified(credential, candidate)
        } catch (_: Exception) {
            throw TaobaoLoginException(TaobaoLoginIssue.SAVE_FAILED)
        }
        val active = StationLease.current(session.credentials.value[Platform.TAOBAO])
        if (previous != null && active != previous) runCatching { StationWebSession.discard(appContext, previous) }
        lastTbUniqId = ""
        _state.value = _state.value.copy(
            busy = false, tbChecking = false, tbError = null, tbCheckOfficial = false,
            tbAccounts = emptyList(), tbRiskUrl = null, tbRiskIsFullLogin = false,
            tbWebviewCookies = emptyList(), smsSentTo = "", message = "淘宝登录成功",
        )
    }

    private fun showTaobaoError(error: Exception, fallback: String) {
        val issue = (error as? TaobaoLoginException)?.issue
        val prompt = when (error) {
            is TaobaoLoginException -> error.issue.prompt
            is PlatformError.NeedActivate -> "淘宝登录尚未确认。可在下方打开菜鸟官方网页，核对账号后再试。"
            is PlatformError.NetworkError -> "无法连接淘宝服务，请检查网络后重试"
            is PlatformError.RateLimited -> TaobaoLoginIssue.RATE_LIMIT.prompt
            is PlatformError.NeedRelogin -> TaobaoLoginIssue.SESSION_EXPIRED.prompt
            else -> fallback
        }
        val reset = error is PlatformError.NeedActivate || error is PlatformError.NeedRelogin ||
            _state.value.tbChecking || !taobao.hasPendingSms || issue in setOf(
                TaobaoLoginIssue.CODE_EXPIRED, TaobaoLoginIssue.SESSION_EXPIRED,
                TaobaoLoginIssue.ACCOUNT_SELECTION, TaobaoLoginIssue.INCOMPLETE,
                TaobaoLoginIssue.UNSUPPORTED_RESPONSE, TaobaoLoginIssue.VERIFY_ON_WEB,
                TaobaoLoginIssue.SAVE_FAILED,
            )
        if (reset) taobao.discardPendingLogin()
        _state.value = _state.value.copy(
            busy = false, tbChecking = false, tbCheckOfficial = error is PlatformError.NeedActivate,
            tbAccounts = emptyList(), tbRiskUrl = null, tbRiskIsFullLogin = false,
            tbWebviewCookies = emptyList(), tbError = prompt,
            smsSentTo = if (reset) "" else _state.value.smsSentTo,
        )
    }

    // ---------- 淘宝：短信登录 ----------

    fun sendTaobaoSms(phone: String) {
        if (_state.value.busy) return
        if (!isPickupMobile(phone)) {
            _state.value = _state.value.copy(message = "请输入 11 位手机号")
            return
        }
        _state.value = _state.value.copy(smsSentTo = "", tbCheckOfficial = false)
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, tbError = null, message = null)
            try {
                adapters.getValue(Platform.TAOBAO).sendSmsCode(phone)
                _state.value = _state.value.copy(busy = false, smsSentTo = phone, message = "验证码已发送")
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                showTaobaoError(e, "未能发出短信，请尝试淘宝网页登录")
            }
        }
    }

    // ---------- 拼多多：扫码登录（2026-09-29 全链逆向，54002 二次验证自动分派；短信登录已移除——会踢 App 下线）----------

    /** 扫码会话中间态（轮询 job + auth/ticket 参数） */
    private var pddQrJob: kotlinx.coroutines.Job? = null
    private var pddSecretKey = ""
    private var pddTicket = ""
    private var pddVat = ""
    private var pddSalt = ""

    /** 打开扫码弹窗并启动 gen → 轮询 → authTicket → 二次验证分派 全流程 */
    fun startPddQrLogin() {
        if (_state.value.busy) return
        dismissPddQr()
        _state.value = _state.value.copy(
            pddQrOpen = true, pddQrContent = null, pddQrHint = "正在生成二维码…",
            pddSmsVerifySent = false, pddVerifyUrl = null,
        )
        pddQrJob = viewModelScope.launch {
            try {
                genLoop@ while (kotlin.coroutines.coroutineContext.isActive) {
                    val qr = pddQrClient.genQr()
                    pddSecretKey = qr.secretKey
                    _state.value = _state.value.copy(
                        pddQrContent = qr.qrContent,
                        pddQrHint = "请用拼多多 App 扫码确认。仅在自己的设备上展示此码。",
                    )
                    // 轮询当前码（有效期实测 ~2 分钟；过期返回空串 → 重新 genQr）
                    val ticket = pollPddQr(qr.secretKey) ?: return@launch // 弹窗已关
                    if (ticket.isEmpty()) {
                        _state.value = _state.value.copy(pddQrContent = null, pddQrHint = "二维码已过期，正在刷新…")
                        continue@genLoop
                    }
                    pddTicket = ticket
                    _state.value = _state.value.copy(pddQrContent = null, pddQrHint = "已确认，正在登录…")
                    when (val auth = pddQrClient.authTicket(pddTicket, qr.secretKey)) {
                        is com.fengkao.timetable.data.pickup.platform.pdd.PddQrClient.AuthResult.Ok -> {
                            onPddQrSuccess(auth.credential)
                            return@launch
                        }
                        is com.fengkao.timetable.data.pickup.platform.pdd.PddQrClient.AuthResult.NeedVerify -> {
                            handlePddVerify(auth.verifyAuthToken)
                            return@launch
                        }
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                clearQrSession()
                _state.value = _state.value.copy(pddQrOpen = false, pddQrContent = null, pddQrHint = null, message = "扫码登录失败，请稍后重试")
            }
        }
    }

    /** 轮询单个二维码；弹窗被关返回 null，拿到 ticket 返回非空 */
    private suspend fun pollPddQr(secretKey: String): String? {
        while (kotlin.coroutines.coroutineContext.isActive) {
            if (!_state.value.pddQrOpen) return null
            when (val r = pddQrClient.checkQr(secretKey)) {
                is com.fengkao.timetable.data.pickup.platform.pdd.PddQrClient.CheckResult.Ticket -> return r.ticket
                is com.fengkao.timetable.data.pickup.platform.pdd.PddQrClient.CheckResult.Expired -> return "" // 触发重新 gen
                is com.fengkao.timetable.data.pickup.platform.pdd.PddQrClient.CheckResult.Waiting -> delay(3000)
            }
        }
        return null
    }

    /**
     * 54002 二次验证分派：vcPreCk → obtainCaptcha 拿服务端下发类型。
     * Text(1/2/3)：原生弹窗输码（不展示官方页面）；其他：WebView 官方验证页手动过。
     * obtainCaptcha 失败（如空 captcha_collect 被拒）→ 兜底转 WebView 官方页。
     */
    private suspend fun handlePddVerify(vat: String) {
        pddVat = vat
        var type = -1
        try {
            val pre = pddQrClient.vcPreCk(vat)
            pddSalt = pre.salt
            type = pddQrClient.obtainCaptcha(vat, pre.salt)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // 如无法获取短信验证类型，继续显示平台提供的其他验证方式。
        }
        if (type in 1..3) {
            _state.value = _state.value.copy(
                pddSmsVerifySent = true,
                pddQrHint = "安全验证：验证码已发送到绑定手机号，请输入短信验证码",
            )
        } else {
            // type=101 知识验证（选择题）：challengeCaptcha 拉题 → 原生弹窗作答 →
            // challengeVerify 提交（0=通过 3002=答错取下一题）→ authTicket(vat,1) 收尾。
            // 2026-10-21 CDP 抓包实测协议，全程 API 无 WebView。
            val quiz = try {
                pddQrClient.challengeCaptcha(vat, pddSalt)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                null
            }
            if (quiz != null) {
                _state.value = _state.value.copy(
                    pddQrHint = "安全验证：请在弹窗中选择正确答案",
                    pddQuiz = quiz,
                    pddQuizOrder = 1,
                    pddQuizMsg = null,
                )
                return
            }
            // 知识题拉取失败 → 兜底：换全新 vat 走 WebView 官方验证页
            pddVat = try {
                when (val again = pddQrClient.authTicket(pddTicket, pddSecretKey)) {
                    is com.fengkao.timetable.data.pickup.platform.pdd.PddQrClient.AuthResult.NeedVerify -> again.verifyAuthToken
                    is com.fengkao.timetable.data.pickup.platform.pdd.PddQrClient.AuthResult.Ok -> {
                        // 意外直接成功（服务端免验证了）：直接落库
                        onPddQrSuccess(again.credential)
                        return
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                vat
            }
            _state.value = _state.value.copy(
                pddQrOpen = false,
                pddVerifyUrl = pddVerifyPageUrl(),
                pddQrHint = null,
            )
        }
    }

    /** type=101 原生答题：提交所选选项 → 0=通过收尾 / 3002=答错自动取下一题 */
    fun pddAnswerQuiz(optionKeys: List<String>) {
        if (_state.value.busy || !_state.value.pddQrOpen) return
        val q = _state.value.pddQuiz ?: return
        pddQrJob = viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, pddQuizMsg = null)
            try {
                val code = pddQrClient.challengeVerify(
                    vat = pddVat,
                    salt = pddSalt,
                    questionId = q.questionId,
                    optionKeys = optionKeys,
                    questionOrderNumber = _state.value.pddQuizOrder,
                )
                when (code) {
                    0 -> {
                        // 全部答对，收尾换登录态
                        when (val auth = pddQrClient.authTicket(pddTicket, pddSecretKey, pddVat, 1)) {
                            is com.fengkao.timetable.data.pickup.platform.pdd.PddQrClient.AuthResult.Ok -> onPddQrSuccess(auth.credential)
                            is com.fengkao.timetable.data.pickup.platform.pdd.PddQrClient.AuthResult.NeedVerify ->
                                _state.value = _state.value.copy(
                                    busy = false,
                                    pddQuiz = null,
                                    message = "验证通过但服务端仍要求验证，请重新扫码",
                                )
                        }
                    }
                    3002 -> {
                        // 答错：服务端自动下发下一题
                        val next = pddQrClient.challengeCaptcha(pddVat, pddSalt)
                        _state.value = if (next != null) {
                            _state.value.copy(
                                busy = false,
                                pddQuiz = next,
                                pddQuizOrder = _state.value.pddQuizOrder + 1,
                                pddQuizMsg = "答案不正确，请再试一次",
                            )
                        } else {
                            _state.value.copy(busy = false, pddQuiz = null, message = "验证异常，请关闭后重新扫码")
                        }
                    }
                    else -> _state.value = _state.value.copy(
                        busy = false,
                        pddQuizMsg = "提交失败（code=$code），请重试",
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                _state.value = _state.value.copy(busy = false, pddQuizMsg = "提交失败，请检查网络后重试")
            }
        }
    }

    /** 官方二次验证页（bundle：verifyLogin QR 分支从 location.search 读
     *  VerifyAuthToken/secret_key/ticket/from，isFromQRCodeLogin = from==="qr_code_login"）。
     *  参数必须 URL 编码——ticket 含特殊字符时未编码会导致页面读到坏 ticket，收尾失败。 */
    private fun pddVerifyPageUrl(): String {
        fun q(v: String) = java.net.URLEncoder.encode(v, "UTF-8")
        val url = "https://mobile.yangkeduo.com/psnl_verification.html" +
            "?VerifyAuthToken=${q(pddVat)}&secret_key=${q(pddSecretKey)}" +
            "&ticket=${q(pddTicket)}&from=qr_code_login"
        return url
    }

    /** Text 二次验证：提交短信码 → userVerify → authTicket(status:1) 出 Cookie */
    fun pddVerifySms(code: String) {
        if (_state.value.busy || !_state.value.pddQrOpen || !_state.value.pddSmsVerifySent) return
        if (code.isBlank()) {
            _state.value = _state.value.copy(message = "请输入短信验证码")
            return
        }
        pddQrJob = viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, message = null)
            try {
                if (!pddQrClient.userVerify(pddVat, pddSalt, code)) {
                    _state.value = _state.value.copy(busy = false, message = "验证码校验未通过，请重试")
                    return@launch
                }
                when (val auth = pddQrClient.authTicket(pddTicket, pddSecretKey, pddVat, 1)) {
                    is com.fengkao.timetable.data.pickup.platform.pdd.PddQrClient.AuthResult.Ok -> {
                        onPddQrSuccess(auth.credential)
                    }
                    is com.fengkao.timetable.data.pickup.platform.pdd.PddQrClient.AuthResult.NeedVerify -> {
                        pddVat = auth.verifyAuthToken
                        _state.value = _state.value.copy(
                            busy = false, pddQrOpen = false, pddVerifyUrl = pddVerifyPageUrl(),
                        )
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                _state.value = _state.value.copy(busy = false, message = "验证失败，请检查网络后重试")
            }
        }
    }

    /** 非 Text 验证页通过后（WebView Cookie 出现 PDDAccessToken）的落库回调 */
    fun onPddWebViewCredential(cred: Credential) {
        if (_state.value.pddVerifyUrl == null || _state.value.busy) return
        pddQrJob?.cancel()
        _state.value = _state.value.copy(busy = true)
        pddQrJob = viewModelScope.launch {
            try {
                onPddQrSuccess(cred)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                _state.value = _state.value.copy(busy = false, pddVerifyUrl = null, message = "无法保存登录信息，请重试")
            }
        }
    }

    /**
     * 手动兜底：用户在官方验证页过完验证但页面收尾（auth/ticket status:1）未落 Cookie 时，
     * App 端按页面 bundle 同参补发（PddQrClient.authTicket）。
     */
    fun pddManualFinishVerify() {
        if (_state.value.busy || _state.value.pddVerifyUrl == null) return
        pddQrJob = viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, message = null)
            try {
                when (val auth = pddQrClient.authTicket(pddTicket, pddSecretKey, pddVat, 1)) {
                    is com.fengkao.timetable.data.pickup.platform.pdd.PddQrClient.AuthResult.Ok -> onPddQrSuccess(auth.credential)
                    is com.fengkao.timetable.data.pickup.platform.pdd.PddQrClient.AuthResult.NeedVerify -> {
                        _state.value = _state.value.copy(
                            busy = false,
                            message = "服务端仍要求验证（可能已过期），请关闭后重新扫码",
                        )
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                _state.value = _state.value.copy(busy = false, message = "收尾失败，请检查网络后重试")
            }
        }
    }

    fun pddDismissVerifyUrl() {
        dismissPddQr()
        _state.value = _state.value.copy(pddVerifyUrl = null, message = "已取消验证，可重新扫码")
    }

    private suspend fun onPddQrSuccess(cred: Credential) {
        if (!kotlin.coroutines.coroutineContext.isActive) return
        session.upsert(cred)
        clearQrSession()
        _state.value = _state.value.copy(
            busy = false, // 成功路径必须复位，否则全局按钮一直灰
            pddQrOpen = false, pddQrContent = null, pddQrHint = null,
            pddSmsVerifySent = false, pddQuiz = null, pddVerifyUrl = null, message = "拼多多登录成功",
        )
        refreshLoginStates()
    }

    private fun clearQrSession() {
        pddSecretKey = ""
        pddTicket = ""
        pddVat = ""
        pddSalt = ""
    }

    /** 关闭扫码弹窗，取消轮询 */
    fun dismissPddQr() {
        pddQrJob?.cancel()
        pddQrJob = null
        clearQrSession()
        _state.value = _state.value.copy(
            busy = false,
            pddQrOpen = false, pddQrContent = null, pddQrHint = null, pddSmsVerifySent = false, pddQuiz = null,
            pddVerifyUrl = null, pddQuizMsg = null, pddQuizOrder = 1,
        )
    }

    fun loginTaobao(phone: String, smsCode: String) {
        if (!_state.value.canSubmitSms(Platform.TAOBAO, phone, smsCode)) {
            _state.value = _state.value.copy(message = "请先获取验证码")
            return
        }
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, tbError = null, message = null)
            try {
                val adapter = taobao
                when (val r = adapter.smsLogin(phone, smsCode)) {
                    is TaobaoAdapter.SmsLoginResult.Done -> {
                        saveTaobao(r.cred)
                    }
                    is TaobaoAdapter.SmsLoginResult.NeedSelect -> {
                        // 手机号绑定多个淘宝账号：弹原生选择弹窗，选中后 tbSelectAccount 收尾
                        _state.value = _state.value.copy(busy = false, tbAccounts = r.accounts)
                    }
                    is TaobaoAdapter.SmsLoginResult.RiskCheck ->
                        enterTbRiskCheck(r.url)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                showTaobaoError(e, "未能完成短信登录，请使用淘宝网页登录")
            }
        }
    }

    /** 用户在弹窗中选中账号：continue.htm 收尾落登录态；命中 iv 风控页 → 弹 WebView 手动过 */
    private var lastTbUniqId: String = ""

    fun tbSelectAccount(uniqId: String) {
        if (_state.value.busy || _state.value.tbAccounts.none { it.uniqId == uniqId }) return
        lastTbUniqId = uniqId
        attemptSelectAccount()
    }

    private fun attemptSelectAccount() {
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, tbError = null, message = null)
            try {
                val adapter = taobao
                when (val r = adapter.selectAccount(lastTbUniqId)) {
                    is TaobaoAdapter.SelectResult.Done -> {
                        saveTaobao(r.cred)
                    }
                    is TaobaoAdapter.SelectResult.RiskCheck ->
                        enterTbRiskCheck(r.url)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                showTaobaoError(e, "未能登录所选账号，请使用淘宝网页登录")
            }
        }
    }

    /** 进入淘宝 iv 风控/身份验证流程：WebView 弹窗打开验证页，预置会话 Cookie；
     *  用户放行后（WebView 出现 cookie2/unb）tbRiskCheckPassed 合并 Cookie 收尾 */
    private fun enterTbRiskCheck(url: String) {
        val adapter = taobao
        val header = adapter.loginCookieHeader
        val rawPairs = header.split("; ").filter { it.contains("=") }
        val cookies = rawPairs.flatMap { kv ->
            val attrs = "$kv; Domain=.taobao.com; Path=/; Secure; SameSite=None"
            listOf(
                "https://www.taobao.com/" to attrs,
                "https://login.m.taobao.com/" to attrs,
            )
        }
        _state.value = _state.value.copy(
            busy = false,
            tbAccounts = emptyList(),
            tbRiskUrl = url,
            tbRiskIsFullLogin = false,
            tbWebviewCookies = cookies,
        )
    }

    /** 由淘宝官方页面完成手机号验证和账号选择。 */
    fun openTaobaoWebLogin() {
        if (_state.value.busy) return
        taobao.discardPendingLogin()
        lastTbUniqId = ""
        _state.value = _state.value.copy(
            busy = false,
            tbAccounts = emptyList(),
            tbError = null, tbCheckOfficial = false, smsSentTo = "",
            tbRiskUrl = adapters.getValue(Platform.TAOBAO).loginUrl(),
            tbRiskIsFullLogin = true,
            tbWebviewCookies = emptyList(),
            message = null,
        )
    }

    /** 风控/网页登录 WebView 检测到登录态 Cookie（cookie2/unb）后合并或直接建连收尾 */
    internal fun tbRiskCheckPassed(webviewCookieHeader: String, candidate: StationLease? = null) {
        // 同步置空 tbRiskUrl：多个轮询循环可能同时判定 PASSED，先挡掉后续重复调用
        val fullLogin = _state.value.tbRiskIsFullLogin
        if (!_state.value.tbRiskUrl.isNullOrEmpty()) {
            _state.value = _state.value.copy(tbRiskUrl = null, tbRiskIsFullLogin = false, tbChecking = true, busy = true)
        } else {
            candidate?.let { runCatching { StationWebSession.discard(appContext, it) } }
            return
        }
        viewModelScope.launch {
            var verified = false
            val before = stationAccount
            _state.value = _state.value.copy(busy = true, tbError = null, message = null)
            try {
                val adapter = taobao
                val cred = if (fullLogin) {
                    adapter.completeWebViewLogin(webviewCookieHeader)
                } else {
                    adapter.completeRiskCheck(webviewCookieHeader)
                }
                if (stationAccount != before) {
                    _state.value = _state.value.copy(busy = false, tbChecking = false)
                    return@launch
                }
                saveTaobao(cred, candidate.takeIf { fullLogin })
                verified = true
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                showTaobaoError(e, "淘宝未确认网页登录，请在官方页面完成验证后重试")
            } finally {
                if (!verified && candidate != null) runCatching { StationWebSession.discard(appContext, candidate) }
            }
        }
    }

    /** 关闭风控/网页登录 WebView 弹窗（放弃本次登录） */
    fun tbDismissRiskCheck() {
        if (_state.value.tbRiskUrl == null) return
        taobao.discardPendingLogin()
        lastTbUniqId = ""
        _state.value = _state.value.copy(
            smsSentTo = "",
            tbRiskUrl = null,
            tbRiskIsFullLogin = false,
            tbWebviewCookies = emptyList(),
            message = "已取消本次淘宝登录",
        )
    }

    /** 关闭多账号选择弹窗（取消登录） */
    fun tbDismissAccountSelect() {
        if (_state.value.busy) return
        taobao.discardPendingLogin()
        lastTbUniqId = ""
        _state.value = _state.value.copy(smsSentTo = "", tbAccounts = emptyList(), message = "已取消，可重新发送验证码")
    }

    // ---------- 顺丰：短信验证码登录（官方小程序链路，去 YYB，sf.md §2.5；发码前先过极验 v4）----------

    /** 步骤1：校验手机号并弹出极验滑块（服务端 errorCode 70000 = 发码必须携带 gt 四件套） */
    fun sfStartCaptcha(phone: String) {
        if (_state.value.busy) return
        if (!isPickupMobile(phone)) {
            _state.value = _state.value.copy(message = "请输入 11 位手机号")
            return
        }
        captchaPhone = phone
        _state.value = _state.value.copy(message = null, sfSmsSentTo = "", sfGeetestOpen = true)
    }

    /**
     * 步骤2：极验成功回调（SfGeetestDialog 桥回传 gt 四件套 JSON）→ 携带 gt 头发码。
     * pass_token 一次性：任何失败（验证未过/发码失败）都关弹窗，重试需重新过滑块。
     */
    fun sfOnCaptchaResult(dataJson: String) {
        val phone = captchaPhone
        captchaPhone = ""
        if (!isPickupMobile(phone) || _state.value.busy) {
            _state.value = _state.value.copy(message = "请重新获取验证码")
            return
        }
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true)
            try {
                val r = org.json.JSONObject(dataJson)
                val gt = mapOf(
                    "lot_number" to r.optString("lot_number"),
                    "captcha_output" to r.optString("captcha_output"),
                    "pass_token" to r.optString("pass_token"),
                    "gen_time" to r.optString("gen_time"),
                )
                if (gt.values.any { it.isEmpty() }) {
                    _state.value = _state.value.copy(busy = false, sfGeetestOpen = false, message = "验证未通过，请重试")
                    return@launch
                }
                val adapter = adapters.getValue(Platform.SF) as com.fengkao.timetable.data.pickup.platform.sf.SfAdapter
                adapter.sendSmsCode(phone, gt)
                _state.value = _state.value.copy(
                    busy = false, sfGeetestOpen = false, sfSmsSentTo = phone, message = "验证码已发送",
                )
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                _state.value = _state.value.copy(
                    busy = false, sfGeetestOpen = false, message = "发送失败，请检查网络后重试",
                )
            }
        }
    }

    fun sfDismissCaptcha() {
        captchaPhone = ""
        sfCaptchaLaunched()
    }

    fun sfCaptchaLaunched() {
        _state.value = _state.value.copy(sfGeetestOpen = false)
    }

    /** 步骤3：提交验证码 bindMember；成功后凭据含 staticSeg（永久）即本地出码，否则按 suuid 自动重试 */
    fun loginSfSms(phone: String, smsCode: String) {
        if (!_state.value.canSubmitSms(Platform.SF, phone, smsCode)) {
            _state.value = _state.value.copy(message = "请先获取验证码")
            return
        }
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, message = null)
            try {
                val cred = adapters.getValue(Platform.SF).loginWithSmsCode(phone, smsCode)
                session.upsert(cred)
                com.fengkao.timetable.SfKeepAliveScheduler.ensure(appContext)
                _state.value = _state.value.copy(
                    busy = false,
                    sfSmsSentTo = "",
                    message = "顺丰登录成功",
                )
                refreshLoginStates()
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                _state.value = _state.value.copy(busy = false, message = "登录失败，请核对登录信息后重试")
            }
        }
    }

    // ---------- 顺丰：粘贴 YJY-Auth（旧驿收发链路兜底） ----------

    fun loginSf(token: String) {
        if (_state.value.busy) return
        val t = token.trim()
        if (t.isEmpty()) {
            _state.value = _state.value.copy(message = "请粘贴 YJY-Auth token")
            return
        }
        viewModelScope.launch {
            try {
                val exp = decodeJwtExp(t)
                val cred = Credential(
                    platform = Platform.SF,
                    token = t,
                    extra = if (exp != null) mapOf("exp" to exp.toString()) else emptyMap(),
                    capturedAt = System.currentTimeMillis(),
                )
                session.upsert(cred)
                com.fengkao.timetable.SfKeepAliveScheduler.cancelIfInactive(appContext)
                _state.value = _state.value.copy(sfSmsSentTo = "", message = "顺丰凭据已保存")
                refreshLoginStates()
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                _state.value = _state.value.copy(message = "保存失败，请稍后重试")
            }
        }
    }

    fun logout(platform: Platform) {
        if (_state.value.busy) return
        try {
            if (platform == Platform.PDD) dismissPddQr()
            session.clear(platform)
        } catch (_: Exception) {
            _state.value = _state.value.copy(message = "清除登录信息失败，请稍后重试")
            return
        }
        if (platform == Platform.TAOBAO) {
            runCatching { StationWebSession.signOut(appContext) }
            lastTbUniqId = ""
            (adapters[platform] as? TaobaoAdapter)?.discardPendingLogin()
            _state.value = _state.value.copy(
                smsSentTo = "", tbMobileSuffix = null, tbCheckOfficial = false, tbError = null,
                tbRiskUrl = null, tbRiskIsFullLogin = false, tbAccounts = emptyList(), tbWebviewCookies = emptyList(),
            )
        }
        if (platform == Platform.SF) {
            captchaPhone = ""
            _state.value = _state.value.copy(sfSmsSentTo = "", sfSavedMobile = "")
            com.fengkao.timetable.SfKeepAliveScheduler.cancelIfInactive(appContext)
        }
        refreshLoginStates()
    }


    fun consumeMessage() {
        _state.value = _state.value.copy(message = null)
    }

    /** HS256 JWT payload exp 解码；非 JWT 返回 null */
    private fun decodeJwtExp(token: String): Long? = try {
        val payload = token.split(".").getOrNull(1) ?: return null
        val json = String(java.util.Base64.getUrlDecoder().decode(padBase64(payload)), Charsets.UTF_8)
        org.json.JSONObject(json).optLong("exp", 0L).takeIf { it > 0L }
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        null
    }

    private fun padBase64(s: String): String {
        val b = s.replace('-', '+').replace('_', '/')
        return b + "=".repeat((4 - b.length % 4) % 4)
    }
}

