package com.fengkao.timetable.ui.grades

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudDownload
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.TermSpec
import com.fengkao.timetable.data.grades.GradeRecord
import com.fengkao.timetable.data.grades.GradeSnapshot
import com.fengkao.timetable.ui.theme.BrandGreen
import com.fengkao.timetable.ui.theme.BrandGreenSoft
import com.fengkao.timetable.ui.theme.CampusCard
import com.fengkao.timetable.ui.theme.CampusCardEdge
import com.fengkao.timetable.ui.theme.CampusHighlightInk
import com.fengkao.timetable.ui.theme.CampusHighlightMuted
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkMid
import com.fengkao.timetable.ui.theme.IsDark
import com.fengkao.timetable.ui.theme.campusHighlight
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GradesScreen(
    state: GradeUiState,
    onSelectTerm: (TermSpec) -> Unit,
    onRefresh: (TermSpec) -> Unit,
    onImport: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val terms = remember(state.snapshots.keys, state.selectedTerm) {
        (recentTerms(state.selectedTerm) + state.snapshots.keys)
            .distinct()
            .sortedByDescending(TermSpec::rank)
    }
    val snapshot = state.snapshot

    Box(modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
        PullToRefreshBox(
            isRefreshing = state.busy,
            onRefresh = { onRefresh(state.selectedTerm) },
            modifier = Modifier.widthIn(max = 680.dp).fillMaxSize(),
        ) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 8.dp, bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                item { GradesHeader(state, snapshot, onRefresh) }
                item {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(terms, key = { "${it.xnm}_${it.term}" }) { term ->
                            FilterChip(
                                selected = term == state.selectedTerm,
                                onClick = { onSelectTerm(term) },
                                label = { Text(shortTermLabel(term)) },
                                colors = FilterChipDefaults.filterChipColors(
                                    containerColor = CampusCard,
                                    labelColor = InkMid,
                                    selectedContainerColor = BrandGreenSoft,
                                    selectedLabelColor = gradeAccent,
                                ),
                            )
                        }
                    }
                }
                state.message?.let { message ->
                    item {
                        Text(
                            message,
                            color = if (state.error) MaterialTheme.colorScheme.error else InkMid,
                            fontSize = 12.sp,
                            modifier = Modifier.padding(vertical = 2.dp),
                        )
                    }
                }
                snapshot?.let { current -> item { GradeSummary(current) } }
                if (snapshot != null && snapshot.records.isNotEmpty()) {
                    item {
                        Text(
                            "课程成绩",
                            color = InkDark,
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(top = 6.dp).semantics { heading() },
                        )
                    }
                    itemsIndexed(snapshot.records, key = { index, record ->
                        "${record.courseId.ifBlank { record.title }}_${record.gradeNature}_$index"
                    }) { _, record ->
                        GradeRow(record)
                    }
                    item {
                        Text(
                            snapshot.mixedEstimate()?.let { estimate ->
                                "上方绩点只含教务已公布的值。按百分制补估缺失项后约为 %.2f，仅供参考。".format(estimate)
                            } ?: if (snapshot.usedFallbackGradePoint) {
                                "教务未提供完整绩点，当前按（百分制成绩 − 50）÷ 10 回算；60 分为 1.0，低于 60 分为 0。等级制成绩不回算。"
                            } else {
                                "均分按课程学分加权；绩点优先采用教务官方值，缺失值不参与统计。"
                            },
                            color = InkMid,
                            fontSize = 12.sp,
                            lineHeight = 18.sp,
                        )
                    }
                } else if (!state.busy) {
                    item { EmptyGrades(state, snapshot, onImport) }
                }
            }
        }
    }
}

private val gradeAccent: Color get() = if (IsDark) Color(0xFFA8CFFF) else BrandGreen

@Composable
private fun GradesHeader(
    state: GradeUiState,
    snapshot: GradeSnapshot?,
    onRefresh: (TermSpec) -> Unit,
) {
    Row(
        Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                state.selectedTerm.label,
                color = InkDark,
                fontSize = 19.sp,
                lineHeight = 26.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.semantics { heading() },
            )
            val status = when {
                state.busy -> "正在读取教务成绩…"
                snapshot == null -> "尚未读取这个学期"
                state.offline -> "${snapshot.totalCount()} 门课 · 本地缓存"
                else -> "${snapshot.totalCount()} 门课 · 更新于 ${formatUpdateTime(snapshot.fetchedAt)}"
            }
            Text(status, color = InkMid, fontSize = 13.sp)
        }
        IconButton(onClick = { onRefresh(state.selectedTerm) }, enabled = !state.busy) {
            if (state.busy) {
                CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = gradeAccent)
            } else {
                Icon(Icons.Outlined.Refresh, "刷新成绩", tint = gradeAccent)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun GradeSummary(snapshot: GradeSnapshot) {
    val metrics = remember(snapshot) {
        listOf(
            "加权均分" to (snapshot.weightedAverage()?.let { "%.2f".format(it) } ?: "—"),
            "平均绩点" to (snapshot.gpa()?.let { "%.2f".format(it) } ?: "—"),
            "总学分" to "%.1f".format(snapshot.totalCredits()),
            "通过" to "${snapshot.passedCount()}/${snapshot.totalCount()}",
        )
    }
    Surface(shape = RoundedCornerShape(25.dp), modifier = Modifier.fillMaxWidth()) {
        BoxWithConstraints(Modifier.background(campusHighlight()).padding(16.dp)) {
            val fontScale = LocalDensity.current.fontScale
            val columns = when {
                maxWidth < 220.dp || fontScale >= 1.6f -> 1
                maxWidth >= 480.dp && fontScale <= 1.2f -> 4
                else -> 2
            }
            FlowRow(
                Modifier.fillMaxWidth(),
                maxItemsInEachRow = columns,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                metrics.forEach { (label, value) ->
                    Column(
                        Modifier.weight(1f)
                            .background(CampusHighlightInk.copy(alpha = 0.07f), RoundedCornerShape(12.dp))
                            .padding(horizontal = 12.dp, vertical = 9.dp),
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        Text(label, color = CampusHighlightMuted, fontSize = 13.sp)
                        Text(value, color = CampusHighlightInk, fontSize = 24.sp, lineHeight = 30.sp, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}

@Composable
private fun EmptyGrades(state: GradeUiState, snapshot: GradeSnapshot?, onImport: () -> Unit) {
    Surface(
        color = CampusCard,
        shape = RoundedCornerShape(20.dp),
        border = BorderStroke(1.dp, CampusCardEdge),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(
                if (state.offline && snapshot == null) "暂无本地成绩缓存" else "本学期暂无成绩",
                color = InkDark,
                fontSize = 18.sp,
                fontWeight = FontWeight.Bold,
            )
            Text(
                if (snapshot != null) "成绩公布后，可以点右上角刷新。"
                else "登录教务系统后可读取成绩，也可以通过网页登录导入。",
                color = InkMid,
                fontSize = 14.sp,
                lineHeight = 21.sp,
            )
            OutlinedButton(
                onClick = onImport,
                modifier = Modifier.fillMaxWidth(),
                border = BorderStroke(1.dp, CampusCardEdge),
            ) {
                Icon(Icons.Outlined.CloudDownload, null, Modifier.size(18.dp), tint = gradeAccent)
                Spacer(Modifier.width(8.dp))
                Text("使用教务网页登录读取", color = gradeAccent)
            }
        }
    }
}

@Composable
private fun GradeRow(record: GradeRecord) {
    val accent = scoreColor(record)
    val details = listOfNotNull(
        record.nature.ifBlank { record.category }.takeIf(String::isNotBlank),
        record.credit.takeIf { it > 0 }?.let { "%.1f 学分".format(it) },
        record.gradePoint?.let { "绩点 %.2f".format(it) },
        record.teacher.takeIf(String::isNotBlank),
    ).joinToString(" · ")
    Surface(
        color = CampusCard,
        shape = RoundedCornerShape(18.dp),
        border = BorderStroke(1.dp, CampusCardEdge),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(record.title, color = InkDark, fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold)
                if (details.isNotBlank()) Text(details, color = InkMid, fontSize = 13.sp)
                if (record.gradeNature.isNotBlank()) {
                    Text(record.gradeNature, color = InkMid, fontSize = 12.sp)
                }
            }
            Text(
                record.grade.ifBlank { "未公布" },
                Modifier.widthIn(max = 108.dp)
                    .background(accent.copy(alpha = 0.10f), RoundedCornerShape(12.dp))
                    .padding(horizontal = 10.dp, vertical = 6.dp),
                color = accent,
                fontSize = 18.sp,
                lineHeight = 23.sp,
                fontWeight = FontWeight.Bold,
            )
        }
    }
}

private fun scoreColor(record: GradeRecord): Color {
    val score = record.score
    val grade = record.grade
    val warning = if (IsDark) Color(0xFFFFCF83) else Color(0xFF82540D)
    val failure = if (IsDark) Color(0xFFFFA6A6) else Color(0xFFA82E32)
    return when {
        score != null && score < 60 -> failure
        score != null && score < 85 -> warning
        score != null -> gradeAccent
        grade.contains("不及格") || grade.contains("不通过") -> failure
        grade.contains("优秀") || grade.contains("良好") -> gradeAccent
        grade.contains("及格") || grade.contains("通过") -> warning
        else -> InkMid
    }
}

private fun recentTerms(selected: TermSpec): List<TermSpec> {
    val latest = listOf(TermCalculator.autoTerm(), selected).maxBy(TermSpec::rank)
    return (0 until 10).map { offset ->
        val rank = latest.rank - offset
        TermSpec((rank - 1) / 3, (rank - 1) % 3 + 1)
    }
}

private fun shortTermLabel(term: TermSpec): String {
    val start = String.format("%02d", term.xnm % 100)
    val end = String.format("%02d", (term.xnm + 1) % 100)
    return if (term.term == 3) "$start-$end 夏季" else "$start-$end 第${term.term}学期"
}

private fun formatUpdateTime(timestamp: Long): String =
    if (timestamp <= 0L) "--"
    else runCatching {
        DateTimeFormatter.ofPattern("MM-dd HH:mm")
            .withZone(ZoneId.systemDefault())
            .format(Instant.ofEpochMilli(timestamp))
    }.getOrDefault("--")
