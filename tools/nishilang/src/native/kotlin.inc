// @Request
class Request<T>(
    val method: String,
    val url: String,
    val query: Map<String, String>,
    val form: Map<String, String>,
    val headers: Map<String, String>,
    val expired: (Int, String) -> Boolean,
    val parse: (String) -> T,
)

// @Envelope
class Envelope(
    val payload: Any? = null,
    val message: String = "",
    val malformed: Boolean = false,
    val blank: Boolean = false,
)

// @unwrapJson
internal fun _nsUnwrapJson(raw: String, maxDepth: Int): Any? {
    var text = raw
    for (depth in 0 until maxDepth) {
        val parser = JSONTokener(text)
        val value = try {
            parser.nextValue().also { if (parser.nextClean() != '\u0000') return null }
        } catch (_: JSONException) {
            return null
        }
        if (value !is String) return value
        text = value
    }
    return null
}

// @objectJson
internal fun _nsObjectJson(raw: String?): Any? =
    raw?.takeIf { it.isNotBlank() }?.let { runCatching { JSONObject(it) }.getOrNull() }

// @peelBody Envelope unwrapJson firstText
internal fun _nsPeelBody(root: Any, levels: Int, stringDepth: Int, keys: List<String>): Envelope {
    var current = root
    var message = ""
    for (level in 0 until levels) {
        val obj = current as? JSONObject ?: return Envelope()
        message = _nsFirstText(obj, keys).ifBlank { message }
        if (!obj.has("body")) return Envelope(obj, message)
        val body = obj.opt("body")
        if (body is JSONObject) {
            current = body
        } else if (body is String) {
            current = _nsUnwrapJson(body, stringDepth)
                ?: return Envelope(null, message, malformed = true, blank = body.isBlank())
        } else {
            return Envelope(message = message)
        }
    }
    return Envelope()
}

// @field
private fun _nsField(obj: Any?, key: String): Any? =
    (obj as? JSONObject)?.opt(key)?.takeUnless { it === JSONObject.NULL }

// @has
internal fun _nsHas(obj: Any?, key: String): Boolean = (obj as? JSONObject)?.has(key) == true

// @text field
internal fun _nsText(obj: Any?, key: String): String =
    _nsField(obj, key)?.toString()?.trim()?.takeUnless { it == "null" }.orEmpty()

// @firstText text
internal fun _nsFirstText(obj: Any?, keys: List<String>): String {
    for (key in keys) _nsText(obj, key).let { if (it.isNotEmpty()) return it }
    return ""
}

// @firstArray
internal fun _nsFirstArray(obj: Any?, keys: List<String>): List<Any>? {
    if (obj !is JSONObject) return null
    for (key in keys) {
        val array = obj.optJSONArray(key) ?: continue
        return List(array.length()) { array.opt(it) ?: JSONObject.NULL }
    }
    return null
}

// @number field
internal fun _nsNumber(obj: Any?, key: String): Double? =
    when (val raw = _nsField(obj, key)) {
        is Number -> raw.toDouble()
        is String -> raw.trim().toDoubleOrNull()
        else -> null
    }?.takeIf { it.isFinite() }

// @toInt32
internal fun _nsToInt32(value: Double): Int {
    if (!value.isFinite()) return 0
    var wrapped = (value - value % 1.0) % 4294967296.0
    if (wrapped >= 2147483648.0) wrapped -= 4294967296.0
    if (wrapped < -2147483648.0) wrapped += 4294967296.0
    return wrapped.toInt()
}

// @intField field toInt32
internal fun _nsIntField(obj: Any?, key: String): Int? =
    when (val raw = _nsField(obj, key)) {
        is Number -> _nsToInt32(raw.toDouble())
        is String -> raw.trim().let { text ->
            text.toIntOrNull() ?: text.toDoubleOrNull()?.let { n ->
                if (n.isNaN()) 0 else n.coerceIn(-2147483648.0, 2147483647.0).toInt()
            }
        }
        else -> null
    }

// @div
internal fun _nsDiv(a: Int, b: Int): Int = if (b == 0) 0 else a / b
internal fun _nsDiv(a: Long, b: Long): Long = if (b == 0L) 0L else a / b

// @mod
internal fun _nsMod(a: Int, b: Int): Int = if (b == 0) 0 else a % b
internal fun _nsMod(a: Long, b: Long): Long = if (b == 0L) 0L else a % b

// @numericEquals field
internal fun _nsNumericEquals(obj: Any?, key: String, expected: Double): Boolean =
    (_nsField(obj, key) as? Number)?.toDouble() == expected

// @stringEquals field
internal fun _nsStringEquals(obj: Any?, key: String, expected: String): Boolean =
    (_nsField(obj, key) as? String)?.trim() == expected

// @matches
internal fun _nsMatches(value: String, pattern: String): Boolean =
    runCatching { Regex(pattern, RegexOption.DOT_MATCHES_ALL).containsMatchIn(value) }.getOrDefault(false)

// @extract
internal fun _nsExtract(value: String, pattern: String): String? =
    runCatching { Regex(pattern, RegexOption.DOT_MATCHES_ALL).find(value)?.value }.getOrNull()

// @mask
internal fun _nsMask(positions: Iterable<Int>, limit: Int): Long {
    var bits = 0L
    for (p in positions) if (p in 1..limit) bits = bits or (1L shl (p - 1))
    return if (bits == 0L) 1L else bits
}

// @pairKey
internal fun _nsPairKey(a: String, b: String): String = a.length.toString() + ":" + a + b

// @groupBy
internal fun <T, K, R> _nsGroupBy(rows: List<T>, key: (T) -> K, project: (T, List<T>) -> R): List<R> =
    rows.groupBy(key).values.map { group -> project(group.first(), group) }

// @naturalCompare
internal fun _nsNaturalCompare(a: String, b: String): Int {
    var i = 0
    var j = 0
    while (i < a.length && j < b.length) {
        if (a[i].isDigit() && b[j].isDigit()) {
            val startA = i
            val startB = j
            while (i < a.length && a[i].isDigit()) i++
            while (j < b.length && b[j].isDigit()) j++
            val left = a.substring(startA, i).trimStart('0')
            val right = b.substring(startB, j).trimStart('0')
            if (left.length != right.length) return left.length - right.length
            val order = left.compareTo(right)
            if (order != 0) return order
        } else {
            val order = a[i++].lowercaseChar().compareTo(b[j++].lowercaseChar())
            if (order != 0) return order
        }
    }
    return (a.length - i) - (b.length - j)
}

// @Url
class Url(
    val scheme: String,
    val host: String,
    val port: Int? = null,
    val hasUserInfo: Boolean = false,
    val rawAuthority: String = "",
    val path: String = "",
    val rawQuery: String = "",
    val fragment: String = "",
)

// @absLong
internal fun _nsAbsLong(value: Long): Long = if (value < 0L) -value else value

// @takeStr
internal fun _nsTakeStr(text: String, count: Int): String = text.take(maxOf(0, count))

// @sliceStr
internal fun _nsSliceStr(text: String, start: Int, end: Int): String {
    val s = start.coerceIn(0, text.length)
    val e = end.coerceIn(s, text.length)
    return text.substring(s, e)
}

// @split
internal fun _nsSplit(text: String, sep: String): List<String> =
    if (sep.isEmpty()) text.map { it.toString() } else text.split(sep)

// @replace
internal fun _nsReplace(text: String, old: String, replacement: String): String =
    if (old.isEmpty()) text else text.replace(old, replacement)

// @matchesCI
internal fun _nsMatchesCI(value: String, pattern: String): Boolean =
    runCatching {
        Regex(pattern, setOf(RegexOption.DOT_MATCHES_ALL, RegexOption.IGNORE_CASE)).containsMatchIn(value)
    }.getOrDefault(false)

// @extractGroup
internal fun _nsExtractGroup(value: String, pattern: String, group: Int): String? =
    runCatching {
        val hit = Regex(pattern, RegexOption.MULTILINE).find(value) ?: return null
        if (group < 0 || group >= hit.groups.size) null else hit.groups[group]?.value
    }.getOrNull()

// @extractGroupCI
internal fun _nsExtractGroupCI(value: String, pattern: String, group: Int): String? =
    runCatching {
        val hit = Regex(pattern, setOf(RegexOption.MULTILINE, RegexOption.IGNORE_CASE)).find(value) ?: return null
        if (group < 0 || group >= hit.groups.size) null else hit.groups[group]?.value
    }.getOrNull()

// @extractAll
internal fun _nsExtractAll(value: String, pattern: String, group: Int): List<String> =
    runCatching {
        Regex(pattern, RegexOption.MULTILINE).findAll(value).mapNotNull { hit ->
            if (group < 0 || group >= hit.groups.size) null else hit.groups[group]?.value
        }.toList()
    }.getOrDefault(emptyList())

// @extractAllCI
internal fun _nsExtractAllCI(value: String, pattern: String, group: Int): List<String> =
    runCatching {
        Regex(pattern, setOf(RegexOption.MULTILINE, RegexOption.IGNORE_CASE)).findAll(value).mapNotNull { hit ->
            if (group < 0 || group >= hit.groups.size) null else hit.groups[group]?.value
        }.toList()
    }.getOrDefault(emptyList())

// @replaceRegex
internal fun _nsReplaceRegex(value: String, pattern: String, replacement: String): String =
    runCatching {
        Regex(pattern, RegexOption.MULTILINE).replace(value, Regex.escapeReplacement(replacement))
    }.getOrDefault(value)

// @replaceFirstRegex
internal fun _nsReplaceFirstRegex(value: String, pattern: String, replacement: String): String =
    runCatching {
        Regex(pattern, RegexOption.MULTILINE).replaceFirst(value, Regex.escapeReplacement(replacement))
    }.getOrDefault(value)

// @stripHtml
internal fun _nsStripHtml(raw: String): String {
    if (raw.isBlank()) return ""
    var text = raw.replace("\r\n", "\n").replace('\r', '\n')
        .replace(Regex("(?i)<br\\s*/?>"), "\n")
        .replace(Regex("(?i)</p\\s*>"), "\n")
        .replace(Regex("(?i)</div\\s*>"), "\n")
        .replace(Regex("(?i)<script[\\s\\S]*?</script>"), " ")
        .replace(Regex("(?i)<style[\\s\\S]*?</style>"), " ")
        .replace(Regex("<[^>]+>"), " ")
    text = text
        .replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
        .replace(Regex("&#(\\d+);")) { match ->
            match.groupValues[1].toIntOrNull()?.toChar()?.toString() ?: match.value
        }
    return text.split('\n').joinToString("\n") { it.trim() }
        .replace(Regex("\n{3,}"), "\n\n")
        .trim()
}

// @jsonField field
internal fun _nsJsonField(obj: Any?, key: String): Any? = _nsField(obj, key)

// @jsonText
internal fun _nsJsonText(value: Any?): String {
    if (value == null || value === JSONObject.NULL) return ""
    val text = value.toString().trim()
    return if (text == "null") "" else text
}

// @jsonArray
internal fun _nsJsonArray(raw: String): List<Any>? {
    if (raw.isBlank()) return null
    val array = runCatching { JSONArray(raw) }.getOrNull() ?: return null
    return List(array.length()) { array.opt(it) ?: JSONObject.NULL }
}

// @stringField field
internal fun _nsStringField(obj: Any?, key: String): String? = _nsField(obj, key) as? String

// @strictLong
internal fun _nsStrictLong(raw: String): Long? {
    val text = raw.trim()
    if (!Regex("^[+-]?[0-9]+$").matches(text)) return null
    val parsed = text.toLongOrNull() ?: return null
    return if (parsed in -9007199254740991L..9007199254740991L) parsed else null
}

// @longField field strictLong
internal fun _nsLongField(obj: Any?, key: String): Long? {
    val raw = _nsField(obj, key) ?: return null
    return when (raw) {
        is Number -> {
            val d = raw.toDouble()
            if (!d.isFinite() || d % 1.0 != 0.0) null
            else raw.toLong().takeIf { it in -9007199254740991L..9007199254740991L }
        }
        is String -> _nsStrictLong(raw)
        else -> null
    }
}

// @flagField field
internal fun _nsFlagField(obj: Any?, key: String): Boolean {
    val raw = _nsField(obj, key) ?: return false
    return when (raw) {
        is Boolean -> raw
        is Number -> raw.toDouble() == 1.0
        is String -> raw.trim().lowercase().let { it == "1" || it == "true" }
        else -> false
    }
}

// @objectValuesByIntKey
internal fun _nsObjectValuesByIntKey(obj: Any?): List<Any> {
    val map = obj as? JSONObject ?: return emptyList()
    val keys = mutableListOf<String>()
    val iter = map.keys()
    while (iter.hasNext()) keys.add(iter.next())
    keys.sortWith { a, b ->
        val ai = a.toIntOrNull()
        val bi = b.toIntOrNull()
        when {
            ai != null && bi != null -> ai.compareTo(bi)
            ai != null -> -1
            bi != null -> 1
            else -> a.compareTo(b)
        }
    }
    return keys.map { map.opt(it) ?: JSONObject.NULL }
}

// @parseUrl Url
internal fun _nsParseUrl(raw: String): Url? {
    if (raw.isEmpty() || raw.any { it.code <= 0x20 || it.code == 0x7F }) return null
    val sep = raw.indexOf("://")
    if (sep <= 0) return null
    val schemeRaw = raw.substring(0, sep)
    if (!Regex("^[A-Za-z][A-Za-z0-9+.-]*$").matches(schemeRaw)) return null
    val rest = raw.substring(sep + 3)
    val hash = rest.indexOf('#')
    val beforeHash = if (hash >= 0) rest.substring(0, hash) else rest
    val fragment = if (hash >= 0) rest.substring(hash + 1) else ""
    val q = beforeHash.indexOf('?')
    val beforeQuery = if (q >= 0) beforeHash.substring(0, q) else beforeHash
    val rawQuery = if (q >= 0) beforeHash.substring(q + 1) else ""
    val slash = beforeQuery.indexOf('/')
    val rawAuthority = if (slash >= 0) beforeQuery.substring(0, slash) else beforeQuery
    val path = if (slash >= 0) beforeQuery.substring(slash) else ""
    if (rawAuthority.isEmpty()) return null
    val at = rawAuthority.indexOf('@')
    val hasUserInfo = at >= 0
    val hostPort = if (hasUserInfo) rawAuthority.substring(at + 1) else rawAuthority
    if (hostPort.isEmpty() || hostPort.contains('@') || hostPort.contains('[')) return null
    val colon = hostPort.lastIndexOf(':')
    val hostRaw: String
    val port: Int?
    if (colon >= 0) {
        hostRaw = hostPort.substring(0, colon)
        val portStr = hostPort.substring(colon + 1)
        if (!Regex("^[0-9]{1,5}$").matches(portStr)) return null
        val p = portStr.toIntOrNull() ?: return null
        if (p !in 0..65535) return null
        port = p
    } else {
        hostRaw = hostPort
        port = null
    }
    if (hostRaw.isEmpty() || hostRaw.startsWith('.') || hostRaw.startsWith('-') ||
        !Regex("^[A-Za-z0-9.-]+$").matches(hostRaw)) return null
    return Url(schemeRaw.lowercase(), hostRaw.lowercase(), port, hasUserInfo, rawAuthority, path, rawQuery, fragment)
}

// @urlDecode
internal fun _nsUrlDecode(raw: String): String =
    runCatching { URLDecoder.decode(raw, "UTF-8") }.getOrDefault(raw)

// @urlEncode
internal fun _nsUrlEncode(raw: String): String =
    URLEncoder.encode(raw, "UTF-8").replace("+", "%20")

// @base64UrlDecode
internal fun _nsBase64UrlDecode(raw: String): String? {
    val compact = raw.replace(Regex("\\s+"), "")
    if (compact.isEmpty()) return null
    val padLen = (4 - compact.length % 4) % 4
    val padded = compact + "=".repeat(padLen)
    val bytes = runCatching { Base64.getUrlDecoder().decode(padded) }.getOrNull()
        ?: runCatching { Base64.getDecoder().decode(padded) }.getOrNull()
        ?: return null
    return String(bytes, Charsets.UTF_8)
}

// @shanghaiCalendar
private fun _nsFloorDiv(a: Long, b: Long): Long {
    var q = a / b
    if ((a xor b) < 0L && q * b != a) q -= 1L
    return q
}

private fun _nsDaysInMonth(y: Int, m: Int): Int = when (m) {
    1, 3, 5, 7, 8, 10, 12 -> 31
    4, 6, 9, 11 -> 30
    2 -> if ((y % 4 == 0 && y % 100 != 0) || y % 400 == 0) 29 else 28
    else -> 0
}

private fun _nsDaysFromCivil(y: Int, m: Int, d: Int): Long {
    val yr = if (m <= 2) y - 1L else y.toLong()
    val era = _nsFloorDiv(yr, 400L)
    val yoe = yr - era * 400L
    val doy = (153L * (m + if (m > 2) -3 else 9) + 2L) / 5L + d - 1L
    val doe = yoe * 365L + yoe / 4L - yoe / 100L + doy
    return era * 146097L + doe - 719468L
}

private fun _nsCivilFromDays(z: Long): IntArray {
    val z1 = z + 719468L
    val era = _nsFloorDiv(z1, 146097L)
    val doe = z1 - era * 146097L
    val yoe = (doe - doe / 1460L + doe / 36524L - doe / 146096L) / 365L
    val y = yoe + era * 400L
    val doy = doe - (365L * yoe + yoe / 4L - yoe / 100L)
    val mp = (5L * doy + 2L) / 153L
    val d = doy - (153L * mp + 2L) / 5L + 1L
    val m = mp + if (mp < 10L) 3L else -9L
    return intArrayOf((y + if (m <= 2L) 1L else 0L).toInt(), m.toInt(), d.toInt())
}

private fun _nsShanghaiParts(millis: Long): IntArray {
    val shifted = millis + 28800000L
    val days = _nsFloorDiv(shifted, 86400000L)
    val tod = shifted - days * 86400000L
    val civil = _nsCivilFromDays(days)
    return intArrayOf(civil[0], civil[1], civil[2], (tod / 3600000L).toInt(), ((tod % 3600000L) / 60000L).toInt())
}

private fun _nsParseIsoDate(date: String): IntArray? {
    val m = Regex("^([0-9]{4})-([0-9]{2})-([0-9]{2})$").matchEntire(date) ?: return null
    val y = m.groupValues[1].toIntOrNull() ?: return null
    val mo = m.groupValues[2].toIntOrNull() ?: return null
    val d = m.groupValues[3].toIntOrNull() ?: return null
    if (y !in 1970..2100 || mo !in 1..12 || d !in 1.._nsDaysInMonth(y, mo)) return null
    return intArrayOf(y, mo, d)
}

private fun _nsFormatIsoDate(y: Int, m: Int, d: Int): String =
    y.toString().padStart(4, '0') + "-" + m.toString().padStart(2, '0') + "-" + d.toString().padStart(2, '0')

// @shanghaiMillis shanghaiCalendar
internal fun _nsShanghaiMillis(year: Int, month: Int, day: Int, hour: Int, minute: Int, second: Int): Long? {
    if (year !in 1970..2100 || month !in 1..12 || day !in 1.._nsDaysInMonth(year, month)) return null
    if (hour !in 0..23 || minute !in 0..59 || second !in 0..59) return null
    return _nsDaysFromCivil(year, month, day) * 86400000L + (hour * 3600L + minute * 60L + second) * 1000L - 28800000L
}

// @shanghaiYear shanghaiCalendar
internal fun _nsShanghaiYear(millis: Long): Int = _nsShanghaiParts(millis)[0]

// @shanghaiMonth shanghaiCalendar
internal fun _nsShanghaiMonth(millis: Long): Int = _nsShanghaiParts(millis)[1]

// @shanghaiDay shanghaiCalendar
internal fun _nsShanghaiDay(millis: Long): Int = _nsShanghaiParts(millis)[2]

// @shanghaiHour shanghaiCalendar
internal fun _nsShanghaiHour(millis: Long): Int = _nsShanghaiParts(millis)[3]

// @shanghaiMinute shanghaiCalendar
internal fun _nsShanghaiMinute(millis: Long): Int = _nsShanghaiParts(millis)[4]

// @shanghaiIsoWeekday shanghaiCalendar
internal fun _nsShanghaiIsoWeekday(year: Int, month: Int, day: Int): Int {
    val days = _nsDaysFromCivil(year, month, day)
    return (((days + 3L) % 7L + 7L) % 7L).toInt() + 1
}

// @shanghaiAddDays shanghaiCalendar
internal fun _nsShanghaiAddDays(date: String, delta: Int): String {
    val p = _nsParseIsoDate(date) ?: return ""
    val c = _nsCivilFromDays(_nsDaysFromCivil(p[0], p[1], p[2]) + delta.toLong())
    return _nsFormatIsoDate(c[0], c[1], c[2])
}

// @shanghaiDateMillis shanghaiCalendar
internal fun _nsShanghaiDateMillis(date: String): Long? {
    val p = _nsParseIsoDate(date) ?: return null
    return _nsDaysFromCivil(p[0], p[1], p[2]) * 86400000L - 28800000L
}
