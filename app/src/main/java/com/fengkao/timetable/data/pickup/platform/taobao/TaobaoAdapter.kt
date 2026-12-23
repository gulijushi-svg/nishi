package com.fengkao.timetable.data.pickup.platform.taobao

import com.fengkao.timetable.data.nishi.NishiDomain
import com.fengkao.timetable.data.nishi.NishiRollout
import com.fengkao.timetable.data.pickup.platform.api.acceptsLoginUrl
import com.fengkao.timetable.generated.pickup.ExpressStatus as GenExpressStatus
import com.fengkao.timetable.generated.pickup.TaobaoSearchMatch as GenTaobaoSearchMatch
import com.fengkao.timetable.generated.pickup.matchTaobaoSearch as genMatchTaobaoSearch
import java.io.IOException
import com.fengkao.timetable.data.pickup.model.Credential
import com.fengkao.timetable.data.pickup.model.ExpressDetail
import com.fengkao.timetable.data.pickup.model.ExpressItem
import com.fengkao.timetable.data.pickup.model.ExpressStatus
import com.fengkao.timetable.data.pickup.model.IdentityCode
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.PickupCode
import com.fengkao.timetable.data.pickup.model.PickupCodes
import com.fengkao.timetable.data.pickup.model.PlatformError
import com.fengkao.timetable.data.pickup.model.TrackPoint
import com.fengkao.timetable.data.pickup.model.WaybillNumbers
import com.fengkao.timetable.data.pickup.platform.api.CapturedRequest
import com.fengkao.timetable.data.pickup.platform.api.LoginMode
import com.fengkao.timetable.data.pickup.platform.api.PlatformAdapter
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.coroutines.CancellationException
import okhttp3.OkHttpClient
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.UUID
import java.util.concurrent.TimeUnit

/**
 * 淘宝（菜鸟驿站）适配器 —— 协议真实实现（docs/platform/taobao/taobao.md v1.1）。
 *
 * 登录（§3.4 纯协议短信登录，参考 taobao/js/protocol_login.js）：
 *   GET havanaone/login/login.htm（取 _csrf + 种 Cookie）→ POST sendSms.do（拿 smsToken）
 *   → POST sms/login.do → Set-Cookie 落全套登录态（含 httpOnly cookie2/unb/skt）。
 *   ua / umidToken 传空串即可，无 baxia 反爬；send 与 login 必须同会话（本单例内存暂存会话态）。
 *
 * mtop 直调（§5.2/§5.4/§7，参考 taobao/js/fetch_idcode.js）：
 *   sign = MD5(token & t & appKey & data)，token 取 _m_h5_tk 下划线前 32 位，appKey=12574478；
 *   首调 FAIL_SYS_TOKEN_EMPTY 换网关下发的新 token 重试一次（两段式）。
 *   Node 直调带全量 Cookie（含 httpOnly）+ Referer 已验证全链路可行；Android OkHttp 可直接读取
 *   httpOnly Cookie（Node/WebView 读不到的限制不存在），登录态存于 Credential.token 原样携带。
 *   若线上报 FAIL_SYS_ILLEGAL_ACCESS（网关要求页面上下文 lib.mtop），需降级 WebView 注入方案（§5.4.1）。
 */
class TaobaoAdapter internal constructor(client: OkHttpClient? = null) : PlatformAdapter, CainiaoOutboundProvider {
    override val platform = Platform.TAOBAO
    override val loginMode = LoginMode.PHONE_CODE

    private val http = (client?.newBuilder() ?: OkHttpClient.Builder())
        .addNetworkInterceptor { chain ->
            if (!platform.acceptsLoginUrl(chain.request().url)) throw IOException("淘宝登录地址无效")
            chain.proceed(chain.request())
        }
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .build()

    private val mtop = TaobaoMtopClient(http)

    /** 短信登录会话（_csrf + smsToken + 会话 Cookie），sendSmsCode 建立后由 loginWithSmsCode 消费 */
    @Volatile
    private var loginSession: TaobaoLoginClient? = null

    /** 短信验证码登录结果：直接成功（Done）或多账号需选择（NeedSelect） */
    sealed class SmsLoginResult {
        data class Done(val cred: Credential) : SmsLoginResult()
        data class NeedSelect(val accounts: List<TbAccountOption>) : SmsLoginResult()
        data class RiskCheck(val url: String) : SmsLoginResult()
    }

    /** 短信验证码登录：多账号返回 NeedSelect；命中身份验证页返回 RiskCheck（会话保留，WebView 收尾） */
    suspend fun smsLogin(phone: String, smsCode: String): SmsLoginResult {
        val session = loginSession
            ?: throw TaobaoLoginException(TaobaoLoginIssue.SESSION_EXPIRED)
        pendingPhone = phone
        return when (val out = session.login(phone, smsCode)) {
            is SmsLoginOutcome.Done -> {
                SmsLoginResult.Done(verifiedCredential(out.cookies, phone))
            }
            is SmsLoginOutcome.NeedSelectAccount ->
                SmsLoginResult.NeedSelect(out.accounts)
            // 会话保留：用户在 WebView 过完身份验证后 completeRiskCheck 合并收尾
            is SmsLoginOutcome.RiskCheck ->
                SmsLoginResult.RiskCheck(out.url)
        }
    }

    /** 待选账号列表（UI 弹原生选择弹窗用；无多账号会话时空列表） */
    val pendingAccounts: List<TbAccountOption>
        get() = loginSession?.pendingAccounts.orEmpty()

    internal val hasPendingSms: Boolean get() = loginSession != null

    /** 用户选中账号后收尾结果：登录态落地（Done）或需过 iv 风控页（RiskCheck，WebView 弹窗） */
    sealed class SelectResult {
        data class Done(val cred: Credential) : SelectResult()
        data class RiskCheck(val url: String) : SelectResult()
    }

    /** 用户选中账号后收尾：continue.htm 落最终登录态 Cookie → Credential；命中风控页返回 RiskCheck */
    suspend fun selectAccount(uniqId: String): SelectResult {
        val session = loginSession
            ?: throw TaobaoLoginException(TaobaoLoginIssue.SESSION_EXPIRED)
        return when (val out = session.selectAccount(uniqId)) {
            is SelectOutcome.Done -> {
                SelectResult.Done(verifiedCredential(out.cookies, pendingPhone))
            }
            // 风控页：会话保留（returnUrl/uniqId 有效），用户过完风控后重试 selectAccount 即可落地
            is SelectOutcome.RiskCheck -> SelectResult.RiskCheck(out.url)
        }
    }

    /** 当前登录会话 Cookie 头（风控 WebView 预置注入用，保持服务端会话上下文） */
    val loginCookieHeader: String
        get() = loginSession?.cookieHeader().orEmpty()

    /**
     * 风控/身份验证 WebView 放行后收尾：用户已在 WebView 内完成登录（页面跳到淘宝首页），
     * 把 WebView Cookie（含 cookie2/unb 等登录态，getCookie 可读 httpOnly）合并进会话存储
     * 并组装 Credential。contextToken 已消费，不能重试 selectAccount。
     *
     * 收尾加固：Cookie 合并后先做 mtop 轻量探测（getTimeStamp）验证登录态真实可用，
     * 防止 WebView 侧误判（如 Cookie 未真正刷新）导致落库一个不能用凭据。
     */
    suspend fun completeRiskCheck(webviewCookieHeader: String): Credential {
        val session = loginSession
            ?: run {
                throw PlatformError.ParseFailed(Platform.TAOBAO, "登录会话已失效，请重新发送验证码")
            }
        return verifiedCredential(session.mergeWebviewCookies(webviewCookieHeader), pendingPhone)
    }

    /** Login is complete only after the same check used for SMS and account selection. */
    suspend fun completeWebViewLogin(webviewCookieHeader: String): Credential {
        val cookies = TaobaoCookieStore.parse(webviewCookieHeader)
        return verifiedCredential(cookies, cookies["mobile"].orEmpty())
    }

    fun discardPendingLogin() {
        loginSession = null
        pendingPhone = ""
    }

    private suspend fun verifiedCredential(cookies: TaobaoCookieStore, phone: String): Credential {
        discardPendingLogin()
        if (cookies["cookie2"].isNullOrBlank() || cookies["unb"].isNullOrBlank()) {
            throw TaobaoLoginException(TaobaoLoginIssue.SESSION_EXPIRED)
        }
        val candidate = buildSmsCredential(cookies, phone)
        if (!checkAlive(candidate)) throw TaobaoLoginException(TaobaoLoginIssue.SESSION_EXPIRED)
        return candidate
    }

    /** 登录成功的手机号（selectAccount 时补 extra.mobile 用） */
    private var pendingPhone: String = ""

    /** 凭据组装：全量 Cookie 存 token；extra 落 unb/_m_h5_tk/tracknick/mobile（§3.3 字段表） */
    private fun buildSmsCredential(cookies: TaobaoCookieStore, phone: String): Credential = Credential(
        platform = platform,
        token = cookies.header(), // 全量 Cookie 原样保存，mtop 直调必须带齐（§9.3）
        extra = mapOf(
            "unb" to (cookies["unb"] ?: ""),
            "_m_h5_tk" to (cookies["_m_h5_tk"] ?: ""), // 登录时可能尚未下发，mtop 两段式会自动补
            "tracknick" to (cookies["tracknick"] ?: ""), // URL 编码昵称，展示用
            "mobile" to phone,
        ),
        capturedAt = System.currentTimeMillis(),
    )

    /** 发送短信验证码：§3.4 步骤 1+2（GET login.htm 取 _csrf → POST sendSms.do），会话态暂存单例内存 */
    override suspend fun sendSmsCode(phone: String) {
        loginSession = null
        pendingPhone = ""
        val client = TaobaoLoginClient(http)
        client.openLoginPage()
        client.sendSms(phone)
        loginSession = client
    }

    /** 接口方法兜底实现：多账号/风控时抛错引导走 UI 弹窗流程 */
    override suspend fun loginWithSmsCode(phone: String, smsCode: String): Credential {
        return when (val r = smsLogin(phone, smsCode)) {
            is SmsLoginResult.Done -> r.cred
            is SmsLoginResult.NeedSelect -> throw PlatformError.ParseFailed(
                Platform.TAOBAO,
                "该手机号绑定多个账号，请在弹窗中选择账号登录",
            )
            is SmsLoginResult.RiskCheck -> throw PlatformError.ParseFailed(
                Platform.TAOBAO,
                "淘宝要求身份验证，请在弹窗中完成安全验证",
            )
        }
    }

    /** WebView 登录兜底入口（loginMode 实际为 PHONE_CODE，协议登录优先） */
    override fun loginUrl(): String = "https://login.m.taobao.com/login.htm"

    /** 这里只识别候选会话，保存前还需验证。 */
    override fun detectLoginSuccess(req: CapturedRequest, cookies: Map<String, String>): Credential? {
        val cookie2 = cookies["cookie2"]
        val unb = cookies["unb"]
        if (cookie2.isNullOrBlank() || unb.isNullOrBlank()) return null
        return Credential(
            platform = platform,
            token = cookies.entries.joinToString("; ") { "${it.key}=${it.value}" },
            extra = mapOf(
                "unb" to unb,
                "_m_h5_tk" to (cookies["_m_h5_tk"] ?: ""),
                "tracknick" to (cookies["tracknick"] ?: ""),
            ),
            capturedAt = System.currentTimeMillis(),
        )
    }

    /** 登录态校验（§4/§5.3）：mtop search.getTimeStamp 轻量探测，needLogin=true 下会话失效即
     *  FAIL_SYS_SESSION_EXPIRED → NeedRelogin → false；网络/解析类错误按 §4.4 原样抛给上层。 */
    override suspend fun checkAlive(cred: Credential): Boolean {
        return try {
            CainiaoIdentity.checkAccess(mtop.request(cred, API_ALIVE_PROBE, "1.0", "{}"))
            true
        } catch (e: PlatformError.NeedRelogin) {
            false
        }
    }

    /** 只在用户选择「菜鸟」时查询，绑定和验证由官方页面处理。 */
    override suspend fun fetchCainiaoOutbound(cred: Credential): IdentityCode {
        require(cred.platform == Platform.TAOBAO)
        val requestedAt = System.currentTimeMillis()
        val response = mtop.request(
            cred, "mtop.cainiao.nbpickup.identitycode.get", "1.0",
            """{"appName":"GUOGUO","verifyVersion":"V2"}""",
            referer = TaobaoMtopClient.H5_REFERER,
        )
        return CainiaoIdentity.parse(response, requestedAt)
    }

    /** 身份码（§5.2 直调 mtop）：mtop.cainiao.pickup.identity.getIdentityMessage（v=1.0，data={}）。
     *  返回 XNST 前缀动态码（每次调用不同、无静态段），码内容为字符串 → 本地 ZXing 渲染 QR；
     *  响应无显式时效字段，按页面行为取 180s 级刷新周期。 */
    override suspend fun fetchIdentityCode(cred: Credential): IdentityCode {
        val requestedAt = System.currentTimeMillis()
        val json = mtop.request(cred, API_IDENTITY_MESSAGE, "1.0", "{}")
        return CainiaoIdentity.parseTaobao(json, requestedAt)
    }

    /**
     * 快递列表（taobao.md §6 实测）：mtop.cainiao.pickup.search.queryMultiStationPackages
     * data {stationType:"XY", pageNo, pageSize}；响应按站点聚合。**2026-09-27 实测真实结构**：
     * stationPackageAssembleList[].stationMessageDTO（站点信息）
     *   + groupList[].certainPickupWaybillList[]{waybillNo, pickupCode, stationId, upCpCode,
     *     receiverName, privacyNumber, collectionTime, pickedWaybill, status, ...}
     * （实测样例：运单号 79144370359463 直出 pickupCode "22-5-7603"）。
     */
    override suspend fun fetchExpressList(cred: Credential, page: Int): List<ExpressItem> {
        if (page > 1) return emptyList()
        val byNo = linkedMapOf<String, ExpressItem>()
        var lastErr: Throwable? = null
        // 覆盖校园驿站(XY)、普通菜鸟驿站(YZ)与全站(XN)，避免只拉 XY 漏掉账号下其余包裹
        for (stationType in STATION_TYPES) {
            try {
                for (p in 1..LIST_MAX_PAGES) {
                    val batch = fetchStationPage(cred, stationType, p)
                    var addedNew = false
                    for (item in batch) {
                        val no = item.trackingNo ?: continue
                        val prev = byNo[no]
                        if (prev == null) {
                            byNo[no] = item
                            addedNew = true
                        } else {
                            byNo[no] = mergeStationItem(prev, item)
                        }
                    }
                    if (batch.isEmpty() || !addedNew) break
                }
            } catch (e: PlatformError.NeedRelogin) {
                throw e
            } catch (e: PlatformError.NeedActivate) {
                throw e
            } catch (e: PlatformError.RateLimited) {
                if (byNo.isEmpty()) throw e
                break
            } catch (e: CancellationException) {
                throw e
            } catch (t: Exception) {
                lastErr = t
            }
        }
        if (byNo.isEmpty() && lastErr != null) throw lastErr
        val out = byNo.values.toList()
        return out
    }

    private suspend fun fetchStationPage(cred: Credential, stationType: String, page: Int): List<ExpressItem> {
        val json = mtop.request(
            cred,
            API_QUERY_MULTI_STATION_PACKAGES,
            "1.0",
            """{"stationType":"$stationType","pageNo":$page,"pageSize":$PAGE_SIZE}""",
        )
        CainiaoIdentity.checkAccess(json)
        val data = json["data"] as? JsonObject ?: return emptyList()
        val assemble = (data["data"] as? JsonObject)?.get("stationPackageAssembleList") as? JsonArray
            ?: return emptyList()
        val out = mutableListOf<ExpressItem>()
        for (stationEl in assemble) {
            val station = stationEl as? JsonObject ?: continue
            val meta = station["stationMessageDTO"] as? JsonObject ?: JsonObject(emptyMap())
            val stationName = meta.str("stationName") ?: meta.str("name")
                ?: station.str("stationName") ?: "菜鸟驿站"
            val stationAddress = meta.str("stationAddress") ?: meta.str("address")
            for (pkgEl in collectPackages(station)) {
                val pkg = pkgEl as? JsonObject ?: continue
                stationItem(pkg, stationName, stationAddress)?.let(out::add)
            }
        }
        return out
    }

    private fun stationItem(pkg: JsonObject, stationName: String, stationAddress: String?): ExpressItem? {
        val no = pkg.str("waybillNo")?.trim()?.uppercase()?.takeIf(WaybillNumbers::isComplete) ?: return null
        val status = pkg.str("status")
        val picked = (status != null && status != STATUS_WAIT_PICKUP) ||
            pkg.str("signTime")?.let { it != "0" } == true ||
            pkg.str("pickedWaybill") in listOf("true", "1")
        return ExpressItem(
            id = no,
            platform = Platform.TAOBAO,
            station = pkg.str("stationName") ?: stationName,
            stationAddress = pkg.str("stationAddress") ?: stationAddress,
            trackingNo = no,
            pickupCode = if (picked) null else pkg.str("pickupCode")?.trim()
                ?.takeIf { PickupCodes.usable(it) && !it.equals(no, ignoreCase = true) },
            summary = pkg.str("upCpCode")?.let { "承运：$it" },
            imageUrl = pkg.str("inStorePicUrl") ?: pkg.str("picUrl"),
            status = if (picked) ExpressStatus.PICKED else ExpressStatus.WAIT_PICKUP,
            arrivedAt = pkg.str("collectionTime")?.parseTime(),
            raw = pkg.toString(),
        )
    }

    private fun mergeStationItem(a: ExpressItem, b: ExpressItem): ExpressItem {
        val main = if (!a.pickupCode.isNullOrBlank()) a else b
        val other = if (main === a) b else a
        return main.copy(
            pickupCode = if (a.status == ExpressStatus.PICKED || b.status == ExpressStatus.PICKED) null
                else main.pickupCode ?: other.pickupCode,
            station = main.station.ifBlank { other.station },
            stationAddress = main.stationAddress ?: other.stationAddress,
            summary = main.summary ?: other.summary,
            imageUrl = main.imageUrl ?: other.imageUrl,
            arrivedAt = listOfNotNull(main.arrivedAt, other.arrivedAt).minOrNull(),
            status = when {
                a.status == ExpressStatus.PICKED || b.status == ExpressStatus.PICKED -> ExpressStatus.PICKED
                else -> ExpressStatus.WAIT_PICKUP
            },
        )
    }

    /** 收集站点下的包裹（真实路径 groupList[].certainPickupWaybillList[]；兼容旧候选键） */
    private fun collectPackages(station: JsonObject): List<JsonElement> {
        val groups = station["groupList"] as? JsonArray
        if (groups != null) {
            val out = mutableListOf<JsonElement>()
            for (g in groups) {
                val list = (g as? JsonObject)?.get("certainPickupWaybillList") as? JsonArray
                if (list != null) out.addAll(list)
            }
            return out
        }
        return PKG_LIST_KEYS.firstNotNullOfOrNull { key ->
            (station[key] as? JsonArray)?.takeIf { it.isNotEmpty() }
        } ?: emptyList<JsonElement>()
    }

    /** "2026-09-27 16:45:14" → epoch 毫秒（本地时区）；解析失败返回 null */
    private fun String.parseTime(): Long? = try {
        SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.CHINA).parse(this)?.time
    } catch (_: Exception) {
        null
    }

    /** 搜索结果必须有相同的完整单号。多条匹配时，以已出库状态为准。 */
    internal fun matchSearch(json: JsonObject, expressId: String): Pair<ExpressItem, String?>? {
        if (!WaybillNumbers.isComplete(expressId)) return null
        CainiaoIdentity.checkAccess(json)
        val normalizedNo = expressId.trim().uppercase()
        return NishiRollout.execute(
            domain = NishiDomain.PICKUP,
            native = { matchSearchNative(json, expressId) },
            generated = { genMatchTaobaoSearch(json.toString(), expressId)?.toNativePair(normalizedNo) },
            equivalent = { a, b ->
                when {
                    a == null && b == null -> true
                    a == null || b == null -> false
                    else -> a.first.station == b.first.station &&
                        a.second == b.second &&
                        a.first.pickupCode == b.first.pickupCode &&
                        a.first.status == b.first.status &&
                        a.first.trackingNo == b.first.trackingNo &&
                        a.first.platform == b.first.platform
                }
            },
        )
    }

    private fun matchSearchNative(json: JsonObject, expressId: String): Pair<ExpressItem, String?>? {
        val responses = (((json["data"] as? JsonObject)?.get("data") as? JsonObject)
            ?.get("pkgResultResps") as? JsonArray).orEmpty()
        var match: ExpressItem? = null
        var stationType: String? = null
        for (response in responses) {
            val station = response as? JsonObject ?: continue
            val name = station.str("stationName") ?: "菜鸟驿站"
            for (raw in (station["certainPickupWaybillList"] as? JsonArray).orEmpty()) {
                val pkg = raw as? JsonObject ?: continue
                if (!pkg.str("waybillNo")?.trim().equals(expressId, ignoreCase = true)) continue
                val item = stationItem(pkg, name, station.str("stationAddress")) ?: continue
                match = match?.let { mergeStationItem(it, item) } ?: item
                stationType = stationType ?: pkg.str("stationType")?.takeIf { it in STATION_TYPES }
            }
        }
        return match?.let { it to stationType }
    }

    private fun GenTaobaoSearchMatch.toNativePair(normalizedNo: String): Pair<ExpressItem, String?> =
        ExpressItem(
            id = normalizedNo,
            platform = Platform.TAOBAO,
            station = station,
            trackingNo = normalizedNo,
            pickupCode = pickupCode,
            status = when (status) {
                GenExpressStatus.WaitPickup -> ExpressStatus.WAIT_PICKUP
                GenExpressStatus.InTransit -> ExpressStatus.IN_TRANSIT
                GenExpressStatus.Picked -> ExpressStatus.PICKED
                GenExpressStatus.Timeout -> ExpressStatus.TIMEOUT
                GenExpressStatus.Unknown -> ExpressStatus.UNKNOWN
            },
        ) to stationType

    /** 先查本人在站列表。若本轮已刷新列表，直接精查，必要时只复查返回的目标站。 */
    suspend fun lookupWaybill(cred: Credential, expressId: String, listChecked: Boolean = false): ExpressItem? {
        if (!WaybillNumbers.isComplete(expressId)) return null
        val listHit = if (listChecked) null else findInStationList(cred, expressId, STATION_TYPES)
        if (listHit != null && (listHit.status == ExpressStatus.PICKED || listHit.pickupCode != null)) return listHit

        val searchHit = try {
            val ts = System.currentTimeMillis()
            val data = """{"searchValue":"$expressId","stationType":"XN","source":"DEFAULT",""" +
                """"traceId":"$ts-${randomTrace()}","stationCode":"POINT_0",""" +
                """"searchKey":"ST_${ts}_POINT_0_${(0..999).random()}"}"""
            val json = mtop.request(cred, API_MULTI_ONE_SEARCH, "1.0", data)
            matchSearch(json, expressId)
        } catch (e: PlatformError.ParseFailed) {
            null
        } ?: return listHit

        val (hit, stationType) = searchHit
        if (hit.status != ExpressStatus.WAIT_PICKUP || hit.pickupCode != null || stationType == null) return hit
        return findInStationList(cred, expressId, listOf(stationType)) ?: hit
    }

    override suspend fun fetchPickupCode(cred: Credential, expressId: String): PickupCode? =
        codeFor(lookupWaybill(cred, expressId), expressId)

    override suspend fun lookupAfterList(cred: Credential, expressId: String): PickupCode? =
        codeFor(lookupWaybill(cred, expressId, listChecked = true), expressId)

    internal fun codeFor(item: ExpressItem?, no: String): PickupCode? {
        if (item?.status != ExpressStatus.WAIT_PICKUP || item.platform != platform) return null
        val result = PickupCode(item.trackingNo ?: return null, platform, item.pickupCode ?: return null)
        return PickupCodes.match(result, no, platform)
    }

    /** 跨站点类型翻页查找完整取件码与站点元信息 */
    private suspend fun findInStationList(
        cred: Credential,
        expressId: String,
        stationTypes: List<String>,
    ): ExpressItem? {
        var fallback: ExpressItem? = null
        for (stationType in stationTypes) {
            try {
                val seen = mutableSetOf<String>()
                for (page in 1..PICKUP_PROBE_PAGES) {
                    val batch = fetchStationPage(cred, stationType, page)
                    if (batch.isEmpty()) break
                    val hit = batch.filter { it.trackingNo.equals(expressId, ignoreCase = true) }
                        .reduceOrNull(::mergeStationItem)
                    if (hit != null) {
                        if (hit.status == ExpressStatus.PICKED || hit.pickupCode != null) return hit
                        fallback = fallback ?: hit
                        break
                    }
                    if (!seen.addAll(batch.mapNotNull { it.trackingNo })) break
                }
            } catch (_: PlatformError.ParseFailed) {
                // 仅忽略不支持的站点类型。登录失效、限流、取消与网络错误继续交给上层。
            }
        }
        return fallback
    }

    /**
     * 快递详情（taobao.md §6.4，2026-10-24 实测）：mtop.cainiao.pickup.query.logicdetail。
     * 入参 stationId/stationType/cpCode 只能取自列表项原始 JSON（raw），缺任一降级返回 null；
     * 响应 pkgBasicInfo（pkgStatus/signTimeDesc/脱敏收件人）+ pkgLogicDetailList 倒序完整时间线。
     */
    override suspend fun fetchDetail(cred: Credential, item: ExpressItem): ExpressDetail? {
        val no = item.trackingNo?.takeIf { it.isNotBlank() } ?: return null
        val raw = item.raw?.let { r -> runCatching { Json.parseToJsonElement(r).jsonObject }.getOrNull() }
            ?: return null
        val stationId = raw.str("stationId") ?: return null
        val cpCode = raw.str("upCpCode") ?: return null
        val stationType = raw.str("stationType") ?: "YZ"
        val data = """{"stationId":"$stationId","stationType":"$stationType","mailNo":"$no",""" +
            """"cpCode":"$cpCode","bizVersion":"3.6"}"""
        val json = mtop.request(cred, API_LOGIC_DETAIL, "1.0", data)
        CainiaoIdentity.checkAccess(json)
        val inner = (json["data"] as? JsonObject)?.get("data") as? JsonObject ?: return null
        val basic = inner["pkgBasicInfo"] as? JsonObject
        val tracks = (inner["pkgLogicDetailList"] as? JsonArray).orEmpty().mapNotNull { el ->
            val n = el as? JsonObject ?: return@mapNotNull null
            TrackPoint(
                opName = n.str("currentStatus"),
                opTime = n.str("timeNode"),
                description = n.str("traceDesc"),
            )
        }
        if (tracks.isEmpty() && basic == null) return null
        return ExpressDetail(
            trackingNo = no,
            statusDesc = basic?.str("pkgStatus") ?: basic?.str("signTimeDesc"),
            courier = raw.str("upCpCode") ?: raw.str("cpCode"),
            goodsName = item.summary,
            goodsImage = raw.str("inStorePicUrl") ?: item.imageUrl,
            tracks = tracks,
            receiver = basic?.str("name"),
        )
    }

    /** multiOneSearch traceId 随机段（Node 实测格式 {ts}-{随机小写串}） */
    private fun randomTrace(): String = UUID.randomUUID().toString().replace("-", "").take(12)

    private fun JsonObject.str(key: String): String? =
        (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.content?.takeIf { it.isNotBlank() }

    private fun JsonObject.num(key: String): Long? =
        str(key)?.toLongOrNull() ?: (this[key] as? JsonPrimitive)?.content?.toDoubleOrNull()?.toLong()

    private companion object {
        /** §5.2 身份码接口 */
        private const val API_IDENTITY_MESSAGE = "mtop.cainiao.pickup.identity.getIdentityMessage"

        /** §6 快递列表（实测 SUCCESS）：按站点聚合 */
        private const val API_QUERY_MULTI_STATION_PACKAGES =
            "mtop.cainiao.pickup.search.queryMultiStationPackages"

        /** §6.3 按运单号查/添加（2026-09-29 实测 SUCCESS，关键字段 searchValue） */
        private const val API_MULTI_ONE_SEARCH = "mtop.cainiao.pickup.search.multiOneSearch"

        /** §6.4 包裹详情（pkgBasicInfo + pkgLogicDetailList 完整时间线，2026-10-24 实测） */
        private const val API_LOGIC_DETAIL = "mtop.cainiao.pickup.query.logicdetail"

        /** status 枚举（§6.3 双样本实测）："3"=待取件（在站） */
        private const val STATUS_WAIT_PICKUP = "3"

        /** 快递列表每页条数 / 翻页上限 */
        private const val PAGE_SIZE = 20
        private const val LIST_MAX_PAGES = 3
        private const val PICKUP_PROBE_PAGES = 5

        /** 菜鸟驿站查询站点类型：校园驿站(XY) + 普通驿站(YZ) + 全站兜底(XN) */
        private val STATION_TYPES = listOf("XY", "YZ", "XN")

        /** 包裹数组候选键（collectPackages 仍在用） */
        private val PKG_LIST_KEYS = arrayOf(
            "packageList", "packages", "pkgList", "waybillList", "cabinetPackages",
            "packageDTOList", "mailNoList", "list",
        )

        /** §5.3 checkAlive 候选：服务器时间戳（同页面实测 SUCCESS） */
        private const val API_ALIVE_PROBE = "mtop.cainiao.pickup.search.getTimeStamp"
    }
}
