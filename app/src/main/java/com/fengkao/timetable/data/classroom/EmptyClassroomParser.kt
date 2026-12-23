package com.fengkao.timetable.data.classroom

import com.fengkao.timetable.data.nishi.NishiDomain
import com.fengkao.timetable.data.nishi.NishiRollout
import com.fengkao.timetable.generated.classroom.BuildingClassroomGroup as GenBuildingClassroomGroup
import com.fengkao.timetable.generated.classroom.BuildingOption as GenBuildingOption
import com.fengkao.timetable.generated.classroom.CampusOption as GenCampusOption
import com.fengkao.timetable.generated.classroom.EmptyClassroomItem as GenEmptyClassroomItem
import com.fengkao.timetable.generated.classroom.EmptyClassroomMeta as GenEmptyClassroomMeta
import com.fengkao.timetable.generated.classroom.groupByBuilding as genGroupByBuilding
import com.fengkao.timetable.generated.classroom.groupRoomsByFloor as genGroupRoomsByFloor
import com.fengkao.timetable.generated.classroom.parseClassrooms as genParseClassrooms
import com.fengkao.timetable.generated.classroom.parseMeta as genParseMeta
import org.json.JSONObject

/**
 * 空教室接口 JSON 的纯解析/分组函数，不依赖 Android 框架，便于单元测试。
 */
object EmptyClassroomParser {

    fun parseMeta(xqjcJson: String?, qtlbJson: String?): EmptyClassroomMeta =
        NishiRollout.execute(
            domain = NishiDomain.CLASSROOM,
            native = { parseMetaNative(xqjcJson, qtlbJson) },
            generated = { genParseMeta(xqjcJson, qtlbJson).toNative() },
        )

    private fun parseMetaNative(xqjcJson: String?, qtlbJson: String?): EmptyClassroomMeta {
        val buildings = parseBuildings(xqjcJson)
        val qtlb = qtlbJson
            ?.takeIf { it.isNotBlank() }
            ?.let { raw -> runCatching { JSONObject(raw) }.getOrNull() }
        val currentWeek = qtlb?.let { intOrNull(it, "DQZC") }
        val currentDayOfWeek = qtlb?.let { intOrNull(it, "DQXQ") }
        val totalWeeks = qtlb
            ?.optJSONArray("nxqzcList")
            ?.length()
            ?.takeIf { it > 0 }
        return EmptyClassroomMeta(
            campuses = CampusOption.DEFAULTS,
            buildings = buildings,
            currentWeek = currentWeek,
            currentDayOfWeek = currentDayOfWeek,
            totalWeeks = totalWeeks,
        )
    }

    fun parseClassrooms(kxcdlbJson: String): List<EmptyClassroomItem> =
        NishiRollout.execute(
            domain = NishiDomain.CLASSROOM,
            native = { parseClassroomsNative(kxcdlbJson) },
            generated = { genParseClassrooms(kxcdlbJson).map { it.toNative() } },
        )

    private fun parseClassroomsNative(kxcdlbJson: String): List<EmptyClassroomItem> {
        val root = runCatching { JSONObject(kxcdlbJson) }.getOrNull() ?: return emptyList()
        val items = root.optJSONArray("items") ?: return emptyList()
        return buildList {
            for (i in 0 until items.length()) {
                val o = items.optJSONObject(i) ?: continue
                val item = runCatching { parseItem(o) }.getOrNull() ?: continue
                add(item)
            }
        }
    }

    fun groupByBuilding(
        items: List<EmptyClassroomItem>,
        campusId: String = "",
        regularOnly: Boolean = true,
        searchQuery: String = "",
    ): List<BuildingClassroomGroup> =
        NishiRollout.execute(
            domain = NishiDomain.CLASSROOM,
            native = { groupByBuildingNative(items, campusId, regularOnly, searchQuery) },
            generated = {
                genGroupByBuilding(
                    items = items.map { it.toGen() },
                    campusId = campusId,
                    regularOnly = regularOnly,
                    searchQuery = searchQuery,
                ).map { it.toNative() }
            },
        )

    private fun groupByBuildingNative(
        items: List<EmptyClassroomItem>,
        campusId: String,
        regularOnly: Boolean,
        searchQuery: String,
    ): List<BuildingClassroomGroup> {
        val query = searchQuery.trim()
        val filtered = items.filter { item ->
            (campusId.isBlank() || item.campusId == campusId) &&
                (!regularOnly || item.isRegularClassroom) &&
                (
                    query.isEmpty() ||
                        item.name.contains(query, ignoreCase = true) ||
                        item.code.contains(query, ignoreCase = true) ||
                        item.buildingName.contains(query, ignoreCase = true) ||
                        item.displayBuildingName.contains(query, ignoreCase = true) ||
                        item.category.contains(query, ignoreCase = true)
                    )
        }
        val grouped = filtered.groupBy { item ->
            item.campusId to item.buildingCode.ifBlank { item.buildingName }
        }
        return grouped.map { (key, rooms) ->
            val first = rooms.first()
            BuildingClassroomGroup(
                buildingCode = key.second,
                officialName = first.buildingName,
                displayName = first.displayBuildingName,
                campusId = first.campusId,
                campusName = first.campusName,
                rooms = rooms.sortedWith(ROOM_ORDER),
            )
        }.sortedWith(
            compareByDescending<BuildingClassroomGroup> { it.freeCount }
                .thenBy { it.displayName }
        )
    }

    fun groupRoomsByFloor(rooms: List<EmptyClassroomItem>): List<Pair<String, List<EmptyClassroomItem>>> =
        NishiRollout.execute(
            domain = NishiDomain.CLASSROOM,
            native = { groupRoomsByFloorNative(rooms) },
            generated = {
                genGroupRoomsByFloor(rooms.map { it.toGen() }).map { group ->
                    group.label to group.rooms.map { it.toNative() }
                }
            },
        )

    private fun groupRoomsByFloorNative(rooms: List<EmptyClassroomItem>): List<Pair<String, List<EmptyClassroomItem>>> {
        val grouped = LinkedHashMap<String, MutableList<EmptyClassroomItem>>()
        for (room in rooms) {
            val label = floorLabel(room.floor)
            grouped.getOrPut(label) { mutableListOf() }.add(room)
        }
        return grouped.map { (label, list) ->
            label to list.sortedWith(compareBy(::naturalCompare) { it.name })
        }.sortedWith(
            compareBy<Pair<String, List<EmptyClassroomItem>>> { floorSortValue(it.first) }
                .thenBy { it.first }
        )
    }

    private fun GenCampusOption.toNative(): CampusOption = CampusOption(id, name)

    private fun GenBuildingOption.toNative(): BuildingOption = BuildingOption(code, name, campusId, displayName)

    private fun GenEmptyClassroomItem.toNative(): EmptyClassroomItem = EmptyClassroomItem(
        id = id,
        code = code,
        name = name,
        buildingCode = buildingCode,
        buildingName = buildingName,
        campusId = campusId,
        campusName = campusName,
        category = category,
        seats = seats,
        floor = floor,
        borrowable = borrowable,
    )

    private fun EmptyClassroomItem.toGen(): GenEmptyClassroomItem = GenEmptyClassroomItem(
        id = id,
        code = code,
        name = name,
        buildingCode = buildingCode,
        buildingName = buildingName,
        campusId = campusId,
        campusName = campusName,
        category = category,
        seats = seats,
        floor = floor,
        borrowable = borrowable,
    )

    private fun GenBuildingClassroomGroup.toNative(): BuildingClassroomGroup = BuildingClassroomGroup(
        buildingCode = buildingCode,
        officialName = officialName,
        displayName = displayName,
        campusId = campusId,
        campusName = campusName,
        rooms = rooms.map { it.toNative() },
    )

    private fun GenEmptyClassroomMeta.toNative(): EmptyClassroomMeta = EmptyClassroomMeta(
        campuses = campuses.map { it.toNative() },
        buildings = buildings.map { it.toNative() },
        currentWeek = currentWeek,
        currentDayOfWeek = currentDayOfWeek,
        totalWeeks = totalWeeks,
    )

    private fun parseBuildings(xqjcJson: String?): List<BuildingOption> {
        val raw = xqjcJson?.takeIf { it.isNotBlank() } ?: return emptyList()
        val root = runCatching { JSONObject(raw) }.getOrNull() ?: return emptyList()
        val list = root.optJSONArray("lhList") ?: return emptyList()
        val seen = LinkedHashMap<String, BuildingOption>()
        for (i in 0 until list.length()) {
            val o = list.optJSONObject(i) ?: continue
            val code = text(o, "JXLDM")
            if (code.isEmpty() || code in seen) continue
            val name = text(o, "JXLMC")
            val campusId = text(o, "XQH_ID")
            seen[code] = BuildingOption(
                code = code,
                name = name,
                campusId = campusId,
                displayName = friendlyBuildingName(code, name),
            )
        }
        return seen.values.toList()
    }

    private fun parseItem(o: JSONObject): EmptyClassroomItem? {
        val id = text(o, "cd_id")
        val code = text(o, "cdbh")
        val name = text(o, "cdmc")
        if (id.isEmpty() && code.isEmpty() && name.isEmpty()) return null
        val campusId = text(o, "xqh_id")
        val rawCampusName = text(o, "xqmc")
        val campusName = rawCampusName.ifBlank {
            when (campusId) {
                "1" -> "西校区"
                "2" -> "东校区"
                else -> ""
            }
        }
        return EmptyClassroomItem(
            id = id,
            code = code,
            name = name,
            buildingCode = text(o, "lh"),
            buildingName = text(o, "jxlmc"),
            campusId = campusId,
            campusName = campusName,
            category = text(o, "cdlbmc"),
            seats = intOrZero(o, "zws"),
            floor = text(o, "lch"),
            borrowable = text(o, "sfkjy") == "是",
        )
    }

    private fun text(o: JSONObject, key: String): String {
        if (!o.has(key) || o.isNull(key)) return ""
        val value = o.opt(key) ?: return ""
        if (value == JSONObject.NULL) return ""
        return value.toString().trim().let { if (it == "null") "" else it }
    }

    private fun intOrZero(o: JSONObject, key: String): Int {
        if (!o.has(key) || o.isNull(key)) return 0
        val value = o.opt(key) ?: return 0
        return when (value) {
            is Number -> value.toInt()
            else -> value.toString().trim().let { raw ->
                raw.toIntOrNull() ?: raw.toDoubleOrNull()?.toInt() ?: 0
            }
        }
    }

    private fun intOrNull(o: JSONObject, key: String): Int? {
        if (!o.has(key) || o.isNull(key)) return null
        val value = o.opt(key) ?: return null
        return when (value) {
            is Number -> value.toInt()
            else -> value.toString().trim().let { raw ->
                raw.toIntOrNull() ?: raw.toDoubleOrNull()?.toInt()
            }
        }
    }

    private fun floorNumber(floor: String): Int? {
        val trimmed = floor.trim()
        if (trimmed.isEmpty()) return null
        return trimmed.toIntOrNull()
            ?: Regex("-?\\d+").find(trimmed)?.value?.toIntOrNull()
    }

    private fun floorLabel(floor: String): String {
        val number = floorNumber(floor) ?: return OTHER_FLOOR_LABEL
        return "$number 楼"
    }

    private fun floorSortValue(label: String): Int {
        if (label == OTHER_FLOOR_LABEL) return Int.MAX_VALUE
        return floorNumber(label) ?: Int.MAX_VALUE
    }

    private val ROOM_ORDER: Comparator<EmptyClassroomItem> =
        compareBy<EmptyClassroomItem> { floorNumber(it.floor) ?: Int.MAX_VALUE }
            .thenBy(::naturalCompare) { it.name }

    /** 自然排序：数字段按数值比较（B2 排在 B10 前面），其余按不区分大小写的字符比较。 */
    private fun naturalCompare(a: String, b: String): Int {
        var i = 0
        var j = 0
        while (i < a.length && j < b.length) {
            val ca = a[i]
            val cb = b[j]
            if (ca.isDigit() && cb.isDigit()) {
                var si = i
                while (si < a.length && a[si].isDigit()) si++
                var sj = j
                while (sj < b.length && b[sj].isDigit()) sj++
                val na = a.substring(i, si).trimStart('0')
                val nb = b.substring(j, sj).trimStart('0')
                if (na.length != nb.length) return na.length - nb.length
                val cmp = na.compareTo(nb)
                if (cmp != 0) return cmp
                i = si
                j = sj
            } else {
                val cmp = ca.lowercaseChar().compareTo(cb.lowercaseChar())
                if (cmp != 0) return cmp
                i++
                j++
            }
        }
        return (a.length - i) - (b.length - j)
    }

    private const val OTHER_FLOOR_LABEL = "其他楼层"
}
