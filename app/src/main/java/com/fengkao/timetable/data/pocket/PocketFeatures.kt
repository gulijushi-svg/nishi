package com.fengkao.timetable.data.pocket

import com.fengkao.timetable.data.nishi.NishiDomain
import com.fengkao.timetable.data.nishi.NishiRollout
import com.fengkao.timetable.generated.pocket.PocketActivity as GenPocketActivity
import com.fengkao.timetable.generated.pocket.PocketQr as GenPocketQr
import com.fengkao.timetable.generated.pocket.activitiesOnDay as genActivitiesOnDay
import com.fengkao.timetable.generated.pocket.classWebUrl as genClassWebUrl
import com.fengkao.timetable.generated.pocket.markedDaysInMonth as genMarkedDaysInMonth
import com.fengkao.timetable.generated.pocket.monthEpochRange as genMonthEpochRange
import com.fengkao.timetable.generated.pocket.parsePocketQr as genParsePocketQr
import com.fengkao.timetable.generated.pocket.pocketH5Pages as genPocketH5Pages
import com.fengkao.timetable.generated.pocket.qrFresh as genQrFresh
import org.json.JSONObject
import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.Base64
import java.util.Locale
import javax.crypto.Cipher
import javax.crypto.spec.SecretKeySpec

private val SHANGHAI: ZoneId = ZoneId.of("Asia/Shanghai")

/** 第二课堂里用网页打开的入口。校园生活不在其中。活动日历走原生格子。 */
fun pocketH5Pages(): List<PocketEntry> = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = {
        listOf(
            PocketEntry("学分认定", "apply", "https://mobile.pocketuni.net/applyNew/#/"),
            PocketEntry("活动案例", "nationwide_activity", "https://mobile.pocketuni.net/activity/#/event"),
            PocketEntry("青年资讯", "youthnews", "https://mobile.pocketuni.net/general/#/news/list"),
            PocketEntry("问卷调查", "survey", "https://mobile.pocketuni.net/applyNew/#/questionnaire"),
        )
    },
    generated = { genPocketH5Pages().map { PocketEntry(it.name, it.code, it.url) } },
)

/** 严格校验 `https://class.pocketuni.net` 主机后才附加 token，防止子串伪造域名泄露凭据。 */
fun classWebUrl(url: String, token: String, sid: String): String = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = { classWebUrlNative(url, token, sid) },
    generated = { genClassWebUrl(url, token, sid) },
)

private fun classWebUrlNative(url: String, token: String, sid: String): String {
    if (token.isBlank() || !PocketLinks.isTrustedWebUrl(url)) return url
    val uri = runCatching { URI(url.trim()) }.getOrNull() ?: return url
    if (!uri.scheme.equals("https", ignoreCase = true) ||
        !uri.host.equals("class.pocketuni.net", ignoreCase = true)
    ) {
        return url
    }
    val hash = url.indexOf('#')
    val base = if (hash >= 0) url.substring(0, hash) else url
    val frag = if (hash >= 0) url.substring(hash) else ""
    val sep = if (base.contains('?')) "&" else "?"
    val encodedToken = URLEncoder.encode(token, "UTF-8")
    val encodedSid = URLEncoder.encode(sid, "UTF-8")
    return "$base${sep}token=$encodedToken&sid=$encodedSid$frag"
}

fun monthEpochRange(year: Int, month: Int): Pair<Long, Long> = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = {
        val start = LocalDate.of(year, month, 1).atStartOfDay(SHANGHAI).toEpochSecond()
        val end = LocalDate.of(year, month, 1).plusMonths(1).atStartOfDay(SHANGHAI).toEpochSecond() - 1
        start to end
    },
    generated = {
        val range = genMonthEpochRange(year, month)
        range.startSec to range.endSec
    },
)

fun activityListBody(
    page: Int,
    limit: Int,
    title: String,
    startEpoch: Long? = null,
    endEpoch: Long? = null,
    mine: Int? = null,
): JSONObject {
    val body = JSONObject().put("page", page).put("limit", limit)
    if (title.isNotBlank()) body.put("title", title)
    if (startEpoch != null) body.put("startTime", startEpoch)
    if (endEpoch != null) body.put("endTime", endEpoch)
    if (mine != null) body.put("my", mine)
    return body
}

private val DES_KEY = com.fengkao.timetable.data.ProtocolConstants.POCKET_DES_KEY

/** 官方 DesUtil：DES/ECB/PKCS5，密钥与 "TG123!@#" 共享相同 56-bit 有效密钥（DES 忽略每字节奇偶位 LSB）。 */
fun pocketDesDecrypt(encoded: String): String? {
    val compact = encoded.trim()
    if (compact.isEmpty()) return null
    val data = runCatching { Base64.getDecoder().decode(compact) }.getOrNull() ?: return null
    if (data.isEmpty() || data.size % 8 != 0) return null
    return try {
        val cipher = Cipher.getInstance("DES/ECB/PKCS5Padding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(DES_KEY, "DES"))
        String(cipher.doFinal(data), Charsets.UTF_8)
    } catch (_: Exception) {
        null
    }
}

data class PocketQr(
    val kind: String,
    val raw: String,
    val uid: String = "",
    val name: String = "",
    val timestamp: Long? = null,
    val activityId: Long? = null,
    val url: String = "",
) {
    /** 兼容 `xyhui://activity/<id>` 与 `xyhui://event/<id>` 两种活动码。 */
    val opensActivity: Boolean
        get() = (kind == "activity" || kind == "event") && (activityId ?: 0L) > 0L
}

fun parsePocketQr(scanned: String): PocketQr {
    val text = scanned.trim()
    val decoded = if (text.startsWith("http://") || text.startsWith("https://")) {
        null
    } else {
        pocketDesDecrypt(text)?.takeIf { it.startsWith("xyhui://") }
    }
    val raw = decoded ?: text
    return NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = { parsePocketQrNative(raw) },
        generated = { genParsePocketQr(raw).toNativeQr() },
    )
}

private fun parsePocketQrNative(raw: String): PocketQr {
    if (raw.startsWith("xyhui://user/")) {
        val parts = raw.removePrefix("xyhui://user/").split('/')
        val name = parts.drop(2).joinToString("/").let { value ->
            // API 26-32 兼容：使用 "UTF-8" 字符集名称而非 Charset 重载
            runCatching { URLDecoder.decode(value, "UTF-8") }.getOrDefault(value)
        }
        return PocketQr(
            kind = "user",
            raw = raw,
            uid = parts.getOrElse(0) { "" },
            timestamp = parts.getOrNull(1)?.toLongOrNull(),
            name = name,
        )
    }
    if (raw.startsWith("xyhui://")) {
        val parts = raw.removePrefix("xyhui://").split('/')
        val id = parts.getOrNull(1)?.toLongOrNull()
        return PocketQr(
            kind = if (parts.firstOrNull() == "activity") "activity" else "event",
            raw = raw,
            activityId = id,
            timestamp = parts.getOrNull(2)?.toLongOrNull(),
        )
    }
    if (raw.startsWith("http://") || raw.startsWith("https://")) {
        return PocketQr(kind = "url", raw = raw, url = raw)
    }
    return PocketQr(kind = "text", raw = raw)
}

fun qrFresh(timestamp: Long?, nowSeconds: Long, limitSeconds: Long): Boolean = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = {
        if (timestamp == null) true
        else kotlin.math.abs(nowSeconds - timestamp) <= limitSeconds
    },
    generated = {
        genQrFresh(GenPocketQr(kind = "text", raw = "", timestamp = timestamp), nowSeconds, limitSeconds)
    },
)

fun monthLabel(year: Int, month: Int): String = "${year}年${month}月"

fun markedDaysInMonth(items: List<PocketActivity>, year: Int, month: Int): Set<Int> = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = {
        val prefix = String.format(Locale.US, "%04d-%02d-", year, month)
        items.mapNotNull { item ->
            if (item.startTime.length >= 10 && item.startTime.startsWith(prefix)) {
                item.startTime.substring(8, 10).toIntOrNull()
            } else {
                null
            }
        }.toSet()
    },
    generated = {
        genMarkedDaysInMonth(items.map { it.toGenFeatureActivity() }, year, month).toSet()
    },
)

fun activitiesOnDay(items: List<PocketActivity>, day: LocalDate): List<PocketActivity> = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = {
        val key = day.toString()
        items.filter { it.startTime.startsWith(key) }
    },
    generated = {
        genActivitiesOnDay(items.map { it.toGenFeatureActivity() }, day.year, day.monthValue, day.dayOfMonth)
            .map { it.toNativeFeatureActivity() }
    },
)

private fun GenPocketQr.toNativeQr(): PocketQr = PocketQr(
    kind = kind,
    raw = raw,
    uid = uid,
    name = name,
    timestamp = timestamp,
    activityId = activityId,
    url = url,
)

private fun PocketActivity.toGenFeatureActivity(): GenPocketActivity = GenPocketActivity(
    id = id,
    name = name,
    address = address,
    startTime = startTime,
    endTime = endTime,
    statusName = statusName,
    credit = credit,
    puAmount = puAmount,
    joinUserCount = joinUserCount,
    allowUserCount = allowUserCount,
)

private fun GenPocketActivity.toNativeFeatureActivity(): PocketActivity = PocketActivity(
    id = id,
    name = name,
    address = address,
    startTime = startTime,
    endTime = endTime,
    statusName = statusName,
    credit = credit,
    puAmount = puAmount,
    joinUserCount = joinUserCount,
    allowUserCount = allowUserCount,
)

fun epochDay(seconds: Long): LocalDate = Instant.ofEpochSecond(seconds).atZone(SHANGHAI).toLocalDate()
