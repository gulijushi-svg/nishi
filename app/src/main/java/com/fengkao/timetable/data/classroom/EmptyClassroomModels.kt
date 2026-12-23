package com.fengkao.timetable.data.classroom

/**
 * 空教室查询的数据模型（仅楼栋列表视图，不含地图/平面图坐标）。
 */
data class CampusOption(
    val id: String,
    val name: String,
) {
    companion object {
        val DEFAULTS: List<CampusOption> = listOf(
            CampusOption("1", "西校区"),
            CampusOption("2", "东校区"),
        )
    }
}

data class BuildingOption(
    val code: String,
    val name: String,
    val campusId: String,
    val displayName: String,
) {
    companion object {
        fun friendlyBuildingName(code: String, officialName: String): String =
            com.fengkao.timetable.data.classroom.friendlyBuildingName(code, officialName)
    }
}

/**
 * 把教务系统的楼栋数字/简写代码映射为师生熟悉的楼名，同时保留原始名称。
 */
fun friendlyBuildingName(code: String, officialName: String): String =
    friendlyBuildingNameImpl(code, officialName)

private fun friendlyBuildingNameImpl(code: String, officialName: String): String = when (code.trim().lowercase()) {
    "02a" -> "崇义楼"
    "04" -> "崇智楼"
    "05" -> "崇信楼"
    "08" -> "图书馆"
    "10" -> "10 号楼"
    "120" -> "西操场"
    "220" -> "东操场"
    else -> officialName.ifBlank { code }
}

data class EmptyClassroomItem(
    val id: String,
    val code: String,
    val name: String,
    val buildingCode: String,
    val buildingName: String,
    val campusId: String,
    val campusName: String,
    val category: String,
    val seats: Int,
    val floor: String,
    val borrowable: Boolean,
) {
    val isRegularClassroom: Boolean
        get() = category in REGULAR_CLASSROOM_CATEGORIES && !name.contains("会议室")

    val displayBuildingName: String
        get() = friendlyBuildingName(buildingCode, buildingName)

    companion object {
        val REGULAR_CLASSROOM_CATEGORIES: Set<String> = setOf(
            "单班教室",
            "合班教室",
            "投影仪",
            "阶梯教室",
            "多媒体教室",
            "普通教室",
        )
    }
}

data class BuildingClassroomGroup(
    val buildingCode: String,
    val officialName: String,
    val displayName: String,
    val campusId: String,
    val campusName: String,
    val rooms: List<EmptyClassroomItem>,
) {
    val totalSeats: Int get() = rooms.sumOf { it.seats }
    val freeCount: Int get() = rooms.size
}

data class EmptyClassroomMeta(
    val campuses: List<CampusOption>,
    val buildings: List<BuildingOption>,
    val currentWeek: Int?,
    val currentDayOfWeek: Int?,
    val totalWeeks: Int?,
)

data class EmptyClassroomQuery(
    val xnm: Int,
    val term: Int,
    val week: Int,
    val dayOfWeek: Int,
    val periods: Set<Int>,
    val campusId: String = "",
    val buildingCode: String = "",
) {
    /** 学期序号转正方 xqm：1 -> "3"，2 -> "12"，3 -> "16"。 */
    val xqm: String
        get() = when (term) {
            1 -> "3"
            2 -> "12"
            3 -> "16"
            else -> "3"
        }

    fun weekMask(): Long = if (week in 1..30) 1L shl (week - 1) else 1L

    fun periodMask(): Long = periods
        .filter { it in 1..16 }
        .fold(0L) { acc, p -> acc or (1L shl (p - 1)) }
        .takeIf { it != 0L }
        ?: 1L
}
