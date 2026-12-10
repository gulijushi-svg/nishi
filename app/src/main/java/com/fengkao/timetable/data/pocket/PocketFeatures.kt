package com.fengkao.timetable.data.pocket

import org.json.JSONObject
import java.net.URLDecoder
import java.net.URLEncoder
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.SecretKeySpec

private val SHANGHAI: ZoneId = ZoneId.of("Asia/Shanghai")

/** 第二课堂里用网页打开的入口。校园生活不在其中。活动日历走原生格子。 */
fun pocketH5Pages(): List<PocketEntry> = listOf(
    PocketEntry("学分认定", "apply", "https://mobile.pocketuni.net/applyNew/#/"),
    PocketEntry("活动案例", "nationwide_activity", "https://mobile.pocketuni.net/activity/#/event"),
    PocketEntry("青年资讯", "youthnews", "https://mobile.pocketuni.net/general/#/news/list"),
    PocketEntry("问卷调查", "survey", "https://mobile.pocketuni.net/applyNew/#/questionnaire"),
)

fun classWebUrl(url: String, token: String, sid: String): String {
    if (!url.contains("class.pocketuni.net") || token.isBlank()) return url
    val hash = url.indexOf('#')
    val base = if (hash >= 0) url.substring(0, hash) else url
    val frag = if (hash >= 0) url.substring(hash) else ""
    val sep = if (base.contains('?')) "&" else "?"
    return base + sep + "token=" + URLEncoder.encode(token, "UTF-8") + "&sid=" + sid + frag
}

fun monthEpochRange(year: Int, month: Int): Pair<Long, Long> {
    val start = LocalDate.of(year, month, 1).atStartOfDay(SHANGHAI).toEpochSecond()
    val end = LocalDate.of(year, month, 1).plusMonths(1).atStartOfDay(SHANGHAI).toEpochSecond() - 1
    return start to end
}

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

private val DES_KEY = byteArrayOf(0x54, 0x46, 0x31, 0x32, 0x32, 0x20, 0x40, 0x23)

/** 官方 DesUtil：DES/ECB/PKCS5，密钥是 "TG123!@#" 的前 8 字节。 */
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
)

fun parsePocketQr(scanned: String): PocketQr {
    val text = scanned.trim()
    val decoded = if (text.startsWith("http://") || text.startsWith("https://")) {
        null
    } else {
        pocketDesDecrypt(text)?.takeIf { it.startsWith("xyhui://") }
    }
    val raw = decoded ?: text
    if (raw.startsWith("xyhui://user/")) {
        val parts = raw.removePrefix("xyhui://user/").split('/')
        val name = parts.drop(2).joinToString("/").let { value ->
            runCatching { URLDecoder.decode(value, Charsets.UTF_8) }.getOrDefault(value)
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

fun qrFresh(timestamp: Long?, nowSeconds: Long, limitSeconds: Long): Boolean {
    if (timestamp == null) return true
    return kotlin.math.abs(nowSeconds - timestamp) <= limitSeconds
}

fun rotateLuma(source: ByteArray, width: Int, height: Int, degrees: Int): Triple<ByteArray, Int, Int> {
    if (degrees % 360 == 0 || source.size < width * height) return Triple(source, width, height)
    val out = ByteArray(width * height)
    when (degrees % 360) {
        90 -> {
            var index = 0
            for (x in 0 until width) {
                for (y in height - 1 downTo 0) out[index++] = source[y * width + x]
            }
            return Triple(out, height, width)
        }
        270 -> {
            var index = 0
            for (x in width - 1 downTo 0) {
                for (y in 0 until height) out[index++] = source[y * width + x]
            }
            return Triple(out, height, width)
        }
        else -> {
            for (index in out.indices) out[index] = source[out.lastIndex - index]
            return Triple(out, width, height)
        }
    }
}

fun monthLabel(year: Int, month: Int): String = "${year}年${month}月"

fun activitiesOnDay(items: List<PocketActivity>, day: LocalDate): List<PocketActivity> {
    val key = day.toString()
    return items.filter { it.startTime.startsWith(key) }
}

fun epochDay(seconds: Long): LocalDate = Instant.ofEpochSecond(seconds).atZone(SHANGHAI).toLocalDate()
