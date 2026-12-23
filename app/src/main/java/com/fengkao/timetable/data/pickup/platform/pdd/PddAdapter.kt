package com.fengkao.timetable.data.pickup.platform.pdd

import com.fengkao.timetable.data.nishi.NishiDomain
import com.fengkao.timetable.data.nishi.NishiRollout
import com.fengkao.timetable.data.pickup.model.CodeType
import com.fengkao.timetable.generated.pickup.CodeType as GenCodeType
import com.fengkao.timetable.generated.pickup.ExpressStatus as GenExpressStatus
import com.fengkao.timetable.generated.pickup.IdentityCode as GenIdentityCode
import com.fengkao.timetable.generated.pickup.Platform as GenPlatform
import com.fengkao.timetable.generated.pickup.parsePddIdentity as genParsePddIdentity
import com.fengkao.timetable.generated.pickup.parsePddPickup as genParsePddPickup
import com.fengkao.timetable.generated.pickup.sanitizePddError as genSanitizePddError
import com.fengkao.timetable.data.pickup.model.Credential
import com.fengkao.timetable.data.pickup.model.ExpressDetail
import com.fengkao.timetable.data.pickup.model.ExpressItem
import com.fengkao.timetable.data.pickup.model.ExpressStatus
import com.fengkao.timetable.data.pickup.model.IdentityCode
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.PlatformError
import com.fengkao.timetable.data.pickup.model.PickupCode
import com.fengkao.timetable.data.pickup.model.PickupCodes
import com.fengkao.timetable.data.pickup.model.TrackPoint
import com.fengkao.timetable.data.pickup.model.WaybillNumbers
import com.fengkao.timetable.data.pickup.platform.api.CapturedRequest
import com.fengkao.timetable.data.pickup.platform.api.LoginMode
import com.fengkao.timetable.data.pickup.platform.api.PlatformAdapter
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.concurrent.TimeUnit

/**
 * 拼多多（多多驿站）适配器。
 *
 * 扫码登录由 PddQrClient 处理。身份码和包裹从已登录账号实时查询，
 * 快递助手和多多驿站的结果按单号合并。
 */
class PddAdapter constructor(
    private val antiContent: PddAntiContent, // 隐藏 WebView 生成 anti-content（:app 提供）
) : PlatformAdapter {

    override val platform = Platform.PDD
    // 两个来源已在本轮列表查询中读取，自动补查不应逐单重复拉取。
    override suspend fun lookupAfterList(cred: Credential, expressId: String): PickupCode? = null

    /** 主链路已改为 PddQrClient 扫码登录（不踢 App 下线）；WEBVIEW 保留供二次验证官方页兜底检测 */
    override val loginMode = LoginMode.WEBVIEW

    /** 登录兑换需拦截 302 自取 Set-Cookie，故关闭自动重定向 */
    private val http: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .followRedirects(false)
            .build()
    }

    /**
     * code 兑换登录态（契约外公开方法，便于联调复用）：
     * GET /weixin/login?redirect_url=%2Fweixin%2Fpackage&code=<code>&state=false，
     * 请求头微信 UA + Referer open.weixin.qq.com（pdd.md §4.1/§4.2.4）。
     * 成功标志 = 302/200 响应的 Set-Cookie 含 accesstoken；
     * 失败（110000 = code 已被消费/上游异常，无 Set-Cookie）→ ParseFailed 带响应摘录。
     */
    suspend fun exchangeLoginCookie(code: String): Credential {
        val url = LOGIN_URL.toHttpUrl().newBuilder()
            .addQueryParameter("redirect_url", "/weixin/package") // 必须原样携带（§4.2.4）
            .addQueryParameter("code", code)
            .addQueryParameter("state", "false")
            .build()
        val request = Request.Builder()
            .url(url)
            .header("User-Agent", WX_UA)
            .header("Referer", "https://open.weixin.qq.com/")
            .get()
            .build()
        val snapshot = try {
            withContext(Dispatchers.IO) {
                http.newCall(request).execute().use { resp ->
                    RespSnapshot(
                        setCookies = resp.headers("Set-Cookie"),
                        httpCode = resp.code,
                        location = resp.header("Location"),
                        body = resp.body?.string().orEmpty(),
                    )
                }
            }
        } catch (e: IOException) {
            throw PlatformError.NetworkError(platform, e)
        }
        val cookies = snapshot.setCookies.mapNotNull(::parseCookiePair).toMap()
        val accessToken = cookies["accesstoken"]
        if (accessToken.isNullOrBlank()) {
            throw PlatformError.ParseFailed(
                platform,
                "登录失败（HTTP ${snapshot.httpCode}）",
            )
        }
        val extra = buildMap {
            cookies["pdd_uin"]?.let { put("pdd_uin", it) }
            cookies["pdd_user_id"]?.let { put("pdd_user_id", it) }
        }
        return Credential(platform, accessToken, extra, System.currentTimeMillis())
    }

    /**
     * 短信发码（2026-09-29 Node 直调实测 200 {"mobile_des":"132****7330"}）：
     * POST /proxy/api/api/sigerus/mobile/code/request?pdduid=0，
     * body {mobile, anti_content, add_cookie, support_enhance_type:6, login_app_id:155,
     * country_id:1, tel_code:86}；anti_content 为 App 隐藏 WebView 生成的 330 字符串
     * （服务端只验形态不验新鲜度，Node 复用旧值实测通过）。无滑块。
     * 业务错误走 HTTP 403 + error_code（如 40012 发码过频），Cookie 非必需（裸调实测）。
     */
    override suspend fun sendSmsCode(phone: String) {
        postLogin("/api/sigerus/mobile/code/request", phone, null)
    }

    /**
     * 短信登录（Node 直调实测 200）：POST /proxy/api/api/sigerus/login_mobile?pdduid=0，
     * 响应 JSON {uid, uin, access_token, acid, mobile_id, mobile_des}，
     * token 同时经 Set-Cookie 下发 PDDAccessToken（同一套，业务接口 accesstoken 头直用）。
     */
    override suspend fun loginWithSmsCode(phone: String, smsCode: String): Credential {
        val env = postLogin("/api/sigerus/login_mobile", phone, smsCode)
        val token = env.str("access_token")
            ?: throw PlatformError.ParseFailed(platform, "拼多多登录响应缺少凭据，请重试")
        val extra = buildMap {
            env.str("uid")?.let { put("pdd_user_id", it) }
            env.str("uin")?.let { put("pdd_uin", it) }
        }
        return Credential(platform, token, extra, System.currentTimeMillis())
    }

    /**
     * 登录类请求（区别于 postApi：错误以 HTTP 403 + {error_code,error_msg} 返回，
     * 不能按非 2xx 直接抛 NetworkError）。anti_content 双份上送：请求头 anti-content +
     * body.anti_content（Node 实测均可过，双份与浏览器行为一致）。
     */
    private suspend fun postLogin(api: String, phone: String, code: String?): JsonObject = requestGate.withLock {
        val ac = try {
            antiContent.generate()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            throw PlatformError.ParseFailed(platform, "拼多多安全校验初始化失败，请重试")
        }
        val body = JsonObject(
            buildMap {
                put("mobile", JsonPrimitive(phone))
                code?.let { put("code", JsonPrimitive(it)) }
                put("anti_content", JsonPrimitive(ac))
                put("add_cookie", JsonPrimitive(true))
                put("support_enhance_type", JsonPrimitive(6))
                put("login_app_id", JsonPrimitive(155))
                put("country_id", JsonPrimitive(1))
                put("tel_code", JsonPrimitive(86))
            },
        )
        val request = Request.Builder()
            .url("$PROXY_BASE$api?pdduid=0")
            .header("anti-content", ac)
            .header("Referer", "https://mobile.yangkeduo.com/login.html")
            .post(body.toString().toRequestBody("application/json;charset=UTF-8".toMediaType()))
            .build()
        val text = try {
            withContext(Dispatchers.IO) {
                http.newCall(request).execute().use { resp ->
                    resp.body?.string().orEmpty()
                }
            }
        } catch (e: IOException) {
            throw PlatformError.NetworkError(platform, e)
        }
        val env = try {
            json.parseToJsonElement(text).jsonObject
        } catch (_: Exception) {
            throw PlatformError.ParseFailed(platform, "响应非 JSON")
        }
        val errCode = env.str("error_code")
        if (errCode != null && errCode != "0") {
            throw PlatformError.ParseFailed(platform, sanitizePddError(env.str("error_msg"), errCode))
        }
        env
    }

    /** WEBVIEW 短信登录页（手机号+验证码，桌面/移动 UA 均可） */
    override fun loginUrl(): String = "https://mobile.yangkeduo.com/login.html"

    /**
     * WebView 登录成功检测：Cookie 出现 PDDAccessToken 即成功（HttpOnly，
     * android.webkit.CookieManager.getCookie 可读）。token 形态与微信链路一致。
     */
    override fun detectLoginSuccess(req: CapturedRequest, cookies: Map<String, String>): Credential? {
        val token = cookies["PDDAccessToken"]?.takeIf { it.isNotBlank() } ?: return null
        val extra = buildMap {
            cookies["pdd_user_id"]?.let { put("pdd_user_id", it) }
            cookies["pdd_user_uin"]?.let { put("pdd_uin", it) }
        }
        return Credential(platform, token, extra, System.currentTimeMillis())
    }

    override suspend fun checkAlive(cred: Credential): Boolean {
        // 业务接口探测（pdd.md §0）：error_code 40001 = session 超时
        return try {
            postApi(cred, API_STATION_PACKAGE, "{}").str("error_code") != "40001"
        } catch (_: PlatformError.NeedRelogin) {
            false
        }
    }

    /** 身份码（2026-12-10 真机实测）：entry_source:"DD" → dd 前缀 29 位码（驿站高拍仪可扫），expire_mills 为剩余毫秒数（约 600s） */
    override suspend fun fetchIdentityCode(cred: Credential): IdentityCode {
        val requestedAt = System.currentTimeMillis()
        val env = postApi(cred, API_IDENTIFICATION_CODE, """{"entry_source":"DD"}""")
        return pddIdentity(env.obj("result"), requestedAt)
    }

    /**
     * 快递列表 = 双源合并（2026-09-29 用户实测：两源各有对方缺的取件码，必须都拉）：
     * ① 快递助手 express_trackbox/list（手机号聚合全驿站，带 goods_name/status_type/pick_code）
     *    POST {offset,count:20,channel:"express",entry_source:"assistant_search",status_type:0,query_type:0}
     * ② 多多驿站 station/package（门店在架实况，company_name/address/operation_time/pick_code）
     * 按 trackingNumber 去重，重复单字段互补：码谁有用谁的、驿站名/地址/入库时间用驿站的、
     * summary 用快递助手商品名、在架(WAIT_PICKUP)状态优先于运输中。
     */
    override suspend fun fetchExpressList(cred: Credential, page: Int): List<ExpressItem> {
        if (page > 1) return emptyList()
        return readParcels(cred, requestedNo = null)
    }

    private suspend fun readParcels(cred: Credential, requestedNo: String?): List<ExpressItem> {
        val out = mutableListOf<ExpressItem>()
        var assistantErr: Throwable? = null
        var stationErr: Throwable? = null
        // ① 快递助手（全驿站聚合）
        try {
            val pages = if (requestedNo == null) 3 else 5
            for (page in 0 until pages) {
                val offset = page * 20
                val env = postApi(
                    cred,
                    API_ASSISTANT_LIST,
                    """{"offset":$offset,"count":20,"channel":"express","entry_source":"assistant_search","status_type":0,"query_type":0}""",
                )
                val list = env.obj("result")?.arr("track_info_list").orEmpty()
                var pageHasUnpicked = false
                for (el in list) {
                    val t = el as? JsonObject ?: continue
                    // 待发货(100)单 tracking_number 为空串，跳过（无物流轨迹）
                    val trackingNo = t.str("tracking_number")?.trim()?.uppercase() ?: continue
                    if (requestedNo != null && trackingNo != requestedNo) continue
                    if (out.any { it.trackingNo == trackingNo }) continue
                    val trackDesc = t.str("track_desc")
                    val statusDesc = t.str("status_type_desc")
                    val (status, code) = pddPickup(t)
                    if (status != ExpressStatus.PICKED) pageHasUnpicked = true
                    out += ExpressItem(
                        id = trackingNo,
                        platform = Platform.PDD,
                        station = trackDesc.extractStation() ?: statusDesc ?: "拼多多快递",
                        stationAddress = null,
                        trackingNo = trackingNo,
                        pickupCode = code,
                        summary = t.str("goods_name") ?: t.str("shipping_name"),
                        imageUrl = t.str("pic_url"),
                        status = status,
                        arrivedAt = null, // 列表无入库时间
                        fetchDeadline = null,
                        raw = t.toString(),
                    )
                }
                if (requestedNo != null && out.isNotEmpty()) {
                    val match = out.first()
                    if (match.status == ExpressStatus.PICKED || match.status == ExpressStatus.TIMEOUT ||
                        match.pickupCode != null) return out
                    break
                }
                if (list.size < 20 || (requestedNo == null && offset > 0 && !pageHasUnpicked)) break
                if (page + 1 < pages) delay(PAGE_DELAY_MS)
            }
        } catch (e: PlatformError.RateLimited) {
            if (out.isEmpty()) throw e
            return out
        } catch (e: PlatformError.NeedRelogin) {
            throw e
        } catch (e: CancellationException) {
            throw e
        } catch (t: Exception) {
            assistantErr = t
        }
        delay(SOURCE_DELAY_MS) // 两源之间也留间隔，降低单平台请求频率
        // ② 多多驿站（门店在架实况）：重复单字段互补，新单追加
        try {
            val env = postApi(cred, API_STATION_PACKAGE, """{"entry_source":"WX"}""")
            val result = env.obj("result")
            if (result != null) {
                for (el in result.arr("combine_list")) {
                    val station = el as? JsonObject ?: continue
                    val stationName = station.str("company_name") ?: station.str("address") ?: "多多驿站"
                    val stationAddress = station.str("address")
                    for (trackEl in station.arr("combine_track_list")) {
                        val t = trackEl as? JsonObject ?: continue
                        val trackingNo = t.str("tracking_number")?.trim()?.uppercase() ?: continue
                        if (requestedNo != null && trackingNo != requestedNo) continue
                        mergeStationPackage(out, t, trackingNo, stationName, stationAddress)
                    }
                }
                // 兼容平铺返回的驿站包裹结构
                val flatKeys = listOf("package_list", "station_package_list", "wait_pick_list")
                for (key in flatKeys) {
                    for (el in result.arr(key)) {
                        val t = el as? JsonObject ?: continue
                        val trackingNo = t.str("tracking_number")?.trim()?.uppercase() ?: continue
                        if (requestedNo != null && trackingNo != requestedNo) continue
                        val stationName = t.str("company_name") ?: t.str("station_name") ?: t.str("address") ?: "多多驿站"
                        val stationAddress = t.str("address")
                        mergeStationPackage(out, t, trackingNo, stationName, stationAddress)
                    }
                }
            }
        } catch (e: PlatformError.NeedRelogin) {
            throw e
        } catch (e: CancellationException) {
            throw e
        } catch (t: Exception) {
            stationErr = t
        }
        if (out.isEmpty() || (requestedNo != null && out.none { it.pickupCode != null })) {
            // 任一源报错且最终未拿到任何包裹时向上抛出，避免把 54001 限频吞成「0 个快递」
            val err = assistantErr ?: stationErr
            if (err != null) throw err
        }
        return out
    }

    private fun mergeStationPackage(
        out: MutableList<ExpressItem>,
        t: JsonObject,
        trackingNo: String,
        stationName: String,
        stationAddress: String?,
    ) {
        val exist = out.firstOrNull { it.trackingNo == trackingNo }
        val (reported, stCode) = pddPickup(t)
        val status = when {
            exist?.status == ExpressStatus.PICKED || reported == ExpressStatus.PICKED -> ExpressStatus.PICKED
            exist?.status == ExpressStatus.TIMEOUT || reported == ExpressStatus.TIMEOUT -> ExpressStatus.TIMEOUT
            else -> ExpressStatus.WAIT_PICKUP
        }
        if (exist != null) {
            val idx = out.indexOf(exist)
            out[idx] = exist.copy(
                pickupCode = if (status == ExpressStatus.WAIT_PICKUP) exist.pickupCode ?: stCode else null,
                station = stationName, // 驿站官方名比 track_desc 提取准
                stationAddress = exist.stationAddress ?: stationAddress,
                arrivedAt = exist.arrivedAt ?: t.str("operation_time")?.parseTime(),
                // 驿站在架实况优先：运输中的单若已在架则视为待取
                status = status,
                summary = exist.summary ?: t.str("shipping_name"),
                imageUrl = exist.imageUrl ?: t.str("pic_url"),
            )
            return
        }
        out += ExpressItem(
            id = trackingNo,
            platform = Platform.PDD,
            station = stationName,
            stationAddress = stationAddress,
            trackingNo = trackingNo,
            pickupCode = stCode,
            summary = t.str("shipping_name"),
            imageUrl = t.str("pic_url"),
            status = status,
            arrivedAt = t.str("operation_time")?.parseTime(),
            fetchDeadline = null,
            raw = t.toString(),
        )
    }

    /** 单件查找和列表共用状态、脱敏过滤与门店解析，命中已签收单不再尝试补码。 */
    override suspend fun fetchPickupCode(cred: Credential, expressId: String): PickupCode? {
        if (!WaybillNumbers.isComplete(expressId)) return null
        val no = expressId.uppercase()
        val item = readParcels(cred, no).firstOrNull { it.trackingNo == no } ?: return null
        if (item.status != ExpressStatus.WAIT_PICKUP) return null
        return PickupCodes.match(PickupCode(no, platform, item.pickupCode ?: return null), no, platform)
    }

    /**
     * 快递详情（v1.0.10 弹窗，pdd.md §6.2/§6.3）：
     * ① tracking/search 识别快递公司（shipping_id/shipping_name）；
     * ② dsd/trackbox/shipping/track 查完整轨迹与在站状态（order_sn/source_type 取列表项原始
     *    JSON，缺失传空兜底；参数不全报 1000 → 轨迹降级为空，仅返回识别到的商品信息）。
     */
    override suspend fun fetchDetail(cred: Credential, item: ExpressItem): ExpressDetail? {
        val no = item.trackingNo?.takeIf { it.isNotBlank() } ?: return null
        val raw = item.raw?.let { r -> runCatching { json.parseToJsonElement(r).jsonObject }.getOrNull() }
        // 快递公司识别：列表项 raw 直出的 shipping_name 优先（零请求），缺失才调 tracking/search
        var shippingId = raw?.str("shipping_id")
        var shippingName = raw?.str("shipping_name")
        val picUrl = raw?.str("pic_url") ?: item.imageUrl
        // 驿站源包裹（package_out_list）无 order_sn/source_type 字段，shipping/track 会报 1000；
        // tracking/search 响应的 jump_url 里有 order_sn（2026-10-28 实测），从那里补
        var orderSn = raw?.str("order_sn") ?: ""
        var sourceType = raw?.str("source_type") ?: "6" // 快递助手来源单均为 6，实测驿站单传 6 也通过
        val needSearch = shippingId.isNullOrBlank() || shippingName.isNullOrBlank() || orderSn.isBlank()
        if (needSearch) {
            runCatching {
                val r = postApi(cred, API_TRACKING_SEARCH, """{"tracking_number":"$no"}""").obj("result")
                shippingId = shippingId ?: r?.str("shipping_id")
                shippingName = shippingName ?: r?.str("shipping_name")
                if (orderSn.isBlank()) {
                    val jump = r?.str("jump_url").orEmpty()
                    orderSn = Regex("order_sn=([^&]+)").find(jump)?.groupValues?.let { it[1] }?.let {
                        java.net.URLDecoder.decode(it, "UTF-8")
                    }.orEmpty()
                }
            }
        }
        var shippingStatus: Long? = null
        val tracks = runCatching {
            // ① 主站 GET 全量轨迹（快递公司视角：揽收→转运→派送→签收，10+ 条；
            //    2026-10-28 实测仅 query 四参数，缺 shipping_id/source_type 报 9990）
            var env = if (System.currentTimeMillis() < mainTrackCooldownUntil) null else getMainSiteTrack(cred, no, shippingId, sourceType)
            // 54001 限频：进入冷却期，冷却期内跳过主站直接用驿站域兜底（防连续请求雪上加霜）
            if (env?.str("error_code") == "54001") {
                mainTrackCooldownUntil = System.currentTimeMillis() + MAIN_TRACK_COOLDOWN_MS
                env = null
            }
            var shipping = env?.obj("shipping")
            // ② 降级：驿站域 POST（驿站视角，仅商家发货链路约 5 条，无快递轨迹）
            if (shipping == null) {
                val body = JsonObject(buildMap {
                    put("order_sn", JsonPrimitive(orderSn))
                    put("shipping_id", JsonPrimitive(shippingId ?: ""))
                    put("shipping_name", JsonPrimitive(shippingName ?: ""))
                    put("tracking_number", JsonPrimitive(no))
                    put("source_type", JsonPrimitive(sourceType))
                    put("entry_source", JsonPrimitive(9))
                    put("partial_shipment_period", JsonPrimitive(""))
                })
                shipping = postApi(cred, API_SHIPPING_TRACK, body.toString()).obj("shipping")
            }
            shippingStatus = shipping?.optLong("shipping_status")
            shippingName = shippingName ?: shipping?.str("shipping_name")
            // 实测 traces 结构（2026-10-28）：info=文案 / time=时间 / statusTag=状态标签；
            // track_events 是订阅提醒等嵌套干扰项，不参与轨迹
            shipping?.arr("traces")?.mapNotNull { el ->
                val t = el as? JsonObject ?: return@mapNotNull null
                TrackPoint(
                    // opName 是时间线标题（UI 单行截断）：放短状态标签；长文案 info 放 description（不限行）
                    opName = t.str("statusTag") ?: t.str("desc") ?: t.str("op_name"),
                    opTime = t.str("time") ?: t.str("op_time") ?: t.str("scan_time"),
                    description = t.str("info"),
                )
            }.orEmpty()
        }.getOrNull().orEmpty()
        if (tracks.isEmpty() && picUrl == null && shippingName.isNullOrBlank()) return null
        return ExpressDetail(
            trackingNo = no,
            // 列表直出的状态文案最准（assistant：待发货/运输中/已签收）；接口状态码为辅
            // （实测 shipping/track 新体系 20=运输中，旧文档 200/400/500 保留兼容）
            statusDesc = raw?.str("status_type_desc")
                ?: when (shippingStatus) {
                    20L, 200L -> "运输中"
                    400L, 40L -> "待取件"
                    500L, 50L -> "已签收"
                    else -> null
                },
            courier = shippingName,
            goodsName = item.summary,
            goodsImage = picUrl,
            tracks = tracks,
        )
    }

    /**
     * 从 track_desc 提取驿站/代收点名：「已到达[妈妈驿站]xxx」「已投递...在【xxx】」「已派送至【xxx】」。
     * 仅在描述确实是"投递到站"语境时提取，避免把中转/揽收描述里的【xxx】（如快递网点名）
     * 误当成驿站名 —— 那是快递页驿站名显示错误的另一来源。
     */
    private fun String?.extractStation(): String? {
        val s = this ?: return null
        STATION_ARRIVE_REGEX.find(s)?.let { return (it.groupValues[1] + it.groupValues[2]).trim() }
        // 只有投递/派送语境才采信【】内容；「已揽收【xx营业部】」等运输语境不提取
        if (STATION_DELIVERY_CONTEXT.containsMatchIn(s)) {
            STATION_BRACKET_REGEX.find(s)?.let { return it.groupValues[1].trim() }
        }
        return null
    }

    /** YYB getCode 返回 JSON {"code","errMsg"} → 取 code；缺 code 抛 ParseFailed（附原文便于定位） */
    private fun extractWxCode(raw: String): String {
        val code = WX_CODE_REGEX.find(raw)?.groupValues?.get(1).orEmpty()
        if (code.isBlank()) throw PlatformError.ParseFailed(platform, "YYB 取 code 失败")
        return code
    }

    /**
     * 业务请求（pdd.md §2）：POST https://mobile.yangkeduo.com/proxy/api/<api>，
     * 必需头仅 anti-content（每次新生成）+ accesstoken（§1.4：Origin/Referer/UA 非必需）。
     * error_code 40001 → NeedRelogin；其余非 0 → ParseFailed。
     * v1.0.10：全接口走全局闸门串行——启动时 MainViewModel checkAlive 与 ExpressViewModel
     * 列表拉取并发打接口会触发 54001（查询频率太快），且 anti-content 的 WebView 生成
     * 不宜并发；串行后请求间隔为真实 HTTP 往返，实测安全。
     */
    private suspend fun postApi(cred: Credential, api: String, body: String): JsonObject {
        var env = postApiOnce(cred, api, body)
        if (env.str("error_code") != "54001") return env
        for ((idx, backoffMs) in RATE_LIMIT_BACKOFFS_MS.withIndex()) {
            // 写入全局冷却时间窗，防止身份码等其他 PDD 请求在退避期插队撞限流
            rateLimitCooldownUntilMs = System.currentTimeMillis() + backoffMs
            delay(backoffMs)
            env = postApiOnce(cred, api, body)
            if (env.str("error_code") != "54001") return env
        }
        throw PlatformError.RateLimited(platform)
    }

    private suspend fun postApiOnce(cred: Credential, api: String, body: String): JsonObject = requestGate.withLock {
        val now = System.currentTimeMillis()
        val waitUntil = maxOf(lastRequestAtMs + MIN_REQUEST_GAP_MS, rateLimitCooldownUntilMs)
        if (waitUntil > now) delay(waitUntil - now)
        val ac = try {
            antiContent.generate()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            throw PlatformError.ParseFailed(platform, "拼多多安全校验初始化失败，请重试")
        }
        val cookieHeader = buildString {
            append("PDDAccessToken=").append(cred.token)
            cred.extra["pdd_user_id"]?.takeIf { it.isNotBlank() }?.let { append("; pdd_user_id=").append(it) }
            cred.extra["pdd_uin"]?.takeIf { it.isNotBlank() }?.let { append("; pdd_user_uin=").append(it) }
        }
        val request = Request.Builder()
            .url("$PROXY_BASE$api")
            .header("User-Agent", WX_UA)
            .header("Referer", "https://mobile.yangkeduo.com/")
            .header("Origin", "https://mobile.yangkeduo.com")
            .header("anti-content", ac)
            .header("accesstoken", cred.token)
            .header("Cookie", cookieHeader)
            .post(body.toRequestBody("application/json;charset=UTF-8".toMediaType()))
            .build()
        val (httpCode, isOk, text) = try {
            withContext(Dispatchers.IO) {
                http.newCall(request).execute().use { resp ->
                    Triple(resp.code, resp.isSuccessful, resp.body?.string().orEmpty())
                }
            }
        } catch (e: IOException) {
            lastRequestAtMs = System.currentTimeMillis()
            throw PlatformError.NetworkError(platform, e)
        }
        lastRequestAtMs = System.currentTimeMillis()
        val env = runCatching { json.parseToJsonElement(text).jsonObject }.getOrNull()
        if (env == null) {
            if (!isOk) throw PlatformError.NetworkError(platform, IOException("HTTP $httpCode"))
            throw PlatformError.ParseFailed(platform, "响应非 JSON")
        }
        val errCode = env.str("error_code")
        if (errCode == "40001") throw PlatformError.NeedRelogin(platform)
        if (errCode == "54001") return@withLock env
        if (errCode != null && errCode != "0") {
            throw PlatformError.ParseFailed(platform, sanitizePddError(env.str("error_msg"), errCode))
        }
        if (!isOk) throw PlatformError.NetworkError(platform, IOException("HTTP $httpCode"))
        env
    }

    /** 全局请求闸门（本 @Singleton 全实例共享）：登录/业务请求统一串行，防并发限频 */
    private val requestGate = Mutex()

    @Volatile
    private var lastRequestAtMs: Long = 0L

    /** 触发 54001 后所有 PDD 请求共享的冷却截止时间戳（防并发请求在退避期插队） */
    @Volatile
    private var rateLimitCooldownUntilMs: Long = 0L

    /** 主站轨迹接口 54001 限频冷却截止（ms 时间戳）：冷却期内 fetchDetail 跳过主站直接降级 */
    @Volatile
    private var mainTrackCooldownUntil: Long = 0L

    /** 54001 冷却时长：90s 后自动重试主站（实测限频为账号级短窗口） */
    private val MAIN_TRACK_COOLDOWN_MS = 90_000L

    /**
     * 主站 GET 轨迹（add-package 页 trackDetail 同款，2026-10-28 实测打通）：
     * GET $PROXY_BASE/api/express/shipping/track?tracking_number=&entry_source=9&shipping_id=&source_type=
     * 返回快递公司全量轨迹（揽收→转运→派送→签收 10+ 条）；缺 shipping_id/source_type 报 9990。
     * 与驿站域 POST shipping/track（仅商家发货链路约 5 条）互补；任何失败返回 null 由调用方降级。
     */
    private suspend fun getMainSiteTrack(cred: Credential, no: String, shippingId: String?, sourceType: String?): JsonObject? =
        requestGate.withLock {
            val ac = try {
                antiContent.generate()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                null
            } ?: return@withLock null
            val qs = buildString {
                append("?tracking_number=").append(java.net.URLEncoder.encode(no, "UTF-8"))
                append("&entry_source=9")
                if (!shippingId.isNullOrBlank()) append("&shipping_id=").append(java.net.URLEncoder.encode(shippingId, "UTF-8"))
                if (!sourceType.isNullOrBlank()) append("&source_type=").append(java.net.URLEncoder.encode(sourceType, "UTF-8"))
            }
            val request = Request.Builder()
                .url("$PROXY_BASE/api/express/shipping/track$qs")
                .header("anti-content", ac)
                .header("accesstoken", cred.token)
                .get()
                .build()
            try {
                withContext(Dispatchers.IO) {
                    http.newCall(request).execute().use { resp ->
                        if (!resp.isSuccessful) return@use null
                        resp.body?.string().orEmpty()
                    }
                }?.let { text ->
                    runCatching { json.parseToJsonElement(text).jsonObject }.getOrNull()
                }
            } catch (e: IOException) {
                null
            }
        }

    private val json = Json { ignoreUnknownKeys = true }

    private fun JsonObject.str(key: String): String? =
        (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.content?.takeIf { it.isNotBlank() }

    private fun JsonObject.optLong(key: String): Long? = str(key)?.toLongOrNull()

    private fun JsonObject.obj(key: String): JsonObject? = this[key] as? JsonObject

    private fun JsonObject.arr(key: String): List<JsonElement> =
        (this[key] as? JsonArray)?.toList() ?: emptyList()

    /** "2026-09-26 10:45:00" → epoch 毫秒（本地时区）；解析失败返回 null */
    private fun String.parseTime(): Long? = try {
        SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.CHINA).parse(this)?.time
    } catch (_: Exception) {
        null
    }

    /** "name=value; Path=/; ..." → (name, value)：取首个分号段，value 内含 '=' 时按首个 '=' 切分 */
    private fun parseCookiePair(raw: String): Pair<String, String>? {
        val first = raw.substringBefore(';').trim()
        val idx = first.indexOf('=')
        if (idx <= 0) return null
        return first.substring(0, idx).trim() to first.substring(idx + 1).trim()
    }

    /** 302 响应快照（withContext(IO) 内采集，外部解析） */
    private data class RespSnapshot(
        val setCookies: List<String>,
        val httpCode: Int,
        val location: String?,
        val body: String,
    )

    private companion object {

        /** 快递助手翻页间隔（54001 查询频率太快，2026-09-29 实测） */
        const val PAGE_DELAY_MS = 2200L

        /** 两个数据源之间的间隔 */
        const val SOURCE_DELAY_MS = 1500L

        /** 任意两次业务接口的最小间隔，防止身份码与快递列表背靠背并发触发 54001 */
        const val MIN_REQUEST_GAP_MS = 1500L

        /** 触发 54001 限频时的渐进式退避重试等待 */
        val RATE_LIMIT_BACKOFFS_MS = listOf(2800L, 5500L)

        /** 多多驿站微信 appid（pdd.md §1） */
        const val APPID = "wx913449bbda3b9f9a"

        /** 登录兑换端点（pdd.md §4.2.4 实测域名；YYB js_code 直接可换） */
        const val LOGIN_URL = "https://mdkd.pinduoduo.com/weixin/login"

        /** 业务网关（pdd.md §1.3：mdkd 直连被 WAF 405，须走 mobile proxy） */
        const val PROXY_BASE = "https://mobile.yangkeduo.com/proxy/api"

        /** 包裹列表（实测：combine_list 待取件按驿站分组 + package_out_list 已取出） */
        const val API_STATION_PACKAGE = "/api/express_trackbox/station/package"

        /** 快递助手列表（主站按手机号聚合全驿站快递，2026-09-29 实测：妈妈驿站 YT 单出取件码） */
        const val API_ASSISTANT_LIST = "/api/express_trackbox/list"

        /** 快递公司识别（pdd.md §6.2：tracking_number → shipping_id/shipping_name/pic_url） */
        const val API_TRACKING_SEARCH = "/api/express_trackbox/express/tracking/search"

        /** 单件轨迹（pdd.md §6.3，=track 页 trackDetail；参数不全报 1000 非法参数） */
        const val API_SHIPPING_TRACK = "/api/express/dsd/trackbox/shipping/track"

        /** 投递信息中用方头括号标记的驿站名。 */
        val STATION_BRACKET_REGEX = Regex("【([^】]+)】")

        /** track_desc 投递到站语境（揽收/中转/运输语境的【网点】不作为驿站名） */
        val STATION_DELIVERY_CONTEXT = Regex("投递|派送|代收|驿站|放至|存放")

        /** 身份码（2026-12-10 真机实测：entry_source:"DD" → dd 前缀码） */
        const val API_IDENTIFICATION_CODE = "/api/express_trackbox/generate_identification_code"

        /** 微信内置浏览器 UA（pdd.md §4.2.4：PC/手机微信 UA 均可） */
        const val WX_UA =
            "Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 (KHTML, like Gecko) " +
                "Version/4.0 Chrome/116.0.0.0 Mobile Safari/537.36 MicroMessenger/8.0.49"

        /** getCode 返回 JSON 里的 code 字段 */
        val WX_CODE_REGEX = Regex("\"code\"\\s*:\\s*\"([^\"]+)\"")
    }
}

/** 优先使用剩余毫秒数，兼容毫秒时间戳。拒绝过期或不完整的响应，避免用默认时长复活旧码。 */
internal fun pddIdentity(result: JsonObject?, requestedAt: Long): IdentityCode =
    NishiRollout.execute(
        domain = NishiDomain.PICKUP,
        native = { pddIdentityNativeOrNull(result, requestedAt) },
        generated = {
            result?.let { genParsePddIdentity(it.toString(), requestedAt)?.toNativePddIdentity() }
        },
    ) ?: throw PlatformError.ParseFailed(Platform.PDD, "拼多多未返回有效身份码，请重新获取")

private fun pddIdentityNativeOrNull(result: JsonObject?, requestedAt: Long): IdentityCode? {
    val fields = result ?: return null
    val code = (fields["identification_code"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim() ?: return null
    if (code.length !in 6..80 || code.any { it !in '!'..'~' || it == '*' }) return null
    val expiry = (fields["expire_mills"] as? JsonPrimitive)?.content?.toLongOrNull() ?: return null
    if (requestedAt !in 0L..(Long.MAX_VALUE - 86_400_000L)) return null
    val remaining = if (expiry >= 1_000_000_000_000L) expiry - requestedAt else expiry
    if (remaining !in 1_000L..86_400_000L) return null
    return IdentityCode(Platform.PDD, CodeType.BARCODE, code, requestedAt + remaining)
}

private val STATION_ARRIVE_REGEX = Regex("""到达\[([^\]]+)\]([^，。\s]{2,25})""")
private val DESCRIPTION_CODE = Regex("""(?:取件码|取货码|提货码|取件凭据)[:：\s]*([A-Za-z0-9-]{3,16})(?![A-Za-z0-9*＊-])""")

/** 已签收、已过期的物流历史里可能仍含原码。只从取件专用字段或明确文案读取。 */
internal fun pddPickup(item: JsonObject): Pair<ExpressStatus, String?> = NishiRollout.execute(
    domain = NishiDomain.PICKUP,
    native = { pddPickupNative(item) },
    generated = {
        val parsed = genParsePddPickup(item.toString())
        if (parsed != null) parsed.status.toNativePddStatus() to parsed.code else ExpressStatus.UNKNOWN to null
    },
)

private fun pddPickupNative(item: JsonObject): Pair<ExpressStatus, String?> {
    fun field(key: String) = (item[key] as? JsonPrimitive)?.takeUnless { it is JsonNull }?.content?.trim()
    val status = field("status_type")?.toLongOrNull()
    val label = field("status_type_desc").orEmpty()
    val desc = field("track_desc").orEmpty()
    if (status == 500L || status == 50L || "已签收" in label || "已取" in label ||
        "已取件" in desc || "已取出" in desc || "本人已签收" in desc) return ExpressStatus.PICKED to null
    if ("已过期" in label || "已退回" in label || "超时退回" in desc) return ExpressStatus.TIMEOUT to null
    val code = sequenceOf(field("pick_code"), field("pickup_code"), DESCRIPTION_CODE.find(desc)?.groupValues?.get(1))
        .filterNotNull().map { it.removePrefix("取件码").trimStart(':', '：', ' ') }
        .firstOrNull { PickupCodes.usable(it) && !it.equals(field("tracking_number"), ignoreCase = true) }
    val state = when {
        code != null || status == 400L || status == 40L || "待取" in label ||
            "待取" in desc || "代收" in desc || "驿站" in desc ||
            STATION_ARRIVE_REGEX.containsMatchIn(desc) -> ExpressStatus.WAIT_PICKUP
        status == 200L || status == 20L || status == 300L || status == 30L -> ExpressStatus.IN_TRANSIT
        else -> ExpressStatus.UNKNOWN
    }
    return state to code
}

internal fun sanitizePddError(rawMsg: String?, errCode: String): String = NishiRollout.execute(
    domain = NishiDomain.PICKUP,
    native = { sanitizePddErrorNative(rawMsg, errCode) },
    generated = { genSanitizePddError(rawMsg, errCode) },
)

private fun sanitizePddErrorNative(rawMsg: String?, errCode: String): String {
    val clean = rawMsg.orEmpty().replace(Regex("\\s+"), " ").trim()
    val unsafe = clean.isEmpty() ||
        clean.length > 40 ||
        clean.contains('{') ||
        clean.contains('}') ||
        clean.contains('"') ||
        Regex("https?://", RegexOption.IGNORE_CASE).containsMatchIn(clean) ||
        Regex("1\\d{2}\\*{2,6}\\d{2,4}").containsMatchIn(clean) ||
        Regex("1\\d{10}").containsMatchIn(clean) ||
        Regex("\\d{7,}").containsMatchIn(clean) ||
        Regex("token|cookie|uid|uin|access", RegexOption.IGNORE_CASE).containsMatchIn(clean)
    return if (unsafe) "拼多多请求失败（错误码 $errCode）" else "$clean ($errCode)"
}

private fun GenIdentityCode.toNativePddIdentity(): IdentityCode = IdentityCode(
    platform = when (platform) {
        GenPlatform.Pdd -> Platform.PDD
        GenPlatform.Taobao -> Platform.TAOBAO
        GenPlatform.Sf -> Platform.SF
    },
    type = when (type) {
        GenCodeType.Qr -> CodeType.QR
        GenCodeType.Barcode -> CodeType.BARCODE
        GenCodeType.ImageUrl -> CodeType.IMAGE_URL
    },
    content = content,
    expireAt = expireAt,
)

private fun GenExpressStatus.toNativePddStatus(): ExpressStatus = when (this) {
    GenExpressStatus.WaitPickup -> ExpressStatus.WAIT_PICKUP
    GenExpressStatus.InTransit -> ExpressStatus.IN_TRANSIT
    GenExpressStatus.Picked -> ExpressStatus.PICKED
    GenExpressStatus.Timeout -> ExpressStatus.TIMEOUT
    GenExpressStatus.Unknown -> ExpressStatus.UNKNOWN
}
