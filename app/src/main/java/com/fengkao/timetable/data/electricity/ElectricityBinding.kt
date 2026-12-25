package com.fengkao.timetable.data.electricity

import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import kotlin.math.roundToInt

data class ElectricityArea(
    val id: Int,
    val name: String,
    val command: String = DEFAULT_ELECTRICITY_COMMAND,
    val roomVerify: String = "",
)

data class ElectricityZoneBuilding(
    val zone: ElectricityArea,
    val building: ElectricityArea,
) {
    val displayLabel: String
        get() {
            val hint = ElectricityBuildingSearch.aliasHint(zone.name, building.name)
            val base = if (building.name.contains(zone.name)) building.name else "${zone.name} · ${building.name}"
            return if (hint != null) "$base（$hint）" else base
        }
}

data class ElectricityAccountRoom(
    val zoneId: Int?,
    val buildId: Int?,
    val floorId: Int?,
    val roomNum: Int,
    val roomName: String,
    val roomVerify: String = "",
    val command: String = DEFAULT_ELECTRICITY_COMMAND,
)

sealed interface ElectricityBindOutcome {
    data class Success(val roomName: String) : ElectricityBindOutcome
    data class Failed(val message: String) : ElectricityBindOutcome
    data object Unavailable : ElectricityBindOutcome
}

object ElectricityBindingParser {
    private val areaArrayKeys = listOf("data", "list", "zonelist", "buildlist", "floorlist", "roomnumlist", "rows")
    private val areaIdKeys = listOf("id", "value", "zoneid", "buildid", "floorid", "roomnum", "room_num")
    private val areaNameKeys = listOf("name", "label", "zonename", "buildname", "floorname", "roomname", "roomfullname")

    fun parseAreas(
        raw: String,
        command: String = DEFAULT_ELECTRICITY_COMMAND,
    ): List<ElectricityArea> {
        val root = unwrap(raw) ?: return emptyList()
        val array = areaArrayKeys.firstNotNullOfOrNull { root.optJSONArray(it) } ?: return emptyList()
        val result = ArrayList<ElectricityArea>(array.length())
        for (i in 0 until array.length()) {
            val item = array.optJSONObject(i) ?: continue
            val id = areaIdKeys.firstNotNullOfOrNull { int(item, it) } ?: continue
            val name = areaNameKeys.firstNotNullOfOrNull { key -> text(item, key).takeIf { it.isNotBlank() } }
                ?: id.toString()
            val verify = text(item, "roomverify")
            result += ElectricityArea(id = id, name = name, command = command, roomVerify = verify)
        }
        return result
    }

    fun parseBind(raw: String): ElectricityBindOutcome {
        val root = unwrap(raw) ?: return ElectricityBindOutcome.Unavailable
        val codes = listOf("result", "code_").filter { root.has(it) }
            .map { text(root, it).toIntOrNull() ?: return ElectricityBindOutcome.Unavailable }
        if (codes.isEmpty()) return ElectricityBindOutcome.Unavailable
        val message = text(root, "message").ifBlank { text(root, "msg").ifBlank { text(root, "message_") } }
        if (codes.any { it != 0 }) {
            return ElectricityBindOutcome.Failed(message.ifBlank { "绑定失败，请检查房间信息" })
        }
        if (text(root, "result_").equals("false", ignoreCase = true)) {
            return ElectricityBindOutcome.Failed(message.ifBlank { "绑定失败，请检查房间信息" })
        }
        val roomName = text(root, "roomfullname").ifBlank {
            root.optJSONArray("roomlist")?.optJSONObject(0)?.let { text(it, "roomfullname") }.orEmpty()
        }
        return ElectricityBindOutcome.Success(roomName.ifBlank { "房间" })
    }

    fun parseRoomByAccount(
        raw: String,
        command: String = DEFAULT_ELECTRICITY_COMMAND,
    ): ElectricityArea? = parseAccountRoom(raw, command)?.let {
        ElectricityArea(id = it.roomNum, name = it.roomName, command = it.command, roomVerify = it.roomVerify)
    }

    fun parseAccountRoom(
        raw: String,
        command: String = DEFAULT_ELECTRICITY_COMMAND,
    ): ElectricityAccountRoom? {
        val root = unwrap(raw) ?: return null
        val code = int(root, "result") ?: int(root, "code_")
        if (code != null && code != 0) return null
        val data = root.optJSONObject("data")
            ?: root.optJSONArray("data")?.optJSONObject(0)
            ?: root.optJSONArray("roomlist")?.optJSONObject(0)
            ?: root
        val roomNum = int(data, "room_num") ?: int(data, "roomnum") ?: int(data, "id") ?: return null
        val verify = text(data, "roomverify")
        val name = text(data, "roomfullname")
            .ifBlank { text(data, "name") }
            .ifBlank { text(data, "roomnum") }
            .ifBlank { text(data, "room_num") }
        if (name.isBlank()) return null
        return ElectricityAccountRoom(
            zoneId = int(data, "zoneid") ?: int(data, "zone_id"),
            buildId = int(data, "buildid") ?: int(data, "build_id"),
            floorId = int(data, "floorid") ?: int(data, "floor_id"),
            roomNum = roomNum,
            roomName = name,
            roomVerify = verify,
            command = command,
        )
    }

    private fun unwrap(raw: String): JSONObject? {
        var current: Any? = try {
            JSONTokener(raw).nextValue()
        } catch (_: Exception) {
            return null
        }
        repeat(3) {
            when (val value = current) {
                is String -> current = try {
                    JSONTokener(value).nextValue()
                } catch (_: Exception) {
                    return null
                }
                is JSONObject -> {
                    val body = value.opt("body")
                    if (body is String && body.isNotBlank()) {
                        current = try {
                            JSONTokener(body).nextValue()
                        } catch (_: Exception) {
                            return null
                        }
                    } else if (body is JSONObject) {
                        current = body
                    } else if (body is JSONArray) {
                        return JSONObject().put("data", body)
                    } else {
                        return value
                    }
                }
                is JSONArray -> return JSONObject().put("data", value)
                else -> return null
            }
        }
        return current as? JSONObject
    }

    private fun text(value: JSONObject, key: String): String {
        val raw = value.opt(key)
        if (raw == null || raw == JSONObject.NULL) return ""
        return raw.toString().trim().takeUnless { it == "null" }.orEmpty()
    }

    private fun int(value: JSONObject, key: String): Int? = when (val raw = value.opt(key)) {
        is Number -> raw.toDouble().takeIf { it.isFinite() }?.roundToInt()
        is String -> {
            val cleaned = raw.trim()
            cleaned.toIntOrNull() ?: cleaned.toDoubleOrNull()?.takeIf { it.isFinite() }?.roundToInt()
        }
        null -> null
        else -> null
    }
}

/**
 * 宿舍楼别名与编号归一化检索 + WMXY `roomverify` 候选拼接：
 * - 支持汉字数字与阿拉伯数字互转（如「西区三号楼」↔「西校区3号楼」「3#」「怡馨公寓3号楼」）
 * - 识别郑州师范学院西校区公寓群（怡馨公寓 1–3 号楼，其中西区三号楼 1–3 层男生、4–6 层女生）
 */
object ElectricityBuildingSearch {
    private val chineseDigits = mapOf(
        '零' to '0', '〇' to '0',
        '一' to '1', '壹' to '1',
        '二' to '2', '两' to '2', '贰' to '2',
        '三' to '3', '叁' to '3',
        '四' to '4', '肆' to '4',
        '五' to '5', '伍' to '5',
        '六' to '6', '陆' to '6',
        '七' to '7', '柒' to '7',
        '八' to '8', '捌' to '8',
        '九' to '9', '玖' to '9',
    )
    private val sepRegex = Regex("[\\s_\\-·()（）]+")
    private val ordinalPrefixRegex = Regex("第(?=\\d)")
    private val buildingSuffixRegex = Regex("(\\d+)(?:号楼|号栋|号|栋|楼|#)+")
    private val tensOnesRegex = Regex("([二三四五六七八九])十([一二三四五六七八九])")
    private val tensRegex = Regex("([二三四五六七八九])十")
    private val teenRegex = Regex("十([一二三四五六七八九])")
    private val tokenRegex = Regex("\\d+#?|[^\\s]+")
    private val bldg3Regex = Regex("(^|\\D)3(#|$)")

    fun normalize(text: String): String {
        if (text.isBlank()) return ""
        var s = replaceChineseNumbers(text.lowercase())
        s = s.replace("校区", "区")
            .replace("学生公寓", "")
            .replace("公寓楼", "")
            .replace("宿舍楼", "")
            .replace("公寓", "")
            .replace("宿舍", "")
            .replace(sepRegex, "")
            .replace(ordinalPrefixRegex, "")
            .replace(buildingSuffixRegex, "$1#")
        return s
    }

    private fun replaceChineseNumbers(input: String): String {
        val teenReplaced = input
            .replace(tensOnesRegex) {
                "${chineseDigits[it.groupValues[1][0]]}${chineseDigits[it.groupValues[2][0]]}"
            }
            .replace(tensRegex) { "${chineseDigits[it.groupValues[1][0]]}0" }
            .replace(teenRegex) { "1${chineseDigits[it.groupValues[1][0]]}" }
            .replace("十", "10")
        return buildString(teenReplaced.length) {
            for (ch in teenReplaced) append(chineseDigits[ch] ?: ch)
        }
    }

    fun matches(query: String, zoneName: String, buildName: String): Boolean {
        val q = normalize(query)
        if (q.isEmpty()) return true
        val combined = normalize("$zoneName $buildName")
        if (combined.contains(q)) return true
        // 郑州师范学院西校区宿舍常登记为「怡馨公寓1-3号楼」或「西苑」，支持用「西区三号楼」直接搜出
        val expanded = buildString {
            append(combined)
            if (zoneName.contains("怡馨") || buildName.contains("怡馨") ||
                zoneName.contains("西") || buildName.contains("西")
            ) {
                append("西区怡馨")
            }
            if (zoneName.contains("尚德") || buildName.contains("尚德") ||
                zoneName.contains("东") || buildName.contains("东")
            ) {
                append("东区尚德")
            }
        }
        if (expanded.contains(q)) return true
        // 拆分关键词（如「西区」+「3#」）全部命中即匹配；数字令牌要求前一位非数字，避免 3# 误匹配 13#
        val tokens = extractTokens(q)
        return tokens.isNotEmpty() && tokens.all { token ->
            if (token.first().isDigit()) {
                Regex("(?<!\\d)${Regex.escape(token)}").containsMatchIn(expanded)
            } else {
                expanded.contains(token)
            }
        }
    }

    private fun extractTokens(normalizedQuery: String): List<String> {
        val tokens = mutableListOf<String>()
        var rest = normalizedQuery
        for (campus in listOf("西区", "东区", "北区", "南区", "怡馨", "尚德")) {
            if (rest.contains(campus)) {
                tokens += campus
                rest = rest.replace(campus, " ")
            }
        }
        tokenRegex.findAll(rest).forEach { m ->
            val v = m.value.trim()
            if (v.isNotEmpty()) tokens += v
        }
        return tokens
    }

    fun aliasHint(zoneName: String, buildName: String): String? {
        val norm = normalize("$zoneName $buildName")
        val isWest = zoneName.contains("西") || buildName.contains("西") ||
            zoneName.contains("怡馨") || buildName.contains("怡馨")
        val isBldg3 = bldg3Regex.containsMatchIn(norm)
        return when {
            isWest && isBldg3 -> "西区三号楼 · 1-3层男 / 4-6层女"
            (zoneName.contains("怡馨") || buildName.contains("怡馨")) && !zoneName.contains("西") && !buildName.contains("西") ->
                "西校区"
            else -> null
        }
    }

    fun isWestBuilding3(zoneName: String, buildName: String): Boolean =
        aliasHint(zoneName, buildName)?.startsWith("西区三号楼") == true

    /** 对齐 Mokusei-Hana/WMXY `SWAERoomVerify.candidates`：构造单房间查询的候选 roomverify。 */
    fun roomVerifyCandidates(
        zoneId: Int?,
        buildId: Int?,
        floorId: Int?,
        room: ElectricityArea,
        preferredVerify: String = "",
    ): List<String> {
        val values = LinkedHashSet<String>()
        if (preferredVerify.isNotBlank()) values += preferredVerify
        if (room.roomVerify.isNotBlank()) values += room.roomVerify
        if (zoneId != null && buildId != null && floorId != null) {
            val cleanedName = room.name.replace("房间", "").trim()
            val roomKeys = listOf(cleanedName, room.id.toString()).filter { it.isNotBlank() }.distinct()
            for (key in roomKeys) {
                values += "$zoneId-$buildId--$floorId-$key"
                values += "$zoneId-$buildId-$floorId-$key"
            }
        }
        return values.toList()
    }
}
