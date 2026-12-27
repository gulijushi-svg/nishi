package com.fengkao.timetable.data.pocket

import okhttp3.FormBody
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.util.UUID

/**
 * PU 口袋 HTTP 客户端。LUT 新网关走 `Authorization: Bearer token:goId` 和 `X-Sign`，
 * 老网关只在补 oauth 和学校代码时使用。校园生活接口不调用。
 */
class PocketApi(
    private val client: OkHttpClient,
    private val lutBase: String = PocketIdentity.LUT_BASE,
    private val legacyBase: String = PocketIdentity.LEGACY_BASE,
    private val clockSeconds: () -> Long = { System.currentTimeMillis() / 1000 },
    private val echo: () -> String = { UUID.randomUUID().toString() },
    private val iv: () -> ByteArray = {
        ByteArray(16).also { bytes -> SHARED_RANDOM.nextBytes(bytes) }
    },
) {
    private val submitClient = client.newBuilder()
        .retryOnConnectionFailure(false)
        .followRedirects(false)
        .followSslRedirects(false)
        .build()

    private val jsonType = "application/json; charset=utf-8".toMediaType()

    fun schoolList(): List<PocketSchool> {
        val schools = parseSchoolList(call(plain(lut("uc/school/list"))))
        val codes = runCatching {
            parseLegacySchoolCodes(call(plain(
                "$legacyBase/index.php?app=api&mod=Sitelist&act=getSchools",
            )))
        }.getOrDefault(emptyMap())
        return mergeSchoolCodes(schools, codes)
    }

    fun login(session: PocketSession, account: String, password: String): SmsChallenge? {
        val sid = session.schoolGoId.toLongOrNull() ?: throw PocketException("郑州师范学院的学校编号无效")
        val body = if (PocketIdentity.isPhone(account)) {
            val resolved = runCatching {
                val found = call(post(session, "uc/active/phone", JSONObject().put("phone", account).put("sid", sid)))
                digUsername(found)
            }.getOrDefault("")
            loginBody(account, password, sid, resolved)
        } else {
            loginBody(account, password, sid)
        }
        val challenge = applyLogin(session, call(post(session, "uc/user/login", body)))
        if (challenge == null) {
            fillLegacyOauth(session, account, password)
        }
        return challenge
    }

    fun loginSms(
        session: PocketSession,
        phone: String,
        code: String,
        username: String,
        sid: String,
        account: String = "",
        password: String = "",
    ) {
        val schoolId = (sid.ifBlank { session.schoolGoId }).toLongOrNull() ?: 0L
        val body = JSONObject()
            .put("device", PocketIdentity.DEVICE)
            .put("type", 8)
            .put("sid", schoolId)
            .put("userName", username)
            .put("phone", phone)
            .put("code", code)
        val challenge = applyLogin(session, call(post(session, "uc/user/login", body)))
        if (challenge != null) throw PocketException("需要再次短信验证")
        if (account.isNotBlank() && password.isNotBlank()) {
            fillLegacyOauth(session, account, password)
        }
    }

    fun sendVerifyCode(session: PocketSession, phone: String) {
        ensureOk(call(post(session, "uc/active/verification/code", JSONObject().put("phone", phone).put("codeType", 0))))
    }

    fun legacyLogin(account: String, password: String): Pair<String, String>? = try {
        val body = FormBody.Builder()
            .add("email", account)
            .add("password", password)
            .add("client", "1")
            .build()
        val request = Request.Builder()
            .url("$legacyBase/index.php?app=api&mod=Sitelist&act=login")
            .header("User-Agent", PocketIdentity.USER_AGENT)
            .header("X-Sign", sign())
            .post(body)
            .build()
        extractOauth(call(request))
    } catch (_: IOException) {
        null
    } catch (_: PocketException) {
        null
    }

    fun activities(
        session: PocketSession,
        page: Int,
        limit: Int,
        title: String,
        startEpoch: Long? = null,
        endEpoch: Long? = null,
        mine: Int? = null,
    ): PocketPage<PocketActivity> = parseActivities(
        call(post(session, "apis/activity/list", activityListBody(page, limit, title, startEpoch, endEpoch, mine))),
    )

    fun canSign(session: PocketSession): List<PocketActivity> = try {
        val request = Request.Builder().url(lut("apis/activity/canSignList")).headers(lutHeaders(session)).get().build()
        parseActivities(call(request)).items
    } catch (expired: PocketAuthException) {
        throw expired
    } catch (error: PocketException) {
        // 网络/服务端暂时故障应上抛给页面显示重试，业务无权限等非暂时性错误返回空列表
        if (error.transient) throw error
        emptyList()
    }

    fun scanSign(session: PocketSession, activityId: Long, mid: String, signOut: Boolean): String {
        val path = if (signOut) "apis/activity/signOut" else "apis/activity/signIn"
        return okMessage(
            call(post(session, path, JSONObject().put("activityId", activityId).put("mid", mid))),
            if (signOut) "签退成功" else "签到成功",
        )
    }

    fun myActivities(session: PocketSession, type: Int, page: Int, limit: Int = 20): PocketPage<PocketActivity> =
        parseActivities(call(post(session, "apis/activity/myList/new", JSONObject()
            .put("type", type)
            .put("page", page)
            .put("limit", limit))))

    fun activity(session: PocketSession, id: Long, nowMillis: Long = System.currentTimeMillis()): PocketActivityDetail =
        parseActivityDetail(call(post(session, "apis/activity/info", JSONObject().put("id", id))), nowMillis)

    fun notices(session: PocketSession, id: Long, page: Int): PocketPage<PocketNotice> = parseNotices(
        call(post(session, "apis/activity/news/list", JSONObject().put("activityId", id).put("page", page).put("limit", 20))),
    )

    fun members(session: PocketSession, id: Long, page: Int): PocketPage<PocketMember> = parseMembers(
        call(post(session, "apis/activity/member", JSONObject().put("activityId", id).put("page", page).put("limit", 20))),
    )

    fun signRecord(session: PocketSession, id: Long): PocketSignRecord = parseSignRecord(
        call(post(session, "apis/activity/sign/result", JSONObject().put("activityId", id))),
    )

    fun joinActivity(session: PocketSession, id: Long): String = okMessage(
        call(post(session, "apis/activity/join", JSONObject().put("activityId", id))),
        "已报名",
    )

    fun cancelActivity(session: PocketSession, id: Long): String = okMessage(
        call(post(session, "apis/activity/cancel", JSONObject().put("activityId", id))),
        "已取消报名",
    )

    fun cancelApply(session: PocketSession, id: Long, reason: String): String = okMessage(
        call(post(session, "apis/activity/cancel/apply", JSONObject().put("activityId", id).put("reason", reason))),
        "已取消申请",
    )

    fun signGps(session: PocketSession, id: Long, address: String, signOut: Boolean): String {
        val path = if (signOut) "apis/activity/signOutGps" else "apis/activity/signInGps"
        return okMessage(
            call(post(session, path, JSONObject().put("activityId", id).put("signInAddress", address))),
            if (signOut) "签退成功" else "签到成功",
        )
    }

    fun evaluate(session: PocketSession, id: Long, star: Int, content: String) {
        ensureOk(call(post(session, "apis/activity/evaluate/add", JSONObject()
            .put("activityId", id)
            .put("star", star)
            .put("content", content))))
    }

    fun collect(session: PocketSession, id: Long, add: Boolean) {
        val path = if (add) "apis/activity/collect/add" else "apis/activity/collect/del"
        ensureOk(call(post(session, path, JSONObject().put("activityId", id))))
    }

    fun collects(session: PocketSession, page: Int): PocketPage<PocketActivity> {
        val request = Request.Builder()
            .url(lut("apis/activity/collect/list?page=$page&limit=20"))
            .headers(lutHeaders(session))
            .get()
            .build()
        return parseActivities(call(request))
    }

    fun tribes(session: PocketSession, page: Int, limit: Int, title: String): PocketPage<PocketTribe> {
        val body = JSONObject().put("page", page).put("limit", limit)
        if (title.isNotBlank()) body.put("title", title)
        return parseTribes(call(post(session, "apis/tribe/list", body)))
    }

    fun tribe(session: PocketSession, id: Long): PocketTribeDetail {
        val info = call(post(session, "apis/tribe/info", JSONObject().put("tribeID", id)))
        val join = try {
            call(post(session, "apis/tribe/joinInfo", JSONObject().put("tribeId", id)))
        } catch (expired: PocketAuthException) {
            throw expired
        } catch (_: Exception) {
            null
        }
        return parseTribeDetail(info, join)
    }

    fun joinTribe(session: PocketSession, id: Long) {
        ensureOk(call(post(session, "apis/tribe/join", JSONObject()
            .put("tribeID", id)
            .put("reason", "通过泥石申请加入")
            .put("hobby", "")
            .put("joinMsg", "")
            .put("allowAdjust", 1))))
    }

    fun cancelTribe(session: PocketSession, id: Long) {
        ensureOk(call(post(session, "apis/tribe/cancel", JSONObject().put("tribeId", id))))
    }

    fun exitTribe(session: PocketSession, id: Long) {
        ensureOk(call(Request.Builder().url(lut("apis/tribe/exit/$id")).headers(lutHeaders(session)).get().build(), allowRetry = false))
    }

    fun messages(session: PocketSession, page: Int, limit: Int = 20): PocketFeed {
        val sys = call(post(session, "apis/msg/notify/list", JSONObject().put("page", page).put("limit", limit)))
        val school = call(post(session, "apis/msg/list", JSONObject().put("page", page).put("limit", limit)))
        return mergeMessages(sys, school)
    }

    fun stats(session: PocketSession): PocketStats {
        val info = parseStats(call(post(session, "apis/user/pc-info", JSONObject())))
        fun safeTodo(name: String): Int = try {
            todoCount(session, name)
        } catch (expired: PocketAuthException) {
            throw expired
        } catch (_: Exception) {
            0
        }
        val signIn = safeTodo("signInTodo")
        val signOut = safeTodo("signOutTodo")
        val evaluate = safeTodo("evaluate")
        return info.copy(signIn = signIn, signOut = signOut, evaluate = evaluate)
    }

    fun todo(session: PocketSession, name: String, page: Int): PocketPage<PocketActivity> =
        parseActivities(call(post(session, "apis/todo/$name", JSONObject().put("page", page).put("limit", 20))))

    fun entries(session: PocketSession): List<PocketEntry> {
        if (session.oauthToken.isBlank()) return withoutCampusLife(pocketShortcuts())
        return try {
            val token = java.net.URLEncoder.encode(session.oauthToken, "UTF-8")
            val secret = java.net.URLEncoder.encode(session.oauthSecret, "UTF-8")
            val url = "$legacyBase/api/article/allEntry?oauth_token=$token&oauth_token_secret=$secret"
            val request = Request.Builder()
                .url(url)
                .header("User-Agent", PocketIdentity.USER_AGENT)
                .post("".toRequestBody(jsonType))
                .build()
            val parsed = parseEntries(call(request))
            if (parsed.isEmpty()) pocketShortcuts() else parsed
        } catch (_: PocketException) {
            pocketShortcuts()
        } catch (_: IOException) {
            pocketShortcuts()
        }
    }

    private fun fillLegacyOauth(session: PocketSession, account: String, password: String) {
        if (session.oauthToken.isBlank() || session.oauthSecret.isBlank()) {
            legacyLogin(account, password)?.let { (token, secret) ->
                session.oauthToken = token
                session.oauthSecret = secret
            }
        }
    }

    private fun todoCount(session: PocketSession, name: String): Int =
        parseTodoCount(call(post(session, "apis/todo/$name", JSONObject().put("page", 1).put("limit", 1))))

    private fun okMessage(body: String, fallback: String): String {
        val json = ensureOk(body)
        return jsonText(json.opt("message")).ifBlank { fallback }
    }

    private fun digUsername(body: String): String {
        val data = runCatching { JSONObject(body).opt("data") }.getOrNull() ?: return ""
        val map = when (data) {
            is JSONObject -> data
            is org.json.JSONArray -> data.optJSONObject(0)
            else -> null
        } ?: return ""
        return listOf("username", "userName", "user_name")
            .firstNotNullOfOrNull { key -> jsonText(map.opt(key)).takeIf { it.isNotBlank() } }
            .orEmpty()
    }

    private fun post(session: PocketSession, path: String, body: JSONObject): Request =
        Request.Builder()
            .url(lut(path))
            .headers(lutHeaders(session))
            .post(body.toString().toRequestBody(jsonType))
            .build()

    private fun lutHeaders(session: PocketSession): okhttp3.Headers {
        val builder = okhttp3.Headers.Builder()
            .add("User-Agent", PocketIdentity.USER_AGENT)
            .add("Content-Type", "application/json")
            .add("X-Sign", sign())
        if (session.lutToken.isNotBlank()) {
            builder.add("Authorization", "Bearer ${session.lutToken}:${session.goId}")
        }
        return builder.build()
    }

    private fun sign(): String = PocketSign.xSign(clockSeconds(), echo(), iv())

    private fun plain(url: String): Request =
        Request.Builder().url(url).header("User-Agent", PocketIdentity.USER_AGENT).build()

    private fun lut(path: String): String = lutBase.trimEnd('/') + "/" + path.trimStart('/')

    private fun call(request: Request, allowRetry: Boolean = request.method != "POST"): String = try {
        val transport = if (allowRetry) client else submitClient
        transport.newCall(request).execute().use { response ->
            val text = response.body?.string().orEmpty()
            if (response.code == 401) throw PocketAuthException()
            if (response.isRedirect) throw PocketException("请求返回了跳转，结果未确认，请先刷新核对", transient = true)
            if (text.isEmpty()) {
                throw PocketException("PU 口袋没有返回数据（${response.code}）", transient = true)
            }
            if (response.code >= 500 && !text.trimStart().startsWith("{")) {
                throw PocketException("PU 口袋服务暂时不可用（${response.code}）", transient = true)
            }
            text
        }
    } catch (error: PocketException) {
        throw error
    } catch (_: IOException) {
        throw PocketException("网络不可用，请稍后再试", transient = true)
    }

    private companion object {
        val SHARED_RANDOM = java.security.SecureRandom()
    }
}
