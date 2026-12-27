package com.fengkao.timetable.data.grades

import com.fengkao.timetable.data.net.SharedHttp
import android.content.Context
import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.TermSpec
import com.fengkao.timetable.data.classroom.EmptyClassroomItem
import com.fengkao.timetable.data.classroom.EmptyClassroomMeta
import com.fengkao.timetable.data.classroom.EmptyClassroomParser
import com.fengkao.timetable.data.classroom.EmptyClassroomQuery
import com.fengkao.timetable.data.model.CachedSchedule
import com.fengkao.timetable.data.schedule.WebScheduleParser
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import okhttp3.Call
import okhttp3.Callback
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.FormBody
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import org.jsoup.Jsoup
import java.io.IOException
import java.security.KeyFactory
import java.security.spec.RSAPublicKeySpec
import java.util.Base64
import java.util.concurrent.ConcurrentHashMap
import javax.crypto.Cipher
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * 郑州师范学院教务直连登录 + 成绩查询。
 *
 * 登录协议参考 zfn_api：login_getPublicKey → login_slogin；成绩接口参考
 * `cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005` 及备用 `cjcx_cxDgXscj.html`。
 */
class GradeRepository(
    @Suppress("UNUSED_PARAMETER") private val context: Context? = null,
    baseClient: OkHttpClient = SharedHttp.base,
    private val sessionStore: AcademicSessionStore? = null,
    baseUrlOverride: String = AcademicSessionStore.DEFAULT_JWGLXT_URL,
) {

    sealed interface Outcome {
        data class Success(
            val snapshot: GradeSnapshot? = null,
            val schedule: CachedSchedule? = null,
        ) : Outcome
        data class Failure(val message: String) : Outcome
    }

    private val baseUrl: String = baseUrlOverride.trimEnd('/') + "/"
    private val targetHost: String = baseUrl.toHttpUrl().host

    @Volatile
    private var sessionReady = false

    private val cookieJar = MemoryCookieJar()
    private val sharedClient = baseClient.newBuilder()
        .followRedirects(true)
        .build()
    private val client = baseClient.newBuilder()
        .cookieJar(cookieJar)
        .followRedirects(true)
        .build()

    @Volatile
    private var lastGradeEndpoint: String? = null

    fun lastConfirmedGradeEndpoint(): String? = lastGradeEndpoint

    fun hasSession(): Boolean = sessionReady

    /** 进程重启或 Cookie 过期后，使用本机加密保存的凭据静默恢复教务会话。 */
    suspend fun ensureSession(account: String, password: String): ApiResult<Unit> = withContext(Dispatchers.IO) {
        if (sessionReady && cookieJar.header(targetHost).isNotBlank()) return@withContext ApiResult.Ok(Unit)
        val storedCookie = sessionStore?.cookieHeader().orEmpty()
        if (storedCookie.isNotBlank() && (account.isBlank() || password.isBlank())) {
            cookieJar.seedFromHeader(baseUrl.toHttpUrl(), storedCookie)
            sessionReady = true
            return@withContext ApiResult.Ok(Unit)
        }
        if (account.isBlank() || password.isBlank()) {
            return@withContext ApiResult.Err("请先在“我的 → 校园服务账户 → 教务系统账户”登录教务系统")
        }
        when (val err = loginSessionOnly(account, password)) {
            null -> ApiResult.Ok(Unit)
            else -> ApiResult.Err(err)
        }
    }

    private suspend fun loginSessionOnly(account: String, password: String): String? {
        if (account.isBlank() || password.isBlank()) return "请输入学号和密码"
        return try {
            cookieJar.clear()
            val loginUrlStr = baseUrl + "xtgl/login_slogin.html"
            val loginPage = client.newCall(
                Request.Builder()
                    .url(loginUrlStr)
                    .header("User-Agent", BROWSER_USER_AGENT)
                    .header("Accept", HTML_ACCEPT)
                    .get()
                    .build()
            ).awaitResponse().use { resp ->
                if (!resp.isSuccessful) return "教务系统暂时无法访问（HTTP ${resp.code}）"
                resp.body?.string().orEmpty()
            }
            val csrf = inputValue(loginPage, "csrftoken")
                ?: return "教务登录页缺少 csrftoken"
            val mmsfjm = inputValue(loginPage, "mmsfjm")?.trim()
            val encrypted = if (mmsfjm == "0") {
                password
            } else {
                val keyJson = client.newCall(
                    Request.Builder()
                        .url(baseUrl + "xtgl/login_getPublicKey.html?time=" + System.currentTimeMillis())
                        .header("User-Agent", BROWSER_USER_AGENT)
                        .header("Referer", loginUrlStr)
                        .header("X-Requested-With", "XMLHttpRequest")
                        .get()
                        .build()
                ).awaitResponse().use { it.body?.string().orEmpty() }
                val key = runCatching { JSONObject(keyJson) }.getOrNull()
                    ?: return "获取教务公钥失败"
                encryptPassword(
                    password,
                    key.optString("modulus"),
                    key.optString("exponent"),
                )
            }
            val formBuilder = FormBody.Builder()
                .add("csrftoken", csrf)
                .add("language", "zh_CN")
                .add("ydType", "")
                .add("yhm", account.trim())
                .add("mm", encrypted)
            if (loginPage.contains("id=\"hidMm\"", ignoreCase = true) ||
                loginPage.contains("id='hidMm'", ignoreCase = true)
            ) {
                formBuilder.add("mm", encrypted)
            }
            val (loginBody, finalUrl) = client.newCall(
                Request.Builder()
                    .url("$loginUrlStr?time=${System.currentTimeMillis()}")
                    .header("User-Agent", BROWSER_USER_AGENT)
                    .header("Accept", HTML_ACCEPT)
                    .header("Referer", loginUrlStr)
                    .post(formBuilder.build())
                    .build()
            ).awaitResponse().use { resp ->
                resp.body?.string().orEmpty() to resp.request.url.toString()
            }
            val tip = Regex("""<p[^>]*id=["']tips["'][^>]*>(.*?)</p>""", RegexOption.DOT_MATCHES_ALL)
                .find(loginBody)?.groupValues?.getOrNull(1)?.replace(Regex("<[^>]+>"), "")?.trim()
            val explicitError = tip?.contains("用户名或密码") == true ||
                tip?.contains("验证码") == true ||
                tip?.contains("密码") == true ||
                tip?.contains("不存在") == true ||
                tip?.contains("锁定") == true ||
                tip?.contains("最大登录失败次数") == true
            if (explicitError) {
                return when {
                    tip.contains("用户名或密码") -> "用户名或密码不正确"
                    tip.contains("验证码") -> "需要验证码，请改用网页登录导入"
                    tip.contains("锁定") || tip.contains("最大登录失败次数") -> "教务账号受限，请在教务官网核对"
                tip.contains("不存在") -> "无法确认该教务账号，请核对学号"
                    else -> "教务登录失败，请检查账号密码"
                }
            }
            if (loginPage(loginBody) &&
                !loginBody.contains("index_initMenu") &&
                !finalUrl.contains("index_initMenu")
            ) {
                return "未取得有效的教务会话，请核对账号或改用网页登录"
            }
            val header = cookieJar.header(targetHost)
            if (header.isBlank()) {
                return "教务登录未返回有效 Cookie，请改用网页登录导入"
            }
            sessionReady = true
            sessionStore?.saveCookieHeader(header)
            null
        } catch (e: CancellationException) {
            throw e
        } catch (e: IOException) {
            "连接教务系统失败，请检查网络后重试"
        } catch (e: Exception) {
            "教务登录失败"
        }
    }

    /**
     * 登录并读取课表/成绩。
     *
     * [reuseSession] 为 true 时（后台定时同步），先用已保存的教务 Cookie 直接读课表，
     * 复用失败（会话失效或读取异常）才走完整的账号密码登录，减少登录请求次数与被风控的概率。
     * 仅在 [includeSchedule] 为 true 时生效：复用会话返回的课表学号必须和登录账号一致。
     */
    suspend fun loginAndFetch(
        account: String,
        password: String,
        includeSchedule: Boolean = false,
        reuseSession: Boolean = false,
        term: TermSpec = TermCalculator.autoTerm(),
    ): Outcome = withContext(Dispatchers.IO) {
        if (reuseSession && includeSchedule && ensureCookieInJar()) {
            val reused = fetchWithCurrentSession(includeSchedule = true, expectedStudentId = account.trim(), term = term)
            // 会话失效、空课表或无法核对学号时，按保存的账号密码重新登录。
            if (reused is Outcome.Success) return@withContext reused
        }
        val loginErr = loginSessionOnly(account, password)
        if (loginErr != null) return@withContext Outcome.Failure(loginErr)
        fetchWithCurrentSession(includeSchedule, term = term)
    }

    private suspend fun fetchWithCurrentSession(
        includeSchedule: Boolean,
        expectedStudentId: String? = null,
        term: TermSpec = TermCalculator.autoTerm(),
    ): Outcome {
        // 验证学号和读取成绩要使用同一份会话，避免期间 WebView 登录替换共享 Cookie。
        val reusedCookies = expectedStudentId?.let { cookieJar.copyForHost(targetHost) }
        val scheduleClient = reusedCookies?.let { client.newBuilder().cookieJar(it).build() } ?: client
        return try {
            val xqm = xqmOf(term.term)
            var schedule: CachedSchedule? = null
            if (includeSchedule) {
                val scheduleForm = FormBody.Builder()
                    .add("xnm", term.xnm.toString())
                    .add("xqm", xqm)
                    .build()
                val scheduleBody = scheduleClient.newCall(
                    Request.Builder()
                        .url(baseUrl + "kbcx/xskbcx_cxXsKb.html?gnmkdm=N2151")
                        .header("User-Agent", BROWSER_USER_AGENT)
                        .header("Referer", baseUrl + "kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N2151")
                        .header("X-Requested-With", "XMLHttpRequest")
                        .post(scheduleForm)
                        .build()
                ).awaitResponse().use { resp ->
                    if (isSessionExpiredCode(resp.code) || isLoginRedirect(resp.request.url)) {
                        invalidateSession()
                        return Outcome.Failure(SESSION_EXPIRED_MESSAGE)
                    }
                    resp.body?.string().orEmpty()
                }
                if (loginPage(scheduleBody)) {
                    invalidateSession()
                    return Outcome.Failure(SESSION_EXPIRED_MESSAGE)
                }
                val scheduleJson = runCatching { JSONObject(scheduleBody) }.getOrNull()
                if (scheduleJson != null) {
                    val wrappedSchedule = JSONObject()
                        .put("xnm", term.xnm)
                        .put("xqm", xqm)
                        .put("data", scheduleJson.toString())
                    schedule = WebScheduleParser.parse(wrappedSchedule)
                }
                if (schedule == null) return Outcome.Failure("没有读取到课表，请稍后重试")
                if (expectedStudentId != null &&
                    (expectedStudentId.isBlank() || schedule.student.studentId != expectedStudentId)
                ) {
                    return Outcome.Failure("无法确认教务会话与当前学号一致")
                }
            }
            val grades = if (reusedCookies == null) fetchGrades(term) else fetchGrades(term, reusedCookies.header(targetHost))
            val snapshot = (grades as? Outcome.Success)?.snapshot
            if (snapshot == null && schedule == null) {
                return Outcome.Failure("当前学期暂无成绩，或成绩尚未公布")
            }
            Outcome.Success(snapshot = snapshot, schedule = schedule)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Outcome.Failure("登录或读取成绩失败")
        }
    }

    sealed interface ApiResult<out T> {
        data class Ok<T>(val value: T) : ApiResult<T>
        data class Err(val message: String) : ApiResult<Nothing>
    }

    private val xhrHeaders: Map<String, String>
        get() = mapOf(
            "User-Agent" to BROWSER_USER_AGENT,
            "Referer" to baseUrl + "xtgl/index_initMenu.html",
            "X-Requested-With" to "XMLHttpRequest",
        )

    private suspend fun ensureCookieInJar(): Boolean {
        if (sessionReady && cookieJar.header(targetHost).isNotBlank()) return true
        val saved = sessionStore?.cookieHeader().orEmpty()
        if (saved.isNotBlank()) {
            cookieJar.seedFromHeader(baseUrl.toHttpUrl(), saved)
            sessionReady = true
            return true
        }
        return false
    }

    private fun sessionError(): ApiResult.Err =
        if (sessionReady) ApiResult.Err("读取失败") else ApiResult.Err("请先在“我的 → 校园服务账户 → 教务系统账户”登录教务系统")

    private suspend fun Call.awaitResponse(): Response = suspendCancellableCoroutine { cont ->
        cont.invokeOnCancellation { cancel() }
        enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                if (cont.isActive) cont.resumeWithException(e)
            }
            override fun onResponse(call: Call, response: Response) {
                if (cont.isActive) cont.resume(response) else response.close()
            }
        })
    }

    private suspend fun getPage(url: String): String = client.newCall(
        Request.Builder()
            .url(url)
            .header("User-Agent", BROWSER_USER_AGENT)
            .header("Accept", HTML_ACCEPT)
            .header("Referer", baseUrl + "xtgl/index_initMenu.html")
            .get()
            .build()
    ).awaitResponse().use { resp ->
        if (isSessionExpiredCode(resp.code) || isLoginRedirect(resp.request.url)) throw SessionExpiredException()
        if (!resp.isSuccessful) throw IOException("HTTP ${resp.code}")
        resp.body?.string().orEmpty()
    }

    private val singleWrite = client.newBuilder()
        .retryOnConnectionFailure(false).followRedirects(false).followSslRedirects(false).build()

    private suspend fun post(url: String, form: FormBody, transport: OkHttpClient = client): String = transport.newCall(
        Request.Builder()
            .url(url)
            .apply { xhrHeaders.forEach { (k, v) -> header(k, v) } }
            .post(form)
            .build()
    ).awaitResponse().use { resp ->
        if (isSessionExpiredCode(resp.code) || isLoginRedirect(resp.request.url)) throw SessionExpiredException()
        if (!resp.isSuccessful) throw IOException("HTTP ${resp.code}")
        resp.body?.string().orEmpty()
    }

    private fun loginPage(body: String): Boolean {
        if (body.isBlank()) return false
        return (body.contains("login_slogin") && body.contains("csrftoken")) ||
            body.contains("<h5>用户登录</h5>") ||
            (body.contains("用户登录") && body.contains("csrftoken")) ||
            body.contains("统一身份认证平台")
    }

    /** 考试信息。 */
    suspend fun fetchExams(): ApiResult<List<ExamRecord>> = withContext(Dispatchers.IO) {
        if (!ensureCookieInJar()) return@withContext sessionError()
        val term = TermCalculator.autoTerm()
        val xqm = xqmOf(term.term)
        val body = try {
            post(
                baseUrl + "kwgl/kscx_cxXsksxxIndex.html?doType=query&gnmkdm=N358105",
                FormBody.Builder()
                    .add("xnm", term.xnm.toString())
                    .add("xqm", xqm)
                    .add("_search", "false")
                    .add("nd", System.currentTimeMillis().toString())
                    .add("queryModel.showCount", "100")
                    .add("queryModel.currentPage", "1")
                    .add("queryModel.sortName", "")
                    .add("queryModel.sortOrder", "asc")
                    .add("time", "0")
                    .build(),
            )
        } catch (e: CancellationException) {
            throw e
        } catch (_: SessionExpiredException) {
            invalidateSession()
            return@withContext ApiResult.Err("教务会话已失效，请重新登录")
        } catch (e: Exception) {
            return@withContext ApiResult.Err("读取考试信息失败")
        }
        if (loginPage(body)) {
            invalidateSession()
            return@withContext ApiResult.Err("教务会话已失效，请重新登录")
        }
        runCatching {
            val items = JSONObject(body).optJSONArray("items") ?: JSONArray()
            ApiResult.Ok((0 until items.length()).map { i ->
                val o = items.getJSONObject(i)
                ExamRecord(
                    title = o.optString("kcmc"),
                    time = o.optString("kssj"),
                    place = o.optString("cdmc"),
                    seat = o.optString("zwh"),
                    teacher = o.optString("jsxx"),
                    examName = o.optString("ksmc"),
                    credit = o.optString("xf"),
                )
            })
        }.getOrElse { ApiResult.Err(it.message ?: "考试信息解析失败") }
    }

    /** 空教室楼栋/校区元信息（校历周次、可选楼栋）。 */
    suspend fun fetchEmptyClassroomMeta(
        term: TermSpec = TermCalculator.autoTerm(),
    ): ApiResult<EmptyClassroomMeta> = withContext(Dispatchers.IO) {
        if (!ensureCookieInJar()) return@withContext sessionError()
        val xqm = xqmOf(term.term)
        val referer = baseUrl + "cdjy/cdjy_cxKxcdlb.html?gnmkdm=N2155&layout=default"
        try {
            val xqjcBody = client.newCall(
                Request.Builder()
                    .url(baseUrl + "cdjy/cdjy_cxXqjc.html?gnmkdm=N2155&xqh_id=1&xnm=${term.xnm}&xqm=$xqm")
                    .header("User-Agent", BROWSER_USER_AGENT)
                    .header("Accept", HTML_ACCEPT)
                    .header("X-Requested-With", "XMLHttpRequest")
                    .header("Referer", referer)
                    .get()
                    .build()
            ).execute().use { resp ->
                if (isSessionExpiredCode(resp.code) || isLoginRedirect(resp.request.url)) {
                    invalidateSession()
                    return@withContext sessionError()
                }
                if (!resp.isSuccessful) return@withContext ApiResult.Err("读取空教室信息失败")
                resp.body?.string().orEmpty()
            }
            if (loginPage(xqjcBody)) {
                invalidateSession()
                return@withContext sessionError()
            }
            val qtlbBody = client.newCall(
                Request.Builder()
                    .url(baseUrl + "cdjy/cdjy_cxQtlb.html?gnmkdm=N2155")
                    .header("User-Agent", BROWSER_USER_AGENT)
                    .header("Accept", "application/json, text/javascript, */*; q=0.01")
                    .header("X-Requested-With", "XMLHttpRequest")
                    .header("Referer", referer)
                    .post(
                        FormBody.Builder()
                            .add("xnm", term.xnm.toString())
                            .add("xqm", xqm)
                            .add("xqh_id", "1")
                            .build()
                    )
                    .build()
            ).execute().use { resp ->
                if (isSessionExpiredCode(resp.code) || isLoginRedirect(resp.request.url)) {
                    invalidateSession()
                    return@withContext sessionError()
                }
                if (!resp.isSuccessful) return@withContext ApiResult.Err("读取空教室信息失败")
                resp.body?.string().orEmpty()
            }
            if (loginPage(qtlbBody)) {
                invalidateSession()
                return@withContext sessionError()
            }
            ApiResult.Ok(EmptyClassroomParser.parseMeta(xqjcBody, qtlbBody))
        } catch (e: Exception) {
            ApiResult.Err("读取空教室信息失败")
        }
    }

    /** 按周次/星期/节次查询可用空教室。 */
    suspend fun fetchEmptyClassrooms(
        query: EmptyClassroomQuery,
    ): ApiResult<List<EmptyClassroomItem>> = withContext(Dispatchers.IO) {
        if (!ensureCookieInJar()) return@withContext sessionError()
        val form = FormBody.Builder()
            .add("fwzt", "cx")
            .add("xqh_id", query.campusId)
            .add("xnm", query.xnm.toString())
            .add("xqm", xqmOf(query.term))
            .add("cdlb_id", "")
            .add("cdejlb_id", "")
            .add("qszws", "")
            .add("jszws", "")
            .add("cdmc", "")
            .add("lh", query.buildingCode)
            .add("jyfs", "0")
            .add("cdjylx", "")
            .add("zcd", query.weekMask().toString())
            .add("xqj", query.dayOfWeek.toString())
            .add("jcd", query.periodMask().toString())
            .add("_search", "false")
            .add("nd", System.currentTimeMillis().toString())
            .add("queryModel.showCount", "5000")
            .add("queryModel.currentPage", "1")
            .add("queryModel.sortName", "cdbh")
            .add("queryModel.sortOrder", "asc")
            .add("time", "1")
            .build()
        val body = try {
            client.newCall(
                Request.Builder()
                    .url(baseUrl + "cdjy/cdjy_cxKxcdlb.html?doType=query&gnmkdm=N2155")
                    .header("User-Agent", BROWSER_USER_AGENT)
                    .header("Accept", "application/json, text/javascript, */*; q=0.01")
                    .header("X-Requested-With", "XMLHttpRequest")
                    .header("Referer", baseUrl + "cdjy/cdjy_cxKxcdlb.html?gnmkdm=N2155&layout=default")
                    .post(form)
                    .build()
            ).execute().use { resp ->
                if (isSessionExpiredCode(resp.code) || isLoginRedirect(resp.request.url)) {
                    invalidateSession()
                    return@withContext ApiResult.Err(SESSION_EXPIRED_MESSAGE)
                }
                if (!resp.isSuccessful) return@withContext ApiResult.Err("读取空教室失败")
                resp.body?.string().orEmpty()
            }
        } catch (_: Exception) {
            return@withContext ApiResult.Err("读取空教室失败")
        }
        if (loginPage(body)) {
            invalidateSession()
            return@withContext ApiResult.Err(SESSION_EXPIRED_MESSAGE)
        }
        runCatching { JSONObject(body) }.getOrNull()
            ?: return@withContext ApiResult.Err("空教室数据解析失败")
        ApiResult.Ok(EmptyClassroomParser.parseClassrooms(body))
    }

    /** 教务通知 / 停补换课消息。 */
    suspend fun fetchNotifications(): ApiResult<List<AcademicNotice>> = withContext(Dispatchers.IO) {
        if (!ensureCookieInJar()) return@withContext sessionError()
        val body = try {
            post(
                baseUrl + "xtgl/index_cxDbsy.html?doType=query",
                FormBody.Builder()
                    .add("sfyy", "0")
                    .add("flag", "1")
                    .add("_search", "false")
                    .add("nd", System.currentTimeMillis().toString())
                    .add("queryModel.showCount", "1000")
                    .add("queryModel.currentPage", "1")
                    .add("queryModel.sortName", "cjsj")
                    .add("queryModel.sortOrder", "desc")
                    .add("time", "0")
                    .build(),
            )
        } catch (e: CancellationException) {
            throw e
        } catch (_: SessionExpiredException) {
            invalidateSession()
            return@withContext ApiResult.Err("教务会话已失效，请重新登录")
        } catch (e: Exception) {
            return@withContext ApiResult.Err("读取通知失败")
        }
        if (loginPage(body)) {
            invalidateSession()
            return@withContext ApiResult.Err("教务会话已失效，请重新登录")
        }
        runCatching {
            val items = JSONObject(body).optJSONArray("items") ?: JSONArray()
            ApiResult.Ok((0 until items.length()).map { i ->
                val o = items.getJSONObject(i)
                val raw = o.optString("xxnr")
                val split = raw.split(":", limit = 2)
                AcademicNotice(
                    title = o.optString("xxbt").ifBlank { o.optString("bt") },
                    type = if (split.size == 2) split[0] else "",
                    content = if (split.size == 2) split[1] else raw,
                    time = o.optString("cjsj"),
                )
            })
        }.getOrElse { ApiResult.Err(it.message ?: "通知解析失败") }
    }

    /** 已选课程。 */
    suspend fun fetchSelectedCourses(): ApiResult<List<SelectedCourse>> = withContext(Dispatchers.IO) {
        if (!ensureCookieInJar()) return@withContext sessionError()
        val term = TermCalculator.autoTerm()
        val xqm = xqmOf(term.term)
        val body = try {
            post(
                baseUrl + "xsxk/zzxkyzb_cxZzxkYzbChoosedDisplay.html?gnmkdm=N253512",
                FormBody.Builder()
                    .add("xkxnm", term.xnm.toString())
                    .add("xkxqm", xqm)
                    .build(),
            )
        } catch (e: CancellationException) {
            throw e
        } catch (_: SessionExpiredException) {
            invalidateSession()
            return@withContext ApiResult.Err("教务会话已失效，请重新登录")
        } catch (e: Exception) {
            return@withContext ApiResult.Err("读取已选课程失败")
        }
        if (loginPage(body)) {
            invalidateSession()
            return@withContext ApiResult.Err("教务会话已失效，请重新登录")
        }
        runCatching {
            val array = JSONArray(body)
            ApiResult.Ok((0 until array.length()).map { i ->
                val o = array.getJSONObject(i)
                SelectedCourse(
                    courseId = o.optString("kch"),
                    classId = o.optString("jxb_id"),
                    doId = o.optString("do_jxb_id"),
                    title = o.optString("kcmc"),
                    teacher = o.optString("jsxx"),
                    credit = o.optString("xf"),
                    category = o.optString("kklxmc"),
                    place = o.optString("jxdd"),
                    time = o.optString("sksj"),
                )
            })
        }.getOrElse { ApiResult.Err(it.message ?: "已选课程解析失败") }
    }

    /** 板块课列表。 */
    suspend fun fetchBlockCourses(block: Int): ApiResult<List<BlockCourse>> = withContext(Dispatchers.IO) {
        if (!ensureCookieInJar()) return@withContext sessionError()
        if (block !in 1..3) return@withContext ApiResult.Err("板块只能是 1、2、3")
        try {
            val head = getPage(baseUrl + "xsxk/zzxkyzb_cxZzxkYzbIndex.html?gnmkdm=N253512&layout=default")
            if (loginPage(head)) {
                invalidateSession()
                return@withContext ApiResult.Err("教务会话已失效，请重新登录")
            }
            val hidden = parseHidden(head)
            val tabs = Regex("""<a[^>]*role=["']tab["'][^>]*onclick=["']([^"']*)["']""", RegexOption.IGNORE_CASE)
                .findAll(head).mapNotNull { m ->
                    val quoted = Regex("""['"]([^'"]+)['"]""").findAll(m.groupValues[1])
                        .map { it.groupValues[1] }.toList()
                    if (quoted.size >= 2) quoted[0] to quoted[1] else null
                }.toList()
            if (block !in 1..tabs.size) return@withContext ApiResult.Err("没有找到选课板块，可能当前不在选课时间")
            val kklxdm = tabs[block - 1].first
            val xkkzId = tabs[block - 1].second
            val display = post(
                baseUrl + "xsxk/zzxkyzb_cxZzxkYzbDisplay.html?gnmkdm=N253512",
                FormBody.Builder().add("xkkz_id", xkkzId).add("xszxzt", "1").add("kspage", "0").build(),
            )
            hidden.putAll(parseHidden(display))
            val term = TermCalculator.autoTerm()
            val xqm = xqmOf(term.term)
            fun field(key: String) = hidden[key].orEmpty()
            val njdmId = field("njdm_id")
            val zyhId = field("zyh_id")
            val kchBody = post(
                baseUrl + "xsxk/zzxkyzb_cxZzxkYzbPartDisplay.html?gnmkdm=N253512",
                FormBody.Builder()
                    .add("bklx_id", field("bklx_id")).add("xqh_id", field("xqh_id"))
                    .add("zyfx_id", field("zyfx_id")).add("njdm_id", njdmId)
                    .add("bh_id", field("bh_id")).add("xbm", field("xbm"))
                    .add("xslbdm", field("xslbdm")).add("ccdm", field("ccdm"))
                    .add("xsbj", field("xsbj")).add("xkxnm", term.xnm.toString())
                    .add("xkxqm", xqm).add("kklxdm", kklxdm)
                    .add("kkbk", field("kkbk")).add("rwlx", field("rwlx"))
                    .add("kspage", "1").add("jspage", "10").build(),
            )
            val kchJson = JSONObject(kchBody).optJSONArray("tmpList") ?: JSONArray()
            if (kchJson.length() == 0) return@withContext ApiResult.Ok(emptyList())
            val results = mutableListOf<BlockCourse>()
            for (i in 0 until kchJson.length()) {
                val courseObj = kchJson.getJSONObject(i)
                val kchId = courseObj.optString("kch_id")
                if (kchId.isBlank()) continue
                val bkkBody = post(
                    baseUrl + "xsxk/zzxkyzb_cxJxbWithKchZzxkYzb.html?gnmkdm=N253512",
                    FormBody.Builder()
                        .add("bklx_id", field("bklx_id")).add("xkxnm", term.xnm.toString())
                        .add("xkxqm", xqm).add("xkkz_id", xkkzId)
                        .add("xqh_id", field("xqh_id")).add("zyfx_id", field("zyfx_id"))
                        .add("njdm_id", njdmId).add("bh_id", field("bh_id"))
                        .add("xbm", field("xbm")).add("xslbdm", field("xslbdm"))
                        .add("ccdm", field("ccdm")).add("xsbj", field("xsbj"))
                        .add("kklxdm", kklxdm).add("kch_id", kchId)
                        .add("kkbk", field("kkbk")).add("rwlx", field("rwlx"))
                        .add("zyh_id", zyhId).build(),
                )
                val bkkJson = JSONArray(bkkBody)
                for (j in 0 until bkkJson.length()) {
                    val b = bkkJson.getJSONObject(j)
                    results += BlockCourse(
                        courseId = kchId,
                        classId = b.optString("jxb_id"),
                        doId = b.optString("do_jxb_id"),
                        title = courseObj.optString("kcmc"),
                        teacher = b.optString("jsxx").ifBlank { courseObj.optString("jsxx") },
                        credit = courseObj.optString("xf"),
                        capacity = b.optString("jxbrl"),
                        selected = b.optString("yxzrs"),
                        place = b.optString("jxdd"),
                        time = b.optString("sksj"),
                        kklxdm = kklxdm,
                        njdmId = njdmId,
                        zyhId = zyhId,
                    )
                }
            }
            ApiResult.Ok(results)
        } catch (e: CancellationException) {
            throw e
        } catch (_: SessionExpiredException) {
            invalidateSession()
            ApiResult.Err("教务会话已失效，请重新登录")
        } catch (e: Exception) {
            ApiResult.Err("读取板块课失败")
        }
    }

    /** 选课。 */
    suspend fun selectCourse(course: BlockCourse, studentId: String): ApiResult<String> = withContext(Dispatchers.IO) {
        if (!ensureCookieInJar()) return@withContext sessionError()
        val term = TermCalculator.autoTerm()
        val xqm = xqmOf(term.term)
        val njdmId = course.njdmId.ifBlank { studentId.take(4) }
        val zyhId = course.zyhId.ifBlank { studentId.drop(2).take(4) }
        val body = try {
            post(
                baseUrl + "xsxk/zzxkyzb_xkBcZyZzxkYzb.html?gnmkdm=N253512",
                FormBody.Builder()
                    .add("jxb_ids", course.doId).add("kch_id", course.courseId)
                    .add("qz", "0").add("xkxnm", term.xnm.toString()).add("xkxqm", xqm)
                    .add("njdm_id", njdmId).add("zyh_id", zyhId)
                    .add("kklxdm", course.kklxdm).build(),
                transport = singleWrite,
            )
        } catch (e: CancellationException) {
            throw e
        } catch (_: SessionExpiredException) {
            invalidateSession()
            return@withContext ApiResult.Err("教务会话已失效，请重新登录")
        } catch (e: Exception) {
            return@withContext ApiResult.Err("选课结果未确认，请先查看已选课程，勿重复提交")
        }
        if (loginPage(body)) {
            invalidateSession()
            return@withContext ApiResult.Err("教务会话已失效，请重新登录")
        }
        courseSelectionResult(body)
    }

    internal fun courseSelectionResult(body: String): ApiResult<String> {
        val json = runCatching { JSONObject(body) }.getOrNull()
        val codes = listOf("flag", "status").filter { json?.has(it) == true }
            .map { json?.optString(it).orEmpty().trim() }
        val message = if (json == null) body.trim().take(128) else
            json.optString("msg").ifBlank { json.optString("message") }.trim()
        val positive = message.trimEnd('。', '！', '!') in setOf("选课成功", "选择成功", "成功")
        val negative = listOf("失败", "不成功", "未成功", "错误", "冲突", "已满", "禁止", "未能").any { it in message }
        return when {
            negative || codes.any { it != "1" } -> ApiResult.Err("选课未获成功确认，请检查已选课程和选课条件")
            codes.isNotEmpty() || positive || body.trim() == "1" -> ApiResult.Ok("选课成功")
            else -> ApiResult.Err("选课结果未确认，请先查看已选课程，勿重复提交")
        }
    }

    /** 学业生涯概览（GPA、学分统计）。 */
    suspend fun fetchAcademiaOverview(): ApiResult<AcademicOverview> = withContext(Dispatchers.IO) {
        if (!ensureCookieInJar()) return@withContext sessionError()
        val body = try {
            getPage(baseUrl + "xsxy/xsxyqk_cxXsxyqkIndex.html?gnmkdm=N105515&layout=default")
        } catch (e: CancellationException) {
            throw e
        } catch (_: SessionExpiredException) {
            invalidateSession()
            return@withContext ApiResult.Err("教务会话已失效，请重新登录")
        } catch (e: Exception) {
            return@withContext ApiResult.Err("读取学业数据失败")
        }
        if (loginPage(body)) {
            invalidateSession()
            return@withContext ApiResult.Err("教务会话已失效，请重新登录")
        }
        val text = runCatching { Jsoup.parse(body).body().text() }.getOrDefault("").replace(Regex("\\s+"), " ").trim()
        val gpa = Regex("""(?:GPA|平均学分绩点)[^0-9]{0,20}(\d+(?:\.\d+)?)""").find(text)
            ?.groupValues?.getOrNull(1)?.toDoubleOrNull()
        val required = Regex("""要求学分[^0-9]{0,10}(\d+(?:\.\d+)?)""").find(text)?.groupValues?.getOrNull(1)?.toDoubleOrNull()
        val earned = Regex("""获得学分[^0-9]{0,10}(\d+(?:\.\d+)?)""").find(text)?.groupValues?.getOrNull(1)?.toDoubleOrNull()
        val passed = Regex("""通过\s*(\d+)\s*门""").find(text)?.groupValues?.getOrNull(1)?.toIntOrNull()
        val failed = Regex("""未通过\s*(\d+)\s*门""").find(text)?.groupValues?.getOrNull(1)?.toIntOrNull()
        ApiResult.Ok(
            AcademicOverview(
                gpa = gpa,
                requiredCredits = required,
                earnedCredits = earned,
                passedCourses = passed,
                failedCourses = failed,
                rawText = text.take(300),
            )
        )
    }

    private fun parseHidden(html: String): MutableMap<String, String> {
        val result = mutableMapOf<String, String>()
        Regex("""<input[^>]*>""", RegexOption.IGNORE_CASE).findAll(html).forEach { m ->
            val tag = m.value
            val name = Regex("""name\s*=\s*["']([^"']+)["']""", RegexOption.IGNORE_CASE)
                .find(tag)?.groupValues?.getOrNull(1) ?: return@forEach
            val value = Regex("""value\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""", RegexOption.IGNORE_CASE)
                .find(tag)?.groupValues?.drop(1)?.firstOrNull { it.isNotEmpty() }.orEmpty()
            result[name] = value
        }
        return result
    }

    /** 已登录教务会话下重新读取成绩，不要求用户再次输入密码。 */
    suspend fun fetchGradesWithSession(): Outcome = fetchGrades(TermCalculator.autoTerm())

    suspend fun fetchGrades(term: TermSpec): Outcome = withContext(Dispatchers.IO) {
        fetchGrades(term, resolveCookieHeader())
    }

    private suspend fun fetchGrades(term: TermSpec, cookie: String): Outcome {
        if (cookie.isBlank()) return Outcome.Failure("请先登录教务系统")
        val xqm = xqmOf(term.term)
        return try {
            val endpoints = discoverGradeEndpoints(cookie)
            var lastHttpFailure: IOException? = null
            for (endpoint in endpoints) {
                try {
                    val snapshot = queryGradeEndpoint(endpoint, term, xqm, cookie)
                    if (snapshot != null) {
                        lastGradeEndpoint = endpoint.queryUrl
                        sessionReady = true
                        return Outcome.Success(snapshot = snapshot)
                    }
                } catch (e: SessionExpiredException) {
                    throw e
                } catch (e: NonFatalEndpointException) {
                    lastHttpFailure = IOException(e.message)
                }
            }
            if (lastHttpFailure != null) {
                Outcome.Failure("成绩接口暂时不可用，可尝试使用教务网页登录读取")
            } else {
                Outcome.Failure("成绩页面结构暂未适配，请使用教务网页登录读取")
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: SessionExpiredException) {
            invalidateSession()
            Outcome.Failure("教务登录状态已失效，请重新登录")
        } catch (_: IOException) {
            Outcome.Failure("网络连接失败，请稍后重试")
        } catch (_: Exception) {
            Outcome.Failure("成绩读取失败，请稍后重试")
        }
    }

    private suspend fun resolveCookieHeader(): String {
        val jarCookie = if (sessionReady) cookieJar.header(targetHost) else ""
        val storeCookie = sessionStore?.cookieHeader().orEmpty()
        return AcademicSessionStore.normalizeCookieHeader(
            listOf(storeCookie, jarCookie).filter { it.isNotBlank() }.joinToString("; ")
        ).orEmpty()
    }

    private suspend fun queryGradeEndpoint(
        endpoint: GradeEndpoint,
        term: TermSpec,
        xqm: String,
        cookie: String,
    ): GradeSnapshot? {
        val form = FormBody.Builder()
            .add("xnm", term.xnm.toString())
            .add("xqm", xqm)
            .add("_search", "false")
            .add("nd", System.currentTimeMillis().toString())
            .add("queryModel.showCount", "100")
            .add("queryModel.currentPage", "1")
            .add("queryModel.sortName", "")
            .add("queryModel.sortOrder", "asc")
            .add("time", "0")
            .build()
        val body = sharedClient.newCall(
            Request.Builder()
                .url(endpoint.queryUrl)
                .header("Cookie", cookie)
                .header("User-Agent", BROWSER_USER_AGENT)
                .header("Referer", endpoint.pageUrl)
                .header("X-Requested-With", "XMLHttpRequest")
                .post(form)
                .build()
        ).awaitResponse().use { response ->
            if (isSessionExpiredCode(response.code) || isLoginRedirect(response.request.url)) {
                throw SessionExpiredException()
            }
            if (!response.isSuccessful) {
                throw NonFatalEndpointException("HTTP ${response.code}")
            }
            response.body?.string().orEmpty()
        }
        if (loginPage(body)) throw SessionExpiredException()
        parseGradePayload(body, term, xqm, endpoint.pageUrl)?.let { return it }
        // 某些学校成绩入口需要先 GET 页面拿 HTML 表格再解析
        val pageBody = runCatching { sharedGetPage(endpoint.pageUrl, cookie) }.getOrElse { err ->
            if (err is CancellationException || err is SessionExpiredException) throw err
            return null
        }
        if (loginPage(pageBody)) throw SessionExpiredException()
        return parseGradePayload(pageBody, term, xqm, endpoint.pageUrl)
    }

    internal fun parseGradePayload(
        body: String,
        term: TermSpec,
        xqm: String = xqmOf(term.term),
        pageUrl: String = baseUrl,
    ): GradeSnapshot? {
        val trimmed = body.trim()
        if (trimmed.startsWith("{")) {
            val json = runCatching { JSONObject(trimmed) }.getOrNull()
            if (json != null) {
                val wrapped = JSONObject()
                    .put("xnm", term.xnm)
                    .put("xqm", xqm)
                    .put("data", json.toString())
                GradeParser.parse(wrapped)?.let { return it }
            }
        }
        if (body.contains('<')) {
            GradeParser.parseHtml(body, term.xnm, term.term)?.let { return it }
        }
        val json = runCatching { JSONObject(body) }.getOrNull()
        if (json != null) {
            val wrapped = JSONObject()
                .put("xnm", term.xnm)
                .put("xqm", xqm)
                .put("data", json.toString())
            GradeParser.parse(wrapped)?.let { return it }
        }
        val document = Jsoup.parse(body, pageUrl)
        val hasEmptyNotice = document.body().text().let {
            it.contains("暂无成绩") || it.contains("没有成绩") || it.contains("未录入") || it.contains("无记录")
        }
        if (hasEmptyNotice) {
            return GradeSnapshot(xnm = term.xnm, term = term.term, fetchedAt = System.currentTimeMillis())
        }
        return null
    }

    private data class GradeEndpoint(val pageUrl: String, val queryUrl: String)

    private suspend fun discoverGradeEndpoints(cookie: String): List<GradeEndpoint> {
        val candidates = LinkedHashMap<String, GradeEndpoint>()
        val menu = try {
            sharedGetPage(baseUrl + "xtgl/index_initMenu.html", cookie)
        } catch (e: CancellationException) {
            throw e
        } catch (e: SessionExpiredException) {
            throw e
        } catch (_: Exception) {
            null
        }
        if (menu != null) {
            if (loginPage(menu)) throw SessionExpiredException()
            extractMenuGradeUrl(menu)?.let { endpoint ->
                candidates[endpoint.queryUrl] = endpoint
            }
        }
        defaultGradeEndpoints().forEach { endpoint ->
            candidates.putIfAbsent(endpoint.queryUrl, endpoint)
        }
        return candidates.values.toList()
    }

    private fun extractMenuGradeUrl(menuHtml: String): GradeEndpoint? {
        val document = Jsoup.parse(menuHtml, baseUrl)
        for (anchor in document.select("a")) {
            val text = anchor.text()
            val onclick = anchor.attr("onclick")
            val rawHref = anchor.attr("href").trim()
            // 1. 解析正方 v5 菜单 clickMenu('N305005','/cjcx/cjcx_cxXsgrcj.html','学生成绩查询',...)
            if (onclick.contains("clickMenu", ignoreCase = true)) {
                val args = Regex("""['"]([^'"]*)['"]""").findAll(onclick).map { it.groupValues[1] }.toList()
                val gnmkdm = args.getOrNull(0).orEmpty()
                val path = args.getOrNull(1).orEmpty()
                val label = args.getOrNull(2).orEmpty().ifBlank { text }
                val isGradeMenu = label.contains("成绩查询") ||
                    ((path.contains("xscjcx", ignoreCase = true) || path.contains("cjcx", ignoreCase = true)) &&
                        (path.contains("grcj", ignoreCase = true) || path.contains("xscj", ignoreCase = true)))
                if (isGradeMenu && path.contains(".html", ignoreCase = true)) {
                    val cleanRel = path.trimStart('/')
                    val full = if (cleanRel.startsWith("http", ignoreCase = true)) {
                        cleanRel
                    } else if (cleanRel.startsWith("jwglxt/", ignoreCase = true) && baseUrl.endsWith("/jwglxt/")) {
                        baseUrl + cleanRel.removePrefix("jwglxt/").removePrefix("JWGLXT/")
                    } else {
                        baseUrl + cleanRel
                    }
                    toGradeEndpoint(full, gnmkdm.ifBlank { "N305005" })?.let { return it }
                }
            }
            // 2. 解析真实 <a href="...cjcx...html"> 链接（排除 href="#" / javascript:）
            if (rawHref.isBlank() || rawHref.startsWith("#") || rawHref.startsWith("javascript:", ignoreCase = true)) {
                continue
            }
            val resolved = anchor.absUrl("href")
            val isGradeLink = text.contains("成绩查询") ||
                ((resolved.contains("xscjcx", ignoreCase = true) || resolved.contains("cjcx", ignoreCase = true)) &&
                    (resolved.contains("grcj", ignoreCase = true) || resolved.contains("xscj", ignoreCase = true)))
            if (isGradeLink) {
                toGradeEndpoint(resolved, "N305005")?.let { return it }
            }
        }
        return null
    }

    private fun toGradeEndpoint(rawUrl: String, fallbackGnmkdm: String): GradeEndpoint? {
        val withoutFragment = rawUrl.substringBefore('#').trim()
        val parsed = withoutFragment.toHttpUrlOrNull() ?: return null
        if (!parsed.host.equals(targetHost, ignoreCase = true)) return null
        val path = parsed.encodedPath
        if (!path.endsWith(".html", ignoreCase = true) ||
            path.endsWith("login_slogin.html", ignoreCase = true) ||
            path.endsWith("index_initMenu.html", ignoreCase = true)
        ) {
            return null
        }
        val pageBuilder = parsed.newBuilder().removeAllQueryParameters("doType")
        if (parsed.queryParameter("gnmkdm").isNullOrBlank()) {
            pageBuilder.addQueryParameter("gnmkdm", fallbackGnmkdm)
        }
        val pageUrl = pageBuilder.build().toString()
        val queryUrl = pageBuilder.addQueryParameter("doType", "query").build().toString()
        return GradeEndpoint(pageUrl, queryUrl)
    }

    private fun defaultGradeEndpoints(): List<GradeEndpoint> = listOfNotNull(
        toGradeEndpoint(baseUrl + "cjcx/cjcx_cxXsgrcj.html?gnmkdm=N305005", "N305005"),
        toGradeEndpoint(baseUrl + "cjcx/cjcx_cxDgXscj.html?gnmkdm=N305005", "N305005"),
    )

    private suspend fun sharedGetPage(url: String, cookie: String): String = sharedClient.newCall(
        Request.Builder()
            .url(url)
            .header("Cookie", cookie)
            .header("User-Agent", BROWSER_USER_AGENT)
            .header("Accept", HTML_ACCEPT)
            .get()
            .build()
    ).awaitResponse().use { response ->
        if (isSessionExpiredCode(response.code) || isLoginRedirect(response.request.url)) {
            throw SessionExpiredException()
        }
        if (!response.isSuccessful) throw NonFatalEndpointException("HTTP ${response.code}")
        response.body?.string().orEmpty()
    }

    private fun isSessionExpiredCode(code: Int): Boolean =
        code == 901 || code == 902 || code == 910 || code == 401

    private fun isLoginRedirect(url: HttpUrl): Boolean {
        val path = url.encodedPath.lowercase()
        return path.contains("login_slogin") || path.contains("/authserver/login")
    }

    private class SessionExpiredException : Exception()
    private class NonFatalEndpointException(message: String) : Exception(message)

    private suspend fun invalidateSession() {
        sessionReady = false
        cookieJar.clear()
        sessionStore?.clear()
    }

    /** 老版本缺少学号时，从已登录的个人信息页补抓。 */
    suspend fun fetchStudentIdWithSession(): String? = withContext(Dispatchers.IO) {
        val cookie = resolveCookieHeader()
        if (cookie.isBlank()) return@withContext null
        val body = try {
            sharedGetPage(baseUrl + "xsxxxggl/xsxxwh_cxCkDgxsxx.html?gnmkdm=N100801", cookie)
        } catch (e: CancellationException) {
            throw e
        } catch (_: SessionExpiredException) {
            invalidateSession()
            return@withContext null
        } catch (_: Exception) {
            return@withContext null
        }
        if (loginPage(body)) {
            invalidateSession()
            return@withContext null
        }
        val jsonId = runCatching { JSONObject(body) }.getOrNull()?.let { json ->
            listOf("xh", "xs_id", "studentId", "student_id").firstOrNull { json.optString(it).isNotBlank() }
                ?.let(json::optString)
        }
        if (!jsonId.isNullOrBlank()) return@withContext jsonId.trim()
        val document = Jsoup.parse(body, baseUrl)
        document.select("label").firstOrNull { it.text().trim().trimEnd('：', ':') == "学号" }
            ?.parent()?.select("p, span, div")
            ?.map { it.text().trim() }
            ?.firstOrNull { it.matches(Regex("\\d{4,32}")) }
    }

    fun clearSession() {
        sessionReady = false
        cookieJar.clear()
    }

    private fun xqmOf(term: Int): String = when (term) {
        1 -> "3"
        2 -> "12"
        3 -> "16"
        else -> "3"
    }

    private fun inputValue(html: String, name: String): String? {
        val tag = Regex("""<input[^>]*name=["']$name["'][^>]*>""", RegexOption.IGNORE_CASE)
            .find(html)?.value ?: return null
        val value = Regex(
            """value\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*))""",
            RegexOption.IGNORE_CASE,
        ).find(tag) ?: return null
        return value.groupValues.drop(1).firstOrNull { it.isNotEmpty() } ?: ""
    }

    private fun encryptPassword(password: String, modulusB64: String, exponentB64: String): String {
        val modulus = java.math.BigInteger(1, Base64.getDecoder().decode(modulusB64))
        val exponent = java.math.BigInteger(1, Base64.getDecoder().decode(exponentB64))
        val key = KeyFactory.getInstance("RSA").generatePublic(RSAPublicKeySpec(modulus, exponent))
        val cipher = Cipher.getInstance("RSA/ECB/PKCS1Padding")
        cipher.init(Cipher.ENCRYPT_MODE, key)
        return Base64.getEncoder().encodeToString(cipher.doFinal(password.toByteArray(Charsets.UTF_8)))
    }

    private class MemoryCookieJar : CookieJar {
        private val store = ConcurrentHashMap<String, MutableList<Cookie>>()
        override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
            val bucket = store.getOrPut(url.host) { mutableListOf() }
            val now = System.currentTimeMillis()
            // 合并而不是覆盖：登录过程中 JSESSIONID 和 route 可能分两次下发；跳过 deleteMe 与已过期项。
            synchronized(bucket) {
                for (cookie in cookies) {
                    bucket.removeAll { it.name == cookie.name && it.path == cookie.path }
                    if (cookie.expiresAt > now &&
                        cookie.value.isNotBlank() &&
                        !cookie.value.equals("deleteMe", ignoreCase = true)
                    ) {
                        bucket += cookie
                    }
                }
            }
        }

        override fun loadForRequest(url: HttpUrl): List<Cookie> {
            val bucket = store[url.host] ?: return emptyList()
            val now = System.currentTimeMillis()
            return synchronized(bucket) {
                bucket.removeAll { it.expiresAt <= now }
                bucket.filter { it.matches(url) }
            }
        }

        fun seedFromHeader(url: HttpUrl, rawHeader: String) {
            val normalized = AcademicSessionStore.normalizeCookieHeader(rawHeader) ?: return
            val bucket = store.getOrPut(url.host) { mutableListOf() }
            synchronized(bucket) {
                normalized.split("; ").forEach { pair ->
                    val eq = pair.indexOf('=')
                    if (eq <= 0) return@forEach
                    val name = pair.substring(0, eq).trim()
                    val value = pair.substring(eq + 1).trim()
                    val path = if (name.equals("JSESSIONID", ignoreCase = true)) url.encodedPath.trimEnd('/').ifEmpty { "/" } else "/"
                    bucket.removeAll { it.name == name }
                    bucket += Cookie.Builder()
                        .name(name)
                        .value(value)
                        .domain(url.host)
                        .path(path)
                        .build()
                }
            }
        }

        fun header(host: String): String {
            val bucket = store[host] ?: return ""
            val now = System.currentTimeMillis()
            return synchronized(bucket) {
                bucket.removeAll { it.expiresAt <= now }
                bucket.joinToString("; ") { "${it.name}=${it.value}" }
            }
        }

        fun copyForHost(host: String): MemoryCookieJar {
            val copy = MemoryCookieJar()
            val bucket = store[host] ?: return copy
            copy.store[host] = synchronized(bucket) { bucket.toMutableList() }
            return copy
        }

        fun clear() = store.clear()
    }

    private companion object {
        const val SESSION_EXPIRED_MESSAGE = "教务会话已失效，请重新登录"
        const val BROWSER_USER_AGENT =
            "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 " +
                "(KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36"
        const val HTML_ACCEPT =
            "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8"
    }
}
