package com.fengkao.timetable.data.pocket

import com.fengkao.timetable.data.nishi.NishiDomain
import com.fengkao.timetable.data.nishi.NishiRollout
import com.fengkao.timetable.generated.pocket.activityId as genActivityId
import com.fengkao.timetable.generated.pocket.extractActivityId as genExtractActivityId
import com.fengkao.timetable.generated.pocket.isTrustedWebUrl as genIsTrustedWebUrl
import org.json.JSONObject
import java.net.URI
import java.net.URLDecoder
import java.util.Base64

/**
 * PU 口袋活动分享链接与可信网页域校验。
 * 支持：
 * - `https://h5.pocketuni.net/share/activityDetail?activityId=…&sid=…`（含 http 与 hash 路由形式）
 * - `puapp://pocketuni.net/share?ExtPar=…` / `?param=…`
 * - `nishi://pocket/activity/…` / `nishi://pocket?activityId=…`
 * - `xyhui://activity/…` / `xyhui://event/…`
 */
object PocketLinks {
    private val EMBEDDED_URL = Regex(
        """(?:https?://h5\.pocketuni\.net|puapp://pocketuni\.net|nishi://pocket|xyhui://)[A-Za-z0-9._~:/?#\[\]@!$&'()*+,;=%-]+""",
        RegexOption.IGNORE_CASE,
    )

    internal val trustedOrigins = setOf("pocketuni.net", "mobile.pocketuni.net", "class.pocketuni.net", "h5.pocketuni.net")
        .mapTo(linkedSetOf()) { "https://$it" }

    /** Bridge permissions apply only to exact, known TLS origins. */
    fun isTrustedWebUrl(raw: String?): Boolean = NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = { isTrustedWebUrlNative(raw) },
        generated = { genIsTrustedWebUrl(raw) },
    )

    private fun isTrustedWebUrlNative(raw: String?): Boolean {
        val uri = runCatching { URI(raw?.trim().orEmpty()) }.getOrNull() ?: return false
        val host = uri.host?.lowercase() ?: return false
        if (!uri.scheme.equals("https", ignoreCase = true) || uri.rawUserInfo != null) return false
        if (uri.rawAuthority?.lowercase() !in setOf(host, "$host:443")) return false
        return "https://$host" in trustedOrigins
    }

    /** 从整段聊天/分享文案或纯链接中提取活动编号。 */
    fun extractActivityId(raw: String?): Long? = NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = { extractActivityIdNative(raw) },
        generated = { genExtractActivityId(raw) },
    )

    private fun extractActivityIdNative(raw: String?): Long? {
        val text = raw?.trim().orEmpty()
        if (text.isEmpty()) return null
        activityIdNative(text)?.let { return it }
        for (match in EMBEDDED_URL.findAll(text)) {
            val candidate = match.value.trimEnd('.', ',', ';', '!', '?', '。', '，', '；', '！', '？')
            activityIdNative(candidate)?.let { return it }
        }
        return null
    }

    fun activityId(raw: String?): Long? = NishiRollout.execute(
        domain = NishiDomain.POCKET,
        native = { activityIdNative(raw) },
        generated = { genActivityId(raw) },
    )

    private fun activityIdNative(raw: String?): Long? {
        val text = raw?.trim().orEmpty()
        if (text.isEmpty()) return null
        val uri = runCatching { URI(text) }.getOrNull() ?: return null
        val scheme = uri.scheme?.lowercase() ?: return null
        val host = uri.host?.lowercase() ?: return null
        return when (scheme) {
            "https", "http" -> if (host == "h5.pocketuni.net") {
                activityIdFromH5(uri)
            } else {
                null
            }
            "puapp" -> if (host == "pocketuni.net" && isSharePath(uri.path)) {
                query(uri.rawQuery, "ExtPar")?.let(::activityIdFromExtPar)
                    ?: query(uri.rawQuery, "param")?.let(::activityIdFromParam)
                    ?: positiveId(query(uri.rawQuery, "activityId"))
            } else {
                null
            }
            "nishi" -> if (host == "pocket") {
                activityIdFromNishi(uri)
            } else {
                null
            }
            "xyhui" -> if (host == "activity" || host == "event") {
                val segment = uri.path?.trim('/')?.substringBefore('/')
                positiveId(segment)
            } else {
                null
            }
            else -> null
        }
    }

    private fun activityIdFromH5(uri: URI): Long? {
        if (isActivityPath(uri.path)) {
            return positiveId(query(uri.rawQuery, "activityId"))
        }
        val fragment = uri.rawFragment?.trim().orEmpty()
        if (fragment.isEmpty()) return null
        val fragPath = fragment.substringBefore('?')
        val fragQuery = fragment.substringAfter('?', "")
        return if (isActivityPath(fragPath) && fragQuery.isNotEmpty()) {
            positiveId(query(fragQuery, "activityId"))
        } else {
            null
        }
    }

    private fun activityIdFromNishi(uri: URI): Long? {
        positiveId(query(uri.rawQuery, "activityId"))?.let { return it }
        val parts = uri.path?.trim('/')?.split('/')?.filter { it.isNotEmpty() }.orEmpty()
        if (parts.size >= 2 && (parts[0] == "activity" || parts[0] == "event")) {
            return positiveId(parts[1])
        }
        return null
    }

    private fun isActivityPath(path: String?): Boolean {
        val normalized = path?.trimEnd('/').orEmpty()
        return normalized == "/share/activityDetail" || normalized == "share/activityDetail"
    }

    private fun isSharePath(path: String?): Boolean {
        val normalized = path?.trimEnd('/').orEmpty()
        return normalized.isEmpty() || normalized == "/share"
    }

    private fun activityIdFromExtPar(raw: String): Long? {
        val text = raw.trim()
        if (text.isEmpty()) return null
        val json = runCatching { JSONObject(text) }.getOrNull()
        if (json != null) {
            val type = json.optString("redirect_type").trim()
            if (type.isNotEmpty() && type != "event") return null
            val id = jsonLong(json.opt("relation_id"))
            if (id > 0L) return id
            return activityIdNative(json.optString("redirect_url"))
        }
        val type = Regex(""""redirect_type"\s*:\s*"([^"]*)"""").find(text)?.groupValues?.get(1)?.trim().orEmpty()
        if (type.isNotEmpty() && type != "event") return null
        return Regex(""""relation_id"\s*:\s*"?(\d+)"""").find(text)?.groupValues?.get(1)?.let(::positiveId)
    }

    private fun activityIdFromParam(raw: String): Long? {
        val decoded = decodeBase64(raw) ?: return null
        val json = runCatching { JSONObject(decoded) }.getOrNull() ?: return null
        return activityIdNative(json.optString("url"))
    }

    private fun decodeBase64(raw: String): String? {
        val compact = raw.trim().replace("\\s".toRegex(), "")
        if (compact.isEmpty()) return null
        val padded = compact.padEnd(compact.length + (4 - compact.length % 4) % 4, '=')
        val bytes = runCatching { Base64.getUrlDecoder().decode(padded) }.getOrNull()
            ?: runCatching { Base64.getDecoder().decode(padded) }.getOrNull()
            ?: return null
        return runCatching { String(bytes, Charsets.UTF_8) }.getOrNull()
    }

    private fun positiveId(raw: String?): Long? {
        val text = raw?.trim().orEmpty()
        if (text.isEmpty() || !text.all(Char::isDigit)) return null
        return text.toLongOrNull()?.takeIf { it > 0L }
    }

    private fun query(rawQuery: String?, name: String): String? {
        val raw = rawQuery ?: return null
        return raw.split('&').firstNotNullOfOrNull { part ->
            val eq = part.indexOf('=')
            if (eq <= 0) return@firstNotNullOfOrNull null
            val key = decodeComponent(part.substring(0, eq))
            if (!key.equals(name, ignoreCase = true)) return@firstNotNullOfOrNull null
            decodeComponent(part.substring(eq + 1))
        }
    }

    /** Android API 26-32 不支持 URLDecoder.decode(String, Charset)，必须传 "UTF-8" 名称。 */
    private fun decodeComponent(raw: String): String =
        runCatching { URLDecoder.decode(raw, "UTF-8") }.getOrDefault(raw)
}
