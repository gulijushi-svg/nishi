package com.fengkao.timetable.data.pickup.platform.taobao

import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.PlatformError
import com.fengkao.timetable.data.pickup.platform.api.acceptsLoginUrl
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.FormBody
import okhttp3.OkHttpClient
import java.io.IOException

/** 对外只给固定提示。平台响应、跳转参数、手机号和 Cookie 不进入日志或提示。 */
internal enum class TaobaoLoginIssue(val prompt: String) {
    CODE_FORMAT("请输入收到的 4 位数字验证码"),
    CODE_EXPIRED("短信验证码已过期，请重新获取"),
    CODE_INVALID("验证码未通过，请核对最近收到的短信"),
    RATE_LIMIT("淘宝限制了请求次数，请稍后再试"),
    SESSION_EXPIRED("本次登录已过期，请重新登录"),
    ACCOUNT_SELECTION("请通过淘宝网页登录选择账号"),
    VERIFY_ON_WEB("请通过淘宝网页登录完成安全验证"),
    INCOMPLETE("短信登录未完成授权，请改用淘宝网页登录"),
    UNSUPPORTED_RESPONSE("无法识别淘宝登录响应，请改用网页登录"),
    SAVE_FAILED("本机无法保存登录信息，请检查设备存储和屏幕锁"),
}

internal class TaobaoLoginException(val issue: TaobaoLoginIssue) : Exception(issue.name)

private fun reject(issue: TaobaoLoginIssue): Nothing = throw TaobaoLoginException(issue)

/** 读取短信接口的新旧响应。只解析约定的对象层级，交由 JSON 解码处理转义。 */
private class SmsReply(body: String) {
    private val root = try {
        Json.parseToJsonElement(body) as? JsonObject ?: reject(TaobaoLoginIssue.UNSUPPORTED_RESPONSE)
    } catch (_: IllegalArgumentException) {
        reject(TaobaoLoginIssue.UNSUPPORTED_RESPONSE)
    }
    private val records = buildList {
        add(root)
        for (field in listOf("content", "data")) {
            val obj = root[field] as? JsonObject ?: continue
            add(obj)
            (obj["data"] as? JsonObject)?.let { add(it) }
        }
    }

    fun field(key: String): String? = records.firstNotNullOfOrNull {
        (it[key] as? JsonPrimitive)?.contentOrNull?.takeIf(String::isNotBlank)
    }

    fun checkError() {
        val message = field("titleMsg") ?: field("errorMsg") ?: field("message").orEmpty()
        val failed = records.any { item ->
            item["hasError"]?.let { (it as? JsonPrimitive)?.contentOrNull } == "true" ||
                (item["success"] as? JsonPrimitive)?.contentOrNull == "false"
        } || field("loginResult") in listOf("fail", "error") || field("errorMsg") != null ||
            (field("titleMsg") != null && field("loginResult") != "success" && field("redirectUrl") == null)
        if (!failed) return
        reject(when {
            listOf("安全验证", "安全校验", "人机验证", "滑块", "风险").any { it in message } -> TaobaoLoginIssue.VERIFY_ON_WEB
            listOf("频繁", "次数", "上限").any { it in message } -> TaobaoLoginIssue.RATE_LIMIT
            "过期" in message || "失效" in message -> TaobaoLoginIssue.CODE_EXPIRED
            "校验码" in message || "验证码" in message -> TaobaoLoginIssue.CODE_INVALID
            else -> TaobaoLoginIssue.INCOMPLETE
        })
    }
}

/** 多账号候选项（multiAccountSelect 页 mutiAccountDOS 逐对象解析） */
data class TbAccountOption(
    val uniqId: String,
    val nick: String,
    val avatarUrl: String,
    val mostFrequent: Boolean,
    val lastActiveTime: String,
)

/** 短信登录结果：Cookie 直接落地（Done）/ 需选账号（NeedSelectAccount）/ 命中身份验证页需人工过（RiskCheck） */
internal sealed class SmsLoginOutcome {
    data class Done(val cookies: TaobaoCookieStore) : SmsLoginOutcome()
    data class NeedSelectAccount(val accounts: List<TbAccountOption>) : SmsLoginOutcome()
    data class RiskCheck(val url: String) : SmsLoginOutcome()
}

/** 选账号收尾结果：登录态落地（Done）或命中 iv 风控页需用户过验证（RiskCheck，浏览器实测
 *  风控放行后重试 continue.htm&uniqId 可直接 200 落登录态，2026-10-22 CDP 抓包） */
internal sealed class SelectOutcome {
    data class Done(val cookies: TaobaoCookieStore) : SelectOutcome()
    data class RiskCheck(val url: String) : SelectOutcome()
}

internal class TaobaoLoginClient(private val http: OkHttpClient) {
    private val noRedirectHttp: OkHttpClient = http.newBuilder().followRedirects(false).build()

    /** 会话 Cookie（send → login 同会话）。含 httpOnly；Android OkHttp 直读无 WebView/Node 的限制 */
    val cookies = TaobaoCookieStore()

    /** 登录页 _csrf（会话级，openLoginPage 时解析） */
    private var csrf: String = ""

    /** sendSms.do 返回的 smsToken（sm2_ 前缀） */
    var smsToken: String = ""
        private set

    /** 当前会话 Cookie 头（风控 WebView 预置注入用） */
    fun cookieHeader(): String = cookies.header()

    /** 合并外部（风控 WebView）Cookie 到会话存储并返回（WebView 内完成登录后收尾用） */
    fun mergeWebviewCookies(header: String): TaobaoCookieStore = cookies.mergeHeader(header)

    /** 步骤 1：GET 登录页，种 Cookie + 解析 _csrf（§3.4 步骤 1 / protocol_login.js Step 1） */
    suspend fun openLoginPage() {
        val resp = get(LOGIN_PAGE_URL)
        val html = resp.body
        csrf = Regex("\"csrfId\":\"([0-9a-f]+)\"").find(html)?.groupValues?.get(1)
            ?: Regex("_csrf[\"'=:\\s]+([0-9a-f]{32})").find(html)?.groupValues?.get(1)
            ?: throw PlatformError.ParseFailed(
                Platform.TAOBAO,
                "登录页未解析到 _csrf（会话级字段禁止写死，见文档 §3.4）",
            )
    }

    /** 步骤 2：POST sendSms.do 发送 4 位短信验证码（§3.4 步骤 2 / protocol_login.js Step 2） */
    suspend fun sendSms(phone: String) {
        if (csrf.isEmpty()) openLoginPage()
        val form = FormBody.Builder()
            .apply { commonFields().forEach { (k, v) -> add(k, v) } }
            .add("phoneCode", "86")
            .add("loginId", phone)
            .add("loginId2", "")
            .add("countryCode", "CN")
            .add("codeLength", "4")
            .build()
        val reply = SmsReply(post(SEND_SMS_URL, form).body)
        reply.checkError()
        smsToken = reply.field("smsToken") ?: reject(TaobaoLoginIssue.UNSUPPORTED_RESPONSE)
    }

    /** 步骤 3：POST sms/login.do 完成登录（§3.4 步骤 3 / protocol_login.js Step 4）。
     *  直接成功 → Done（Cookie 已落 store）；redirect 到 multiAccountSelect → NeedSelectAccount
     *  （手机号绑定多个淘宝账号，服务端要求先选账号才下发登录态）。 */
    suspend fun login(phone: String, smsCode: String): SmsLoginOutcome {
        if (smsToken.isEmpty()) reject(TaobaoLoginIssue.SESSION_EXPIRED)
        if (smsCode.length != 4 || !smsCode.all { it in '0'..'9' }) reject(TaobaoLoginIssue.CODE_FORMAT)
        val form = FormBody.Builder()
            .apply { commonFields().forEach { (k, v) -> add(k, v) } }
            .add("loginId", phone)
            .add("loginId2", "")
            .add("phoneCode", "86")
            .add("countryCode", "CN")
            .add("smsCode", smsCode)
            .add("smsToken", smsToken)
            .add("keepLogin", "false")
            .add("contextToken", "")
            .build()
        val response = post(LOGIN_URL, form)
        val next = if (response.code in 300..399) {
            response.location ?: reject(TaobaoLoginIssue.INCOMPLETE)
        } else {
            val reply = SmsReply(response.body)
            reply.checkError()
            val redirect = reply.field("redirectUrl")
            if (redirect == null && reply.field("loginResult") != "success" &&
                reply.field("hasError") != "false" && reply.field("success") != "true"
            ) reject(TaobaoLoginIssue.UNSUPPORTED_RESPONSE)
            redirect
        }
        if (next != null) {
            val url = resolveLoginPage(LOGIN_URL, next)
            if (url.substringBefore('?').endsWith("/multiAccountSelect.htm")) {
                parseAccountSelectPage(url)
                return SmsLoginOutcome.NeedSelectAccount(pendingAccounts)
            }
            followLoginPages(url)?.let { return SmsLoginOutcome.RiskCheck(it) }
        }
        requireSession()
        return SmsLoginOutcome.Done(cookies)
    }

    private fun requireSession() {
        if (cookies["cookie2"].isNullOrBlank() || cookies["unb"].isNullOrBlank()) {
            reject(TaobaoLoginIssue.INCOMPLETE)
        }
    }

    private fun resolveLoginPage(base: String, next: String): String {
        val url = base.toHttpUrlOrNull()?.resolve(next)
        if (url == null || !Platform.TAOBAO.acceptsLoginUrl(url)) reject(TaobaoLoginIssue.VERIFY_ON_WEB)
        return url.toString()
    }

    /** 短信登录和选账号使用同一套跳转处理。遇到安全验证交给用户，终点页面只访问一次。 */
    private suspend fun followLoginPages(start: String): String? {
        var url = start
        val visited = mutableSetOf<String>()
        repeat(5) {
            if (!visited.add(url)) reject(TaobaoLoginIssue.VERIFY_ON_WEB)
            if (url.substringBefore('?').contains("/iv/verify_modes")) return url
            val result = taobaoGetNoRedirect(
                noRedirectHttp,
                url,
                cookies.header(),
                LOGIN_PAGE_URL,
                LOGIN_UA,
                alreadyNoRedirect = true,
            )
            cookies.store(result.setCookies)
            if (result.code in 300..399) {
                url = resolveLoginPage(url, result.location ?: reject(TaobaoLoginIssue.INCOMPLETE))
                return@repeat
            }
            if (result.code !in 200..299) reject(TaobaoLoginIssue.VERIFY_ON_WEB)
            if ("window.ivModel" in result.body || "list_strategy_tpl" in result.body ||
                "/iv/verify_modes" in result.body) return url
            val next = LOGIN_CHECK_URL.find(result.body)?.value ?: return null
            url = resolveLoginPage(url, next)
        }
        reject(TaobaoLoginIssue.VERIFY_ON_WEB)
    }

    /** 多账号选择中间态（NeedSelectAccount 后非空，selectAccount 消费） */
    var pendingAccounts: List<TbAccountOption> = emptyList()
        private set

    /** 选账号收尾 URL（multiAccountSelect 页 viewData.returnUrl，含 contextToken） */
    private var selectReturnUrl: String = ""

    /**
     * 解析 multiAccountSelect 页：window.viewData.mutiAccountDOS → 候选账号列表 +
     * returnUrl（passport.taobao.com/havanaone/login/continue.htm?...contextToken=...）。
     * 选账号页（viewConfig={}）点击账号即 location.replace(returnUrl + "&uniqId=" + uniqId)。
     */
    private suspend fun parseAccountSelectPage(selectUrl: String) {
        val page = get(selectUrl).body
        val viewData = extractViewDataJson(page) ?: reject(TaobaoLoginIssue.ACCOUNT_SELECTION)
        val rawAccounts = viewData["mutiAccountDOS"] as? JsonArray ?: reject(TaobaoLoginIssue.ACCOUNT_SELECTION)
        val accounts = rawAccounts.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val uniqId = (obj["uniqId"] as? JsonPrimitive)?.contentOrNull.orEmpty()
            if (uniqId.isEmpty()) return@mapNotNull null
            TbAccountOption(
                uniqId = uniqId,
                nick = (obj["taobaoNick"] as? JsonPrimitive)?.contentOrNull.orEmpty(),
                avatarUrl = (obj["imageUrl"] as? JsonPrimitive)?.contentOrNull.orEmpty(),
                mostFrequent = (obj["isMostFrequently"] as? JsonPrimitive)?.booleanOrNull == true,
                lastActiveTime = (obj["lastActiveTime"] as? JsonPrimitive)?.contentOrNull.orEmpty(),
            )
        }
        if (accounts.isEmpty()) {
            reject(TaobaoLoginIssue.ACCOUNT_SELECTION)
        }
        selectReturnUrl = (viewData["returnUrl"] as? JsonPrimitive)?.contentOrNull
            ?.takeIf { it.isNotBlank() }
            ?: reject(TaobaoLoginIssue.ACCOUNT_SELECTION)
        pendingAccounts = accounts
    }

    private fun extractViewDataJson(page: String): JsonObject? {
        val marker = Regex("""window\.viewData\s*=\s*""").find(page)?.range?.last?.plus(1)
            ?: page.indexOf("\"mutiAccountDOS\"").takeIf { it >= 0 }?.let { idx ->
                page.lastIndexOf('{', idx)
            }
            ?: return null
        val start = page.indexOf('{', marker)
        if (start < 0) return null
        var depth = 0
        var inString = false
        var escaped = false
        for (i in start until page.length) {
            val ch = page[i]
            if (escaped) {
                escaped = false
                continue
            }
            if (inString) {
                if (ch == '\\') escaped = true
                else if (ch == '"') inString = false
                continue
            }
            when (ch) {
                '"' -> inString = true
                '{' -> depth++
                '}' -> {
                    depth--
                    if (depth == 0) {
                        val candidate = page.substring(start, i + 1)
                        return runCatching { Json.parseToJsonElement(candidate) as? JsonObject }.getOrNull()
                    }
                }
            }
        }
        return null
    }

    /**
     * 用户选中账号后收尾：GET returnUrl + "&uniqId="（continue.htm 落最终登录态）。
     * 逐跳跟随重定向并逐跳收 Set-Cookie（OkHttp 自动重定向会丢中间跳 Set-Cookie）。
     * 命中 iv 风控页（verify_modes.htm，风控触发、条件性出现）→ 返回 RiskCheck 交 UI
     * 弹 WebView 让用户手动过风控；放行后重试本方法即可直接落登录态（浏览器实测）。
     */
    suspend fun selectAccount(uniqId: String): SelectOutcome {
        if (selectReturnUrl.isBlank() || pendingAccounts.none { it.uniqId == uniqId }) {
            reject(TaobaoLoginIssue.SESSION_EXPIRED)
        }
        val url = resolveLoginPage(LOGIN_PAGE_URL, selectReturnUrl)
            .toHttpUrlOrNull()?.newBuilder()?.addQueryParameter("uniqId", uniqId)?.build()
            ?: reject(TaobaoLoginIssue.ACCOUNT_SELECTION)
        followLoginPages(url.toString())?.let { return SelectOutcome.RiskCheck(it) }
        requireSession()
        pendingAccounts = emptyList()
        selectReturnUrl = ""
        return SelectOutcome.Done(cookies)
    }

    /** 登录页公共字段（H5 入口形态，对拍 taobao/js/test_h5_login.js；ua/umidToken 可为空） */
    private fun commonFields(): List<Pair<String, String>> = listOf(
        "isIframe" to "false",
        "banThirdPartyCookie" to "false",
        "documentReferer" to "",
        "defaultView" to "sms",
        "ua" to "",
        "umidGetStatusVal" to "",
        "screenPixel" to "399x683",
        "navlanguage" to "zh-CN",
        "navUserAgent" to LOGIN_UA,
        "navPlatform" to "Linux armv8l",
        "hitRSA2048Gray" to "true",
        "bizEntrance" to "taobao_h5",
        "bizName" to "taobao",
        "_csrf" to csrf,
        "lang" to "zh_CN",
        "umidToken" to "",
        "umidTag" to "NOT_INIT",
        "weiBoMpBridge" to "",
        "jsVersion" to "0.10.37",
        "deviceId" to (cookies["cna"] ?: ""),
        "pageTraceId" to "215046e1${System.currentTimeMillis()}a324ad",
    )

    /** GET + 收 Set-Cookie + 非 2xx 归一 NetworkError（登录链路统一手机 UA） */
    private suspend fun get(url: String): TaobaoHttpResponse {
        val resp = taobaoGet(http, url, cookies.header(), LOGIN_PAGE_URL, LOGIN_UA)
        cookies.store(resp.setCookies)
        if (resp.code !in 200..299) {
            throw PlatformError.NetworkError(Platform.TAOBAO, IOException("登录页 HTTP ${resp.code}"))
        }
        return resp
    }

    /** POST + 收 Set-Cookie + 非 2xx 归一 NetworkError（登录链路统一手机 UA） */
    private suspend fun post(url: String, form: FormBody): TaobaoHttpResponse {
        val resp = taobaoPost(noRedirectHttp, url, form, cookies.header(), LOGIN_PAGE_URL, "https://login.m.taobao.com", LOGIN_UA)
        cookies.store(resp.setCookies)
        if (resp.code == 429) reject(TaobaoLoginIssue.RATE_LIMIT)
        if (resp.code !in 200..299 && !(url == LOGIN_URL && resp.code in 300..399)) {
            throw PlatformError.NetworkError(Platform.TAOBAO, IOException("登录接口 HTTP ${resp.code}"))
        }
        return resp
    }

    private companion object {
        val LOGIN_CHECK_URL = Regex("""https://passport\.taobao\.com/iv/[^"'\s]+havana_iv_token=[A-Za-z0-9\-_]+""")
        const val LOGIN_UA: String =
            "Mozilla/5.0 (Linux; Android 6.0; Nexus 5 Build/MRA58N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36"

        /** §3.4 步骤 1 登录页（H5 入口） */
        const val LOGIN_PAGE_URL =
            "https://login.m.taobao.com/havanaone/login/login.htm?bizEntrance=taobao_h5&bizName=taobao&loginFrom=wap_tb"

        /** §3.4 步骤 2 发验证码（H5 入口） */
        const val SEND_SMS_URL =
            "https://login.m.taobao.com/havanaone/loginLegacy/sms/sendSms.do?bizEntrance=taobao_h5&bizName=taobao"

        /** §3.4 步骤 3 短信登录（H5 入口） */
        const val LOGIN_URL =
            "https://login.m.taobao.com/havanaone/loginLegacy/sms/login.do?bizEntrance=taobao_h5&bizName=taobao"
    }
}
