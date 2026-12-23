package com.fengkao.timetable.data.pocket

import com.fengkao.timetable.data.nishi.NishiDomain
import com.fengkao.timetable.data.nishi.NishiRollout
import com.fengkao.timetable.generated.pocket.PocketActivity as GenPocketActivity
import com.fengkao.timetable.generated.pocket.PocketActivityDetail as GenPocketActivityDetail
import com.fengkao.timetable.generated.pocket.PocketEntry as GenPocketEntry
import com.fengkao.timetable.generated.pocket.PocketError as GenPocketError
import com.fengkao.timetable.generated.pocket.PocketErrorKind as GenPocketErrorKind
import com.fengkao.timetable.generated.pocket.PocketFeed as GenPocketFeed
import com.fengkao.timetable.generated.pocket.PocketFeedResult as GenPocketFeedResult
import com.fengkao.timetable.generated.pocket.PocketMember as GenPocketMember
import com.fengkao.timetable.generated.pocket.PocketMessage as GenPocketMessage
import com.fengkao.timetable.generated.pocket.PocketNotice as GenPocketNotice
import com.fengkao.timetable.generated.pocket.PocketOkCheck as GenPocketOkCheck
import com.fengkao.timetable.generated.pocket.PocketSchool as GenPocketSchool
import com.fengkao.timetable.generated.pocket.PocketSignMark as GenPocketSignMark
import com.fengkao.timetable.generated.pocket.PocketSignRecord as GenPocketSignRecord
import com.fengkao.timetable.generated.pocket.PocketStats as GenPocketStats
import com.fengkao.timetable.generated.pocket.PocketTribe as GenPocketTribe
import com.fengkao.timetable.generated.pocket.PocketTribeDetail as GenPocketTribeDetail
import com.fengkao.timetable.generated.pocket.SchoolCodePair as GenSchoolCodePair
import com.fengkao.timetable.generated.pocket.academicStudentId as genAcademicStudentId
import com.fengkao.timetable.generated.pocket.activityDuration as genActivityDuration
import com.fengkao.timetable.generated.pocket.checkPocketBody as genCheckPocketBody
import com.fengkao.timetable.generated.pocket.countdownText as genCountdownText
import com.fengkao.timetable.generated.pocket.extractOauth as genExtractOauth
import com.fengkao.timetable.generated.pocket.hasMoreItems as genHasMoreItems
import com.fengkao.timetable.generated.pocket.isCampusLife as genIsCampusLife
import com.fengkao.timetable.generated.pocket.isPhone as genIsPhone
import com.fengkao.timetable.generated.pocket.matchZhengzhouNormal as genMatchZhengzhouNormal
import com.fengkao.timetable.generated.pocket.mergeMessages as genMergeMessages
import com.fengkao.timetable.generated.pocket.mergeSchoolCodes as genMergeSchoolCodes
import com.fengkao.timetable.generated.pocket.parseActivities as genParseActivities
import com.fengkao.timetable.generated.pocket.parseActivityDetail as genParseActivityDetail
import com.fengkao.timetable.generated.pocket.parseEntries as genParseEntries
import com.fengkao.timetable.generated.pocket.parseLegacySchoolCodes as genParseLegacySchoolCodes
import com.fengkao.timetable.generated.pocket.parseMembers as genParseMembers
import com.fengkao.timetable.generated.pocket.parseNotices as genParseNotices
import com.fengkao.timetable.generated.pocket.parsePocketTime as genParsePocketTime
import com.fengkao.timetable.generated.pocket.parseSchoolList as genParseSchoolList
import com.fengkao.timetable.generated.pocket.parseSignRecord as genParseSignRecord
import com.fengkao.timetable.generated.pocket.parseStatsOverview as genParseStatsOverview
import com.fengkao.timetable.generated.pocket.parseTodoCount as genParseTodoCount
import com.fengkao.timetable.generated.pocket.parseTribeDetail as genParseTribeDetail
import com.fengkao.timetable.generated.pocket.parseTribes as genParseTribes
import com.fengkao.timetable.generated.pocket.plainPocketText as genPlainPocketText
import com.fengkao.timetable.generated.pocket.pocketAmount as genPocketAmount
import com.fengkao.timetable.generated.pocket.pocketImageUrls as genPocketImageUrls
import com.fengkao.timetable.generated.pocket.pocketMediaUrl as genPocketMediaUrl
import com.fengkao.timetable.generated.pocket.pocketPhone as genPocketPhone
import com.fengkao.timetable.generated.pocket.pocketShortcuts as genPocketShortcuts
import com.fengkao.timetable.generated.pocket.pocketSignTypeName as genPocketSignTypeName
import com.fengkao.timetable.generated.pocket.withoutCampusLife as genWithoutCampusLife
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * PU 口袋（第二课堂）协议里与界面无关的部分。
 * 请求形态对照 Scwizard/vibe-pu-lite 的 `lib_api.dart`（MIT）。
 * 校园生活（微博动态）不在这里提供入口。
 */
object PocketIdentity {
    const val SCHOOL_NAME = "郑州师范学院"
    const val USER_AGENT = "client:Android version:7.1.39 Product:Pixel 6 OsVersion:12"
    const val DEVICE = "app"
    const val LUT_BASE = "https://apis.pocketuni.net/"
    const val LEGACY_BASE = "https://pocketuni.net"

    internal fun isPhoneNative(account: String): Boolean =
        account.length == 11 && account.startsWith("1") && account.all(Char::isDigit)

    fun isPhone(account: String): Boolean = NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = { isPhoneNative(account) },
        generated = { genIsPhone(account) },
    )

    /** 教务课表里的学号优先。学习通课表会把手机号写进学号，那种情况改用教务登录账号。 */
    fun academicStudentId(scheduleStudentId: String?, teachingAccount: String?): String = NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = {
            val fromSchedule = scheduleStudentId?.trim().orEmpty()
            val teaching = teachingAccount?.trim().orEmpty()
            if (fromSchedule.isNotEmpty() && !isPhoneNative(fromSchedule)) fromSchedule else teaching
        },
        generated = { genAcademicStudentId(scheduleStudentId, teachingAccount) },
    )

    internal fun isCampusLifeNative(name: String, code: String = ""): Boolean =
        name.trim() == "校园生活" || code.trim() == "CampusLife"

    fun isCampusLife(name: String, code: String = ""): Boolean = NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = { isCampusLifeNative(name, code) },
        generated = { genIsCampusLife(name, code) },
    )
}

data class PocketSchool(val id: String, val name: String, val code: String = "")

data class PocketEntry(val name: String, val code: String, val url: String = "")

data class PocketWebSession(
    val token: String = "",
    val sid: String = "",
    val uid: String = "",
    val oauthToken: String = "",
    val oauthSecret: String = "",
)

fun matchZhengzhouNormal(schools: List<PocketSchool>): PocketSchool? = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = { schools.firstOrNull { it.name.trim() == PocketIdentity.SCHOOL_NAME } },
    generated = { genMatchZhengzhouNormal(schools.map { it.toGenSchool() })?.toNativeSchool() },
)

fun mergeSchoolCodes(schools: List<PocketSchool>, codesByName: Map<String, String>): List<PocketSchool> =
    NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = { schools.map { school -> school.copy(code = codesByName[school.name].orEmpty()) } },
        generated = {
            genMergeSchoolCodes(
                schools = schools.map { it.toGenSchool() },
                codePairs = codesByName.entries.map { GenSchoolCodePair(it.key, it.value) },
            ).map { it.toNativeSchool() }
        },
    )

private fun withoutCampusLifeNative(entries: List<PocketEntry>): List<PocketEntry> =
    entries.filterNot { PocketIdentity.isCampusLifeNative(it.name, it.code) }

fun withoutCampusLife(entries: List<PocketEntry>): List<PocketEntry> = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = { withoutCampusLifeNative(entries) },
    generated = { genWithoutCampusLife(entries.map { it.toGenEntry() }).map { it.toNativeEntry() } },
)

/** 按键保序合并分页结果，避免偏移翻页出现重复 ID 导致 LazyColumn 崩溃。 */
fun <T, K> mergeUnique(existing: List<T>, incoming: List<T>, key: (T) -> K): List<T> {
    if (existing.isEmpty()) return incoming.distinctBy(key)
    val seen = HashSet<K>(existing.size + incoming.size)
    return buildList(existing.size + incoming.size) {
        for (item in existing) if (seen.add(key(item))) add(item)
        for (item in incoming) if (seen.add(key(item))) add(item)
    }
}

/** 第二课堂里保留的原生入口。校园生活被去掉。学分认定等页面单独用网页打开。 */
fun pocketShortcuts(): List<PocketEntry> = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = {
        listOf(
            PocketEntry("二课部落", "pu_organization"),
            PocketEntry("我的活动", "my_activity"),
            PocketEntry("消息", "messages"),
        )
    },
    generated = { genPocketShortcuts().map { it.toNativeEntry() } },
)

open class PocketException(message: String, val transient: Boolean = false) : Exception(message)

class PocketAuthException(message: String = "登录已过期，请重新输入密码") : PocketException(message)

data class SmsChallenge(val phone: String, val username: String, val sid: String)

class PocketSession {
    var lutToken: String = ""
    var goId: String = ""
    var oauthToken: String = ""
    var oauthSecret: String = ""
    var uid: String = ""
    var userName: String = ""
    var realname: String = ""
    var avatarUrl: String = ""
    var schoolGoId: String = ""
    var schoolCode: String = ""
    var schoolName: String = PocketIdentity.SCHOOL_NAME

    val ready: Boolean
        get() = lutToken.isNotBlank() && uid.isNotBlank() &&
            schoolGoId.isNotBlank() && goId.isNotBlank() && goId != "0"

    fun clear() {
        lutToken = ""
        goId = ""
        oauthToken = ""
        oauthSecret = ""
        uid = ""
        userName = ""
        realname = ""
        avatarUrl = ""
        schoolGoId = ""
        schoolCode = ""
        schoolName = PocketIdentity.SCHOOL_NAME
    }

    fun copyFrom(other: PocketSession) {
        lutToken = other.lutToken
        goId = other.goId
        oauthToken = other.oauthToken
        oauthSecret = other.oauthSecret
        uid = other.uid
        userName = other.userName
        realname = other.realname
        avatarUrl = other.avatarUrl
        schoolGoId = other.schoolGoId
        schoolCode = other.schoolCode
        schoolName = other.schoolName
    }

    fun snapshot(): PocketSession = PocketSession().also { it.copyFrom(this) }
}

data class PocketActivity(
    val id: Long,
    val name: String,
    val address: String,
    val startTime: String,
    val endTime: String,
    val statusName: String,
    val credit: String,
    val puAmount: String,
    val joinUserCount: String,
    val allowUserCount: String,
)

data class PocketPage<T>(val items: List<T>, val count: Int, val page: Int, val total: Int)

data class PocketActivityDetail(
    val id: Long,
    val name: String,
    val address: String,
    val startTime: String,
    val endTime: String,
    val statusName: String,
    val credit: String,
    val content: String,
    val actionLabel: String,
    val actionEvent: String,
    val actionEnabled: Boolean,
    val collected: Boolean,
    val ruleName: String,
    val joinStartTime: String = "",
    val joinEndTime: String = "",
    val duration: String = "",
    val allowUserCount: String = "",
    val joinUserCount: String = "",
    val signInUserCount: String = "",
    val signOutUserCount: String = "",
    val creatorName: String = "",
    val levelName: String = "",
    val categoryName: String = "",
    val needAudit: Boolean = false,
    val signInAddress: String = "",
    val signOutAddress: String = "",
    val endAtMillis: Long = 0,
    val logoUrl: String = "",
    val pictures: List<String> = emptyList(),
    val puAmount: String = "",
    val contact: String = "",
    val signStartTime: String = "",
    val signOutStartTime: String = "",
    val signTypeName: String = "",
    val signOutRule: String = "",
    val newsTitle: String = "",
    val newsContent: String = "",
    val averageStar: String = "",
    val joinScope: String = "",
)

data class PocketNotice(
    val id: String,
    val title: String,
    val content: String,
    val time: String,
    val author: String,
)

data class PocketMember(
    val id: String,
    val name: String,
    val level: String,
    val signName: String,
    val meta: String,
)

data class PocketSignMark(
    val title: String,
    val done: Boolean,
    val time: String,
    val address: String,
    val remark: String,
)

data class PocketSignRecord(
    val marks: List<PocketSignMark>,
    val midways: List<PocketSignMark>,
    val multi: Boolean,
    val multiDone: String,
    val multiTotal: String,
)

data class PocketTribe(
    val id: Long,
    val name: String,
    val typeName: String,
    val college: String,
    val activeNum: String,
)

data class PocketTribeDetail(
    val id: Long,
    val name: String,
    val typeName: String,
    val college: String,
    val intro: String,
    val member: Boolean,
    val pending: Boolean,
)

data class PocketMessage(
    val key: String,
    val kind: String,
    val title: String,
    val content: String,
    val time: String,
    val serverRead: Boolean,
)

data class PocketFeed(val items: List<PocketMessage>, val more: Boolean)

data class PocketStats(
    val credit: String = "",
    val cx: String = "",
    val puAmount: String = "",
    val signIn: Int = 0,
    val signOut: Int = 0,
    val evaluate: Int = 0,
)

object PocketSign {
    private val KEY = byteArrayOf(
        0x79, 0x79, 0x00, 0x13, 0x05, 0x31, 0x02, 0x2b,
        0x0d, 0x11, 0x0b, 0x09, 0x04, 0x1d, 0x3c, 0x0b,
    )

    fun xSign(epochSeconds: Long, echo: String, iv: ByteArray): String {
        val plain = """{"echo":"$echo","client":"android","timestamp":"$epochSeconds"}"""
        val cipher = Cipher.getInstance("AES/CBC/PKCS5Padding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(KEY, "AES"), IvParameterSpec(iv))
        val encrypted = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
        return Base64.getEncoder().encodeToString(iv + encrypted)
    }

    fun open(token: String): String {
        val raw = Base64.getDecoder().decode(token)
        require(raw.size > 16) { "X-Sign 太短" }
        val iv = raw.copyOfRange(0, 16)
        val encrypted = raw.copyOfRange(16, raw.size)
        val cipher = Cipher.getInstance("AES/CBC/PKCS5Padding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(KEY, "AES"), IvParameterSpec(iv))
        return String(cipher.doFinal(encrypted), Charsets.UTF_8)
    }
}

fun jsonText(value: Any?): String = when (value) {
    null, JSONObject.NULL -> ""
    else -> value.toString()
}

fun jsonLong(value: Any?): Long = when (value) {
    is Number -> value.toLong()
    else -> value?.toString()?.toLongOrNull() ?: 0L
}

fun errorText(json: JSONObject): String {
    val code = jsonText(json.opt("code"))
    val message = jsonText(json.opt("message")).ifBlank { jsonText(json.opt("msg")) }
    return when {
        code == "401" || message.contains("Please Login") -> "登录已过期，请重新输入密码"
        message.isNotBlank() -> message
        code.isNotBlank() -> "请求失败（$code）"
        else -> "PU 口袋暂时不可用"
    }
}

private fun isAuthFailure(json: JSONObject, message: String): Boolean {
    val code = jsonText(json.opt("code"))
    return code == "401" || message.contains("登录已过期") || (code == "00001" && message.contains("认证"))
}

private fun ensureOkCheckNative(body: String): GenPocketOkCheck {
    val json = runCatching { JSONObject(body) }.getOrNull()
        ?: return GenPocketOkCheck.Failed(GenPocketError(GenPocketErrorKind.Transient, "PU 口袋返回了无法识别的数据"))
    val code = jsonText(json.opt("code"))
    if (code == "0") return GenPocketOkCheck.Ok
    val message = errorText(json)
    return if (isAuthFailure(json, message)) {
        GenPocketOkCheck.Failed(GenPocketError(GenPocketErrorKind.Auth, message))
    } else {
        GenPocketOkCheck.Failed(GenPocketError(GenPocketErrorKind.Message, message))
    }
}

fun ensureOk(body: String): JSONObject {
    val check = NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = { ensureOkCheckNative(body) },
        generated = { genCheckPocketBody(body) },
    )
    return when (check) {
        GenPocketOkCheck.Ok -> JSONObject(body)
        is GenPocketOkCheck.Failed -> when (check.error.kind) {
            GenPocketErrorKind.Auth -> throw PocketAuthException(check.error.message)
            GenPocketErrorKind.Transient -> throw PocketException(check.error.message, transient = true)
            GenPocketErrorKind.Message -> throw PocketException(check.error.message)
        }
    }
}

fun parseSchoolList(body: String): List<PocketSchool> {
    val json = ensureOk(body)
    return NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = {
            val list = json.optJSONObject("data")?.optJSONArray("list") ?: JSONArray()
            buildList {
                for (index in 0 until list.length()) {
                    val item = list.optJSONObject(index) ?: continue
                    val name = jsonText(item.opt("name")).trim()
                    val id = jsonText(item.opt("id")).trim()
                    if (name.isNotEmpty() && id.isNotEmpty()) add(PocketSchool(id, name))
                }
            }
        },
        generated = { genParseSchoolList(body).map { it.toNativeSchool() } },
    )
}

fun parseLegacySchoolCodes(body: String): Map<String, String> = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = {
        val trimmed = body.trim()
        if (trimmed.isEmpty()) emptyMap()
        else {
            val array = when {
                trimmed.startsWith("[") -> runCatching { JSONArray(trimmed) }.getOrNull()
                trimmed.startsWith("{") -> runCatching { JSONObject(trimmed) }.getOrNull()?.let { json ->
                    json.optJSONArray("content") ?: json.optJSONObject("data")?.optJSONArray("list")
                }
                else -> null
            }
            if (array == null) emptyMap()
            else buildMap {
                for (index in 0 until array.length()) {
                    val item = array.optJSONObject(index) ?: continue
                    val name = jsonText(item.opt("name")).trim()
                    val code = jsonText(item.opt("school")).trim()
                    if (name.isNotEmpty() && code.isNotEmpty()) put(name, code)
                }
            }
        }
    },
    generated = {
        buildMap {
            for (pair in genParseLegacySchoolCodes(body)) {
                put(pair.name, pair.code)
            }
        }
    },
)

/** 登录成功返回 null；需要短信验证时返回挑战，不写入 token。 */
fun applyLogin(session: PocketSession, body: String): SmsChallenge? {
    val json = ensureOk(body)
    val data = json.optJSONObject("data") ?: JSONObject()
    val mobile = data.optJSONObject("mobileLogin")
    if (mobile != null && mobile.length() > 0 &&
        (mobile.optBoolean("needCheck") || jsonText(mobile.opt("needCheck")) == "1")
    ) {
        return SmsChallenge(
            phone = jsonText(mobile.opt("phone")),
            username = jsonText(mobile.opt("username")),
            sid = jsonText(mobile.opt("sid")).ifBlank { session.schoolGoId },
        )
    }
    session.lutToken = jsonText(data.opt("token"))
    val sid = jsonText(data.opt("sid")).trim()
    session.goId = sid.ifBlank { session.schoolGoId }
    val old = data.optJSONObject("oldUserInfo") ?: JSONObject()
    session.oauthToken = jsonText(old.opt("oauth_token"))
    session.oauthSecret = jsonText(old.opt("oauth_token_secret"))
    val base = data.optJSONObject("baseUserInfo") ?: JSONObject()
    session.avatarUrl = jsonText(base.optJSONObject("avatar")?.opt("url"))
    session.realname = jsonText(base.opt("realname"))
    session.uid = jsonText(base.opt("id"))
    session.userName = jsonText(base.opt("username"))
    if (session.uid.isBlank() || session.userName.isBlank()) {
        val info = old.optJSONObject("user_info") ?: JSONObject()
        if (session.uid.isBlank()) session.uid = jsonText(info.opt("uid"))
        if (session.userName.isBlank()) {
            session.userName = jsonText(info.opt("user_name")).ifBlank { jsonText(info.opt("username")) }
        }
    }
    if (session.uid.isBlank()) throw PocketException("登录成功但没有返回用户信息")
    if (session.goId.isBlank() || session.goId == "0") throw PocketException("登录成功但没有学校编号")
    return null
}

fun loginBody(account: String, password: String, sid: Long, resolvedUserName: String = ""): JSONObject =
    if (PocketIdentity.isPhone(account)) {
        JSONObject()
            .put("sid", sid)
            .put("device", PocketIdentity.DEVICE)
            .put("phone", account)
            .put("userName", resolvedUserName)
            .put("password", password)
    } else {
        JSONObject()
            .put("userName", account)
            .put("password", password)
            .put("sid", sid)
            .put("device", PocketIdentity.DEVICE)
    }

fun extractOauth(body: String): Pair<String, String>? = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = {
        val token = Regex("\"oauth_token\"\\s*:\\s*\"([^\"]+)\"").find(body)?.groupValues?.getOrNull(1).orEmpty()
        val secret = Regex("\"oauth_token_secret\"\\s*:\\s*\"([^\"]+)\"").find(body)?.groupValues?.getOrNull(1).orEmpty()
        token.takeIf { it.isNotEmpty() }?.let { it to secret }
    },
    generated = { genExtractOauth(body)?.let { it.token to it.secret } },
)

private fun pageMeta(data: JSONObject): Triple<Int, Int, Int> {
    val info = data.optJSONObject("pageInfo") ?: JSONObject()
    return Triple(jsonLong(info.opt("count")).toInt(), jsonLong(info.opt("page")).toInt(), jsonLong(info.opt("total")).toInt())
}

private fun parseActivity(item: JSONObject): PocketActivity? {
    val id = jsonLong(item.opt("id")).takeIf { it != 0L } ?: jsonLong(item.opt("activityId"))
    if (id == 0L) return null
    return PocketActivity(
        id = id,
        name = jsonText(item.opt("name")).ifBlank { "活动" },
        address = jsonText(item.opt("address")),
        startTime = jsonText(item.opt("startTime")),
        endTime = jsonText(item.opt("endTime")),
        statusName = jsonText(item.opt("statusName")),
        credit = jsonText(item.opt("credit")),
        puAmount = jsonText(item.opt("puAmount")),
        joinUserCount = jsonText(item.opt("joinUserCount")),
        allowUserCount = jsonText(item.opt("allowUserCount")),
    )
}

fun parseActivities(body: String): PocketPage<PocketActivity> {
    val json = ensureOk(body)
    return NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = {
            val data = json.optJSONObject("data") ?: JSONObject()
            val list = data.optJSONArray("list") ?: JSONArray()
            val items = buildList {
                for (index in 0 until list.length()) {
                    val item = list.optJSONObject(index) ?: continue
                    parseActivity(item)?.let { add(it) }
                }
            }
            val (count, page, total) = pageMeta(data)
            PocketPage(items, count, page, total)
        },
        generated = {
            val g = genParseActivities(body, page = 0)
            PocketPage(g.items.map { it.toNativeActivity() }, g.count, g.page, g.total)
        },
    )
}

fun hasMoreItems(loaded: Int, page: PocketPage<*>, lastBatch: Int, limit: Int): Boolean = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = { if (page.count > 0) loaded < page.count else lastBatch >= limit && lastBatch > 0 },
    generated = { genHasMoreItems(loaded, page.count, lastBatch, limit) },
)

private fun buttonInfo(data: JSONObject): JSONArray {
    val raw = data.opt("buttonInfo") ?: return JSONArray()
    if (raw is JSONArray) return raw
    if (raw !is JSONObject) return JSONArray()
    val keys = raw.keys().asSequence().toList().sortedBy { it.toIntOrNull() ?: Int.MAX_VALUE }
    val array = JSONArray()
    for (key in keys) raw.optJSONObject(key)?.let { array.put(it) }
    return array
}

fun parseActivityDetail(body: String, nowMillis: Long = System.currentTimeMillis()): PocketActivityDetail {
    val json = ensureOk(body)
    return NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = { parseActivityDetailNative(json, nowMillis) },
        generated = { genParseActivityDetail(body, nowMillis)?.toNativeDetail() ?: parseActivityDetailNative(json, nowMillis) },
    )
}

private fun parseActivityDetailNative(json: JSONObject, nowMillis: Long): PocketActivityDetail {
    val data = json.optJSONObject("data") ?: JSONObject()
    val base = data.optJSONObject("baseInfo") ?: data
    val userStatus = data.optJSONObject("userStatus") ?: JSONObject()
    val joinInfo = data.optJSONObject("joinInfo") ?: JSONObject()
    val joinState = data.optJSONObject("joinStatus") ?: JSONObject()
    val buttons = buttonInfo(data)
    var collectEvent = ""
    var actionName = ""
    var actionEvent: String? = null
    for (index in 0 until buttons.length()) {
        val button = buttons.optJSONObject(index) ?: continue
        val event = jsonText(button.opt("event"))
        if (event == "collect" || event == "cancelCollect") {
            collectEvent = event
        } else if (actionEvent == null) {
            actionEvent = event
            actionName = jsonText(button.opt("name"))
        }
    }
    val hasJoin = jsonText(userStatus.opt("hasJoin")) == "1"
    val hasSignIn = jsonText(userStatus.opt("hasSignIn")) == "1"
    val hasSignOut = jsonText(userStatus.opt("hasSignOut")) == "1"
    val statusCode = jsonLong(joinState.opt("joinStatus")).toInt()
    val action = when {
        actionEvent != null -> {
            val enabled = actionEvent.isNotEmpty()
            Triple(actionName.ifBlank { if (enabled) "确定" else "暂不可操作" }, actionEvent, enabled)
        }
        hasJoin -> Triple(
            when (statusCode) {
                1 -> "已报名 · 审核中"
                3 -> "已报名 · 签到流程中"
                else -> when {
                    hasSignOut -> "已报名 · 已签退"
                    hasSignIn -> "已报名 · 已签到"
                    else -> "已报名"
                }
            },
            "",
            false,
        )
        jsonText(joinInfo.opt("event")) == "join" -> joinWindowAction(base, nowMillis)
        else -> Triple(fallbackActionName(buttons), "", false)
    }
    val id = jsonLong(base.opt("id")).takeIf { it != 0L } ?: jsonLong(data.opt("id"))
    val startTime = jsonText(base.opt("startTime"))
    val endTime = jsonText(base.opt("endTime"))
    val facts = activityFacts(base, data)
    return PocketActivityDetail(
        id = id,
        name = jsonText(base.opt("name")).ifBlank { "活动" },
        address = jsonText(base.opt("address")),
        startTime = startTime,
        endTime = endTime,
        statusName = jsonText(base.opt("statusName")),
        credit = jsonText(base.opt("credit")),
        content = facts.content,
        actionLabel = action.first,
        actionEvent = action.second,
        actionEnabled = action.third,
        collected = collectEvent == "cancelCollect",
        ruleName = jsonText(joinState.opt("ruleName")),
        joinStartTime = jsonText(base.opt("joinStartTime")),
        joinEndTime = jsonText(base.opt("joinEndTime")),
        duration = activityDuration(startTime, endTime),
        allowUserCount = jsonText(base.opt("allowUserCount")).ifBlank { "0" },
        joinUserCount = jsonText(base.opt("joinUserCount")).ifBlank { "0" },
        signInUserCount = jsonText(base.opt("signInUserCount")).ifBlank { "0" },
        signOutUserCount = jsonText(base.opt("signOutUserCount")).ifBlank { "0" },
        creatorName = facts.creatorName,
        levelName = jsonText(base.opt("levelName")),
        categoryName = jsonText(base.opt("categoryName")),
        needAudit = jsonText(base.opt("joinType")) == "2",
        signInAddress = facts.signInAddress,
        signOutAddress = jsonText(base.opt("signOutAddress")),
        endAtMillis = parsePocketTime(endTime) ?: 0L,
        logoUrl = facts.logoUrl,
        pictures = facts.pictures,
        puAmount = facts.puAmount,
        contact = facts.contact,
        signStartTime = facts.signStartTime,
        signOutStartTime = facts.signOutStartTime,
        signTypeName = facts.signTypeName,
        signOutRule = facts.signOutRule,
        newsTitle = facts.newsTitle,
        newsContent = facts.newsContent,
        averageStar = facts.averageStar,
        joinScope = facts.joinScope,
    )
}

private data class ActivityFacts(
    val content: String,
    val logoUrl: String,
    val pictures: List<String>,
    val creatorName: String,
    val signInAddress: String,
    val puAmount: String,
    val contact: String,
    val signStartTime: String,
    val signOutStartTime: String,
    val signTypeName: String,
    val signOutRule: String,
    val newsTitle: String,
    val newsContent: String,
    val averageStar: String,
    val joinScope: String,
)

private fun activityFacts(base: JSONObject, data: JSONObject): ActivityFacts {
    val rawDescription = jsonText(base.opt("description"))
    val rawContent = jsonText(base.opt("content"))
    val plainDescription = plainPocketText(rawDescription)
    val plainContent = plainPocketText(rawContent)
    val logoUrl = pocketMediaUrl(jsonText(base.opt("logo")).ifBlank { jsonText(base.opt("cover")) })
    val place = jsonText(base.opt("signInAddress")).ifBlank { jsonText(base.opt("signPlace")) }
    val radius = jsonLong(base.opt("signRadius"))
    val news = data.optJSONObject("newsInfo")
    val phone = pocketPhone(jsonText(base.opt("contactPhone")))
    val needSignOut = jsonText(base.opt("needSignOut"))
    return ActivityFacts(
        content = if (plainDescription.length >= plainContent.length) plainDescription else plainContent,
        logoUrl = logoUrl,
        pictures = (pocketImageUrls(rawDescription) + pocketImageUrls(rawContent)).filter { it != logoUrl }.distinct(),
        creatorName = jsonText(base.opt("creatorName")).ifBlank {
            jsonText(base.opt("sponsor")).ifBlank { jsonText(base.optJSONObject("szDetail")?.opt("sponsor")) }
        },
        signInAddress = when {
            place.isBlank() -> ""
            radius > 0 -> "$place（${radius}米内）"
            else -> place
        },
        puAmount = pocketAmount(base.opt("puAmount")),
        contact = listOf(jsonText(base.opt("contact")), phone).filter { it.isNotBlank() }.joinToString(" · "),
        signStartTime = jsonText(base.opt("signStartTime")),
        signOutStartTime = jsonText(base.opt("signOutStartTime")),
        signTypeName = pocketSignTypeName(base.opt("signType")),
        signOutRule = when (needSignOut) {
            "1", "true" -> "需要签退"
            "0", "false" -> "无需签退"
            else -> ""
        },
        newsTitle = jsonText(news?.opt("title")),
        newsContent = plainPocketText(jsonText(news?.opt("content"))),
        averageStar = pocketAmount(data.optJSONObject("evaluateInfo")?.opt("averageStar")),
        joinScope = listOf(
            pocketNamedList(base.opt("allowCollege")),
            pocketNamedList(base.opt("allowYear"), allowPureYear = true),
            pocketNamedList(base.opt("allowTribe")),
        ).filter { it.isNotBlank() }.joinToString(" · "),
    )
}

fun activityDuration(start: String, end: String): String = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = { activityDurationNative(start, end) },
    generated = { genActivityDuration(start, end) },
)

private fun activityDurationNative(start: String, end: String): String {
    val from = parsePocketTimeNative(start) ?: return ""
    val to = parsePocketTimeNative(end) ?: return ""
    val minutes = (to - from) / 60_000
    if (minutes <= 0) return ""
    val hours = minutes / 60
    val rest = minutes % 60
    return buildString {
        if (hours > 0) append("${hours}小时")
        if (rest > 0) append("${rest}分")
    }
}

fun countdownText(endAtMillis: Long, nowMillis: Long = System.currentTimeMillis()): String = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = {
        if (endAtMillis <= 0L) ""
        else {
            val diff = endAtMillis - nowMillis
            if (diff <= 0L) "活动已结束"
            else {
                val totalSeconds = diff / 1000
                val days = totalSeconds / 86_400
                val hours = (totalSeconds % 86_400) / 3_600
                val minutes = (totalSeconds % 3_600) / 60
                val seconds = totalSeconds % 60
                fun two(value: Long) = value.toString().padStart(2, '0')
                "${days}天 ${two(hours)}:${two(minutes)}:${two(seconds)}"
            }
        }
    },
    generated = { genCountdownText(endAtMillis, nowMillis) },
)

fun parseNotices(body: String): PocketPage<PocketNotice> {
    val json = ensureOk(body)
    return NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = {
            val data = json.optJSONObject("data") ?: JSONObject()
            val list = data.optJSONArray("list") ?: JSONArray()
            val items = buildList {
                for (index in 0 until list.length()) {
                    val item = list.optJSONObject(index) ?: continue
                    val title = jsonText(item.opt("title")).ifBlank { "公告" }
                    val time = jsonText(item.opt("createdAt"))
                    val id = jsonText(item.opt("id")).ifBlank { "$title-$time-$index" }
                    val creater = item.opt("creater")
                    val fromCreater = when {
                        creater == null || creater == JSONObject.NULL -> ""
                        creater is JSONObject -> jsonText(creater.opt("realname")).ifBlank { jsonText(creater.opt("name")) }
                        else -> jsonText(creater)
                    }
                    val author = fromCreater.ifBlank { jsonText(item.opt("realname")) }
                    add(PocketNotice(id, title, plainPocketTextNative(jsonText(item.opt("content"))), time, author))
                }
            }
            val (count, page, total) = pageMeta(data)
            PocketPage(items, count, page, total)
        },
        generated = {
            val g = genParseNotices(body, page = 0)
            PocketPage(g.items.map { it.toNativeNotice() }, g.count, g.page, g.total)
        },
    )
}

fun parseMembers(body: String): PocketPage<PocketMember> {
    val json = ensureOk(body)
    return NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = {
            val data = json.optJSONObject("data") ?: JSONObject()
            val list = data.optJSONArray("list") ?: JSONArray()
            val items = buildList {
                for (index in 0 until list.length()) {
                    val item = list.optJSONObject(index) ?: continue
                    val name = jsonText(item.opt("realname")).ifBlank { "同学" }
                    val id = jsonText(item.opt("uid")).ifBlank { jsonText(item.opt("id")).ifBlank { "$name-$index" } }
                    val meta = listOf(jsonText(item.opt("class")), jsonText(item.opt("major")).ifBlank { jsonText(item.opt("college")) })
                        .filter { it.isNotBlank() }
                        .joinToString(" · ")
                    add(PocketMember(id, name, jsonText(item.opt("level")), jsonText(item.opt("signName")), meta))
                }
            }
            val (count, page, total) = pageMeta(data)
            PocketPage(items, count, page, total)
        },
        generated = {
            val g = genParseMembers(body, page = 0)
            PocketPage(g.items.map { it.toNativeMember() }, g.count, g.page, g.total)
        },
    )
}

fun parseSignRecord(body: String): PocketSignRecord {
    val json = ensureOk(body)
    return NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = { parseSignRecordNative(json) },
        generated = { genParseSignRecord(body)?.toNativeSignRecord() ?: parseSignRecordNative(json) },
    )
}

private fun parseSignRecordNative(json: JSONObject): PocketSignRecord {
    val data = json.optJSONObject("data") ?: JSONObject()
    fun mark(title: String, flag: String, time: String, address: String, remark: String) = PocketSignMark(
        title = title,
        done = jsonOn(data.opt(flag)),
        time = jsonText(data.opt(time)),
        address = jsonText(data.opt(address)),
        remark = jsonText(data.opt(remark)),
    )
    val midways = buildList {
        val list = data.optJSONArray("midSignList") ?: JSONArray()
        for (index in 0 until list.length()) {
            val item = list.optJSONObject(index) ?: continue
            add(PocketSignMark(
                title = jsonText(item.opt("name")).ifBlank { jsonText(item.opt("title")).ifBlank { jsonText(item.opt("remark")).ifBlank { "中途签到" } } },
                done = true,
                time = jsonText(item.opt("createdAt")).ifBlank { jsonText(item.opt("time")) },
                address = jsonText(item.opt("address")),
                remark = "",
            ))
        }
    }
    return PocketSignRecord(
        marks = listOf(
            mark("签到", "isSignIn", "signInTime", "signInAddress", "signInRemark"),
            mark("签退", "isSignOut", "signOutTime", "signOutAddress", "signOutRemark"),
        ),
        midways = if (jsonOn(data.opt("isMidSign"))) midways else emptyList(),
        multi = jsonOn(data.opt("multiSign")),
        multiDone = jsonText(data.opt("multiSignOkCount")).ifBlank { "0" },
        multiTotal = jsonText(data.opt("multiSignCount")).ifBlank { "0" },
    )
}

private fun jsonOn(value: Any?): Boolean {
    val text = jsonText(value).trim().lowercase()
    return text == "1" || text == "true"
}

private fun fallbackActionName(buttons: JSONArray): String {
    val second = buttons.optJSONObject(1)
    return jsonText(second?.opt("name")).ifBlank { "报名未开始" }
}

private fun joinWindowAction(base: JSONObject, nowMillis: Long): Triple<String, String, Boolean> {
    val start = parsePocketTime(jsonText(base.opt("joinStartTime")))
    val end = parsePocketTime(jsonText(base.opt("joinEndTime")))
    val allow = jsonLong(base.opt("allowUserCount"))
    val joined = jsonLong(base.opt("joinUserCount"))
    return when {
        start != null && nowMillis < start -> Triple("报名未开始", "", false)
        end != null && nowMillis > end -> Triple("报名已结束", "", false)
        allow > 0 && joined >= allow -> Triple("名额已满", "", false)
        else -> Triple("我要报名", "join", true)
    }
}

private val POCKET_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")
private val SHANGHAI = ZoneId.of("Asia/Shanghai")

private fun parsePocketTimeNative(raw: String): Long? {
    val text = raw.trim()
    if (text.isEmpty()) return null
    val local = runCatching { LocalDateTime.parse(text, POCKET_TIME) }.getOrNull()
        ?: runCatching { LocalDateTime.parse(text.replace(" ", "T")) }.getOrNull()
        ?: return null
    return local.atZone(SHANGHAI).toInstant().toEpochMilli()
}

fun parsePocketTime(raw: String): Long? = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = { parsePocketTimeNative(raw) },
    generated = { genParsePocketTime(raw) },
)

private fun plainPocketTextNative(raw: String): String = raw
    .replace(Regex("(?i)<br\\s*/?>"), "\n")
    .replace(Regex("(?i)</p>"), "\n")
    .replace(Regex("<[^>]+>"), "")
    .replace("&nbsp;", " ")
    .replace("&amp;", "&")
    .replace("&lt;", "<")
    .replace("&gt;", ">")
    .trim()

fun plainPocketText(raw: String): String = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = { plainPocketTextNative(raw) },
    generated = { genPlainPocketText(raw) },
)

private val POCKET_IMAGE = Regex("""<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']""", RegexOption.IGNORE_CASE)

private fun pocketMediaUrlNative(raw: String): String {
    val trimmed = raw.trim()
    if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) return ""
    return trimmed.replace("://img.pocketuni.net//", "://img.pocketuni.net/")
}

fun pocketMediaUrl(raw: String): String = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = { pocketMediaUrlNative(raw) },
    generated = { genPocketMediaUrl(raw) },
)

fun pocketImageUrls(raw: String): List<String> = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = {
        POCKET_IMAGE.findAll(raw).map { pocketMediaUrlNative(it.groupValues[1]) }.filter { it.isNotBlank() }.distinct().toList()
    },
    generated = { genPocketImageUrls(raw) },
)

fun pocketAmount(value: Any?): String = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = {
        val text = jsonText(value).trim()
        if (text.isBlank() || text == "0" || text == "0.0" || text == "0.00") "" else text
    },
    generated = { genPocketAmount(jsonText(value)) },
)

fun pocketPhone(raw: String): String = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = {
        val text = raw.trim()
        if (text.any { it.isDigit() }) text else ""
    },
    generated = { genPocketPhone(raw) },
)

fun pocketSignTypeName(value: Any?): String = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = {
        when (jsonLong(value).toInt()) {
            1 -> "扫码签到"
            2 -> "定位签到"
            else -> ""
        }
    },
    generated = { genPocketSignTypeName(jsonLong(value).toInt()) },
)

fun pocketNamedList(value: Any?, allowPureYear: Boolean = false): String {
    val array = value as? JSONArray ?: return ""
    val names = buildList {
        for (index in 0 until array.length()) {
            val item = array.opt(index)
            val rawName = when (item) {
                is JSONObject -> jsonText(item.opt("name")).ifBlank { jsonText(item.opt("title")) }
                is String -> item
                is Number -> if (allowPureYear) item.toString() else ""
                else -> ""
            }.trim()
            if (rawName.isBlank() || rawName == "全部") continue
            if (rawName.all(Char::isDigit)) {
                val year = rawName.toIntOrNull()
                if (allowPureYear && year != null && year in 2000..2099) {
                    add("${year}级")
                }
            } else {
                add(rawName)
            }
        }
    }
    return names.distinct().joinToString("、")
}

fun parseTribes(body: String): PocketPage<PocketTribe> {
    val json = ensureOk(body)
    return NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = {
            val data = json.optJSONObject("data") ?: JSONObject()
            val list = data.optJSONArray("list") ?: JSONArray()
            val items = buildList {
                for (index in 0 until list.length()) {
                    val item = list.optJSONObject(index) ?: continue
                    val id = jsonLong(item.opt("id"))
                    if (id == 0L) continue
                    add(PocketTribe(
                        id = id,
                        name = jsonText(item.opt("name")).ifBlank { "部落" },
                        typeName = jsonText(item.opt("typeName")),
                        college = jsonText(item.opt("college")),
                        activeNum = jsonText(item.opt("activeNum")),
                    ))
                }
            }
            val (count, page, total) = pageMeta(data)
            PocketPage(items, count, page, total)
        },
        generated = {
            val g = genParseTribes(body, page = 0)
            PocketPage(g.items.map { it.toNativeTribe() }, g.count, g.page, g.total)
        },
    )
}

fun parseTribeDetail(infoBody: String, joinBody: String?): PocketTribeDetail {
    val infoJson = ensureOk(infoBody)
    return NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = { parseTribeDetailNative(infoJson, joinBody) },
        generated = { genParseTribeDetail(infoBody, joinBody)?.toNativeTribeDetail() ?: parseTribeDetailNative(infoJson, joinBody) },
    )
}

private fun parseTribeDetailNative(infoJson: JSONObject, joinBody: String?): PocketTribeDetail {
    val info = infoJson.optJSONObject("data") ?: JSONObject()
    val join = joinBody?.let { runCatching { JSONObject(it) }.getOrNull() }
    val pending = join != null && jsonText(join.opt("code")) == "0" && join.optJSONObject("data") != null
    val member = jsonText(info.opt("joinStatus")) == "3"
    return PocketTribeDetail(
        id = jsonLong(info.opt("id")),
        name = jsonText(info.opt("name")).ifBlank { "部落" },
        typeName = jsonText(info.opt("typeName")),
        college = jsonText(info.opt("college")),
        intro = listOf("intro", "description", "content", "remark")
            .firstNotNullOfOrNull { key -> jsonText(info.opt(key)).takeIf { it.isNotBlank() } }
            .orEmpty()
            .let(::plainPocketTextNative),
        member = member,
        pending = pending && !member,
    )
}

fun parseStats(body: String): PocketStats {
    val json = ensureOk(body)
    return NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = {
            val data = json.optJSONObject("data") ?: JSONObject()
            PocketStats(
                credit = jsonText(data.opt("credit")),
                cx = jsonText(data.opt("cx")),
                puAmount = jsonText(data.opt("puAmount")),
            )
        },
        generated = { genParseStatsOverview(body).toNativeStats() },
    )
}

fun parseTodoCount(body: String): Int {
    val json = ensureOk(body)
    return NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = {
            val data = json.optJSONObject("data")
            if (data == null) 0
            else {
                val info = data.optJSONObject("pageInfo")
                if (info != null && info.has("count")) jsonLong(info.opt("count")).toInt()
                else data.optJSONArray("list")?.length() ?: 0
            }
        },
        generated = { genParseTodoCount(body) },
    )
}

fun mergeMessages(sysBody: String, schoolBody: String): PocketFeed {
    val result = NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = { mergeMessagesNativeResult(sysBody, schoolBody) },
        generated = { genMergeMessages(sysBody, schoolBody) },
    )
    return when (result) {
        is GenPocketFeedResult.Ok -> PocketFeed(result.feed.items.map { it.toNativeMessage() }, result.feed.more)
        is GenPocketFeedResult.Failed -> when (result.error.kind) {
            GenPocketErrorKind.Auth -> throw PocketAuthException(result.error.message)
            GenPocketErrorKind.Transient -> throw PocketException(result.error.message, transient = true)
            GenPocketErrorKind.Message -> throw PocketException(result.error.message)
        }
    }
}

private fun mergeMessagesNativeResult(sysBody: String, schoolBody: String): GenPocketFeedResult {
    val sysRaw = runCatching { JSONObject(sysBody) }.getOrNull()
    val schoolRaw = runCatching { JSONObject(schoolBody) }.getOrNull()
    val sys = sysRaw?.takeIf { jsonText(it.opt("code")) == "0" }
    val school = schoolRaw?.takeIf { jsonText(it.opt("code")) == "0" }
    if (sys == null && school == null) {
        for (raw in listOfNotNull(sysRaw, schoolRaw)) {
            val message = errorText(raw)
            if (isAuthFailure(raw, message)) {
                return GenPocketFeedResult.Failed(GenPocketError(GenPocketErrorKind.Auth, message))
            }
        }
        val raw = sysRaw ?: schoolRaw
            ?: return GenPocketFeedResult.Failed(GenPocketError(GenPocketErrorKind.Transient, "消息暂时不可用"))
        return GenPocketFeedResult.Failed(GenPocketError(GenPocketErrorKind.Message, errorText(raw)))
    }
    val items = mutableListOf<GenPocketMessage>()
    var more = false
    if (sys != null) {
        val data = sys.optJSONObject("data") ?: JSONObject()
        val list = data.optJSONArray("list") ?: JSONArray()
        for (index in 0 until list.length()) {
            val item = list.optJSONObject(index) ?: continue
            val code = jsonText(item.opt("code"))
            val time = jsonText(item.opt("createdAt"))
            val title = jsonText(item.opt("title"))
            items += GenPocketMessage(
                key = "sys:$code:$time:$title",
                kind = "sys",
                title = title.ifBlank { "系统通知" },
                content = plainPocketTextNative(jsonText(item.opt("content"))),
                time = time,
                serverRead = jsonText(item.opt("isRead")) != "1",
            )
        }
        more = more || pageHasMore(data)
    }
    if (school != null) {
        val data = school.optJSONObject("data") ?: JSONObject()
        val list = data.optJSONArray("msgList") ?: data.optJSONArray("list") ?: JSONArray()
        for (index in 0 until list.length()) {
            val item = list.optJSONObject(index) ?: continue
            val id = jsonText(item.opt("id"))
            val time = jsonText(item.opt("updatedAt")).ifBlank { jsonText(item.opt("createdAt")) }
            val title = jsonText(item.opt("title"))
            items += GenPocketMessage(
                key = "sch:" + id.ifBlank { "$title:$time:$index" },
                kind = "school",
                title = title.ifBlank { "校内通知" },
                content = plainPocketTextNative(jsonText(item.opt("content")).ifBlank { jsonText(item.opt("shortX")) }),
                time = time,
                serverRead = if (item.has("isRead")) jsonText(item.opt("isRead")) != "1" else true,
            )
        }
        more = more || pageHasMore(data)
    }
    items.sortByDescending { it.time }
    return GenPocketFeedResult.Ok(GenPocketFeed(items.distinctBy { it.key }, more))
}

private fun pageHasMore(data: JSONObject): Boolean {
    val info = data.optJSONObject("pageInfo") ?: return false
    val page = jsonLong(info.opt("page")).toInt().coerceAtLeast(1)
    val total = jsonLong(info.opt("total")).toInt()
    return total > page
}

fun parseEntries(body: String): List<PocketEntry> = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = {
        val json = runCatching { JSONObject(body) }.getOrNull()
        val content = json?.optJSONArray("content")
        if (content == null) emptyList()
        else buildList {
            for (index in 0 until content.length()) {
                val item = content.optJSONObject(index) ?: continue
                val name = jsonText(item.opt("name"))
                if (name.isBlank()) continue
                add(PocketEntry(name, jsonText(item.opt("code")), jsonText(item.opt("url"))))
            }
        }.let(::withoutCampusLifeNative)
    },
    generated = { genParseEntries(body).map { it.toNativeEntry() } },
)

private fun PocketSchool.toGenSchool(): GenPocketSchool = GenPocketSchool(id, name, code)
private fun GenPocketSchool.toNativeSchool(): PocketSchool = PocketSchool(id, name, code)
private fun PocketEntry.toGenEntry(): GenPocketEntry = GenPocketEntry(name, code, url)
private fun GenPocketEntry.toNativeEntry(): PocketEntry = PocketEntry(name, code, url)
private fun GenPocketActivity.toNativeActivity(): PocketActivity = PocketActivity(
    id, name, address, startTime, endTime, statusName, credit, puAmount, joinUserCount, allowUserCount,
)
private fun GenPocketActivityDetail.toNativeDetail(): PocketActivityDetail = PocketActivityDetail(
    id = id, name = name, address = address, startTime = startTime, endTime = endTime,
    statusName = statusName, credit = credit, content = content,
    actionLabel = actionLabel, actionEvent = actionEvent, actionEnabled = actionEnabled,
    collected = collected, ruleName = ruleName, joinStartTime = joinStartTime,
    joinEndTime = joinEndTime, duration = duration, allowUserCount = allowUserCount,
    joinUserCount = joinUserCount, signInUserCount = signInUserCount,
    signOutUserCount = signOutUserCount, creatorName = creatorName, levelName = levelName,
    categoryName = categoryName, needAudit = needAudit, signInAddress = signInAddress,
    signOutAddress = signOutAddress, endAtMillis = endAtMillis, logoUrl = logoUrl,
    pictures = pictures, puAmount = puAmount, contact = contact,
    signStartTime = signStartTime, signOutStartTime = signOutStartTime,
    signTypeName = signTypeName, signOutRule = signOutRule, newsTitle = newsTitle,
    newsContent = newsContent, averageStar = averageStar, joinScope = joinScope,
)
private fun GenPocketNotice.toNativeNotice(): PocketNotice = PocketNotice(id, title, content, time, author)
private fun GenPocketMember.toNativeMember(): PocketMember = PocketMember(id, name, level, signName, meta)
private fun GenPocketSignMark.toNativeSignMark(): PocketSignMark = PocketSignMark(title, done, time, address, remark)
private fun GenPocketSignRecord.toNativeSignRecord(): PocketSignRecord = PocketSignRecord(
    marks = marks.map { it.toNativeSignMark() },
    midways = midways.map { it.toNativeSignMark() },
    multi = multi,
    multiDone = multiDone,
    multiTotal = multiTotal,
)
private fun GenPocketTribe.toNativeTribe(): PocketTribe = PocketTribe(id, name, typeName, college, activeNum)
private fun GenPocketTribeDetail.toNativeTribeDetail(): PocketTribeDetail =
    PocketTribeDetail(id, name, typeName, college, intro, member, pending)
private fun GenPocketStats.toNativeStats(): PocketStats = PocketStats(credit, cx, puAmount, signIn, signOut, evaluate)
private fun GenPocketMessage.toNativeMessage(): PocketMessage = PocketMessage(key, kind, title, content, time, serverRead)
