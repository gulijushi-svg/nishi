package com.fengkao.timetable.data.pocket

import org.json.JSONObject
import java.net.URI
import java.net.URLDecoder
import java.util.Base64

/**
 * PU 口袋活动分享链接与可信网页域校验。
 * 网页形如 `https://h5.pocketuni.net/share/activityDetail?activityId=…&sid=…`。
 * 页面上的「立即打开」使用 `puapp://pocketuni.net/share?ExtPar=…`，其中 relation_id 就是活动编号。
 */
object PocketLinks {
    /**
     * 仅允许 `https://pocketuni.net` 及其子域进入携带会话桥接的内置网页。
     * 避免扫描二维码或外链跳转到第三方网站时泄露 PU 口袋 Token。
     */
    fun isTrustedWebUrl(raw: String?): Boolean {
        val text = raw?.trim().orEmpty()
        if (text.isEmpty()) return false
        val uri = runCatching { URI(text) }.getOrNull() ?: return false
        val scheme = uri.scheme?.lowercase() ?: return false
        val host = uri.host?.lowercase()?.trimEnd('.') ?: return false
        if (scheme != "https" || host.isEmpty()) return false
        return host == "pocketuni.net" || host.endsWith(".pocketuni.net")
    }

    fun activityId(raw: String?): Long? {
        val text = raw?.trim().orEmpty()
        if (text.isEmpty()) return null
        val uri = runCatching { URI(text) }.getOrNull() ?: return null
        val scheme = uri.scheme?.lowercase() ?: return null
        val host = uri.host?.lowercase() ?: return null
        return when (scheme) {
            "https" -> if (host == "h5.pocketuni.net" && isActivityPath(uri.path)) {
                positiveId(query(uri, "activityId"))
            } else {
                null
            }
            "puapp" -> if (host == "pocketuni.net" && isSharePath(uri.path)) {
                query(uri, "ExtPar")?.let(::activityIdFromExtPar)
                    ?: query(uri, "param")?.let(::activityIdFromParam)
            } else {
                null
            }
            else -> null
        }
    }

    private fun isActivityPath(path: String?): Boolean {
        val normalized = path?.trimEnd('/').orEmpty()
        return normalized == "/share/activityDetail"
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
            return activityId(json.optString("redirect_url"))
        }
        val type = Regex(""""redirect_type"\s*:\s*"([^"]*)"""").find(text)?.groupValues?.get(1)?.trim().orEmpty()
        if (type.isNotEmpty() && type != "event") return null
        return Regex(""""relation_id"\s*:\s*"?(\d+)"""").find(text)?.groupValues?.get(1)?.let(::positiveId)
    }

    private fun activityIdFromParam(raw: String): Long? {
        val decoded = decodeBase64(raw) ?: return null
        val json = runCatching { JSONObject(decoded) }.getOrNull() ?: return null
        return activityId(json.optString("url"))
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

    private fun query(uri: URI, name: String): String? {
        val raw = uri.rawQuery ?: return null
        return raw.split('&').firstNotNullOfOrNull { part ->
            val eq = part.indexOf('=')
            if (eq <= 0) return@firstNotNullOfOrNull null
            val key = decodeComponent(part.substring(0, eq))
            if (key != name) return@firstNotNullOfOrNull null
            decodeComponent(part.substring(eq + 1))
        }
    }

    /** Android API 26-32 不支持 URLDecoder.decode(String, Charset)，必须传 "UTF-8" 名称。 */
    private fun decodeComponent(raw: String): String =
        runCatching { URLDecoder.decode(raw, "UTF-8") }.getOrDefault(raw)
}
