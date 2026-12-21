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
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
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
import com.fengkao.timetable.ui.theme.CampusHighlightInk
import com.fengkao.timetable.ui.theme.CampusHighlightMuted
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkMid
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import androidx.compose.material.icons.outlined.EmojiEvents
import androidx.compose.ui.text.style.TextAlign
import com.fengkao.timetable.ui.design.CardBorder
import com.fengkao.timetable.ui.design.HeroCard
import com.fengkao.timetable.ui.design.IconBadge
import com.fengkao.timetable.ui.design.SectionTitle
import com.fengkao.timetable.ui.design.SoftButton
import com.fengkao.timetable.ui.theme.Accent
import com.fengkao.timetable.ui.theme.Accents
import com.fengkao.timetable.ui.theme.AppShape
import com.fengkao.timetable.ui.theme.AppType
import com.fengkao.timetable.ui.theme.BrandInk
import com.fengkao.timetable.ui.theme.CardWhite
import com.fengkao.timetable.ui.theme.Hairline
import com.fengkao.timetable.ui.theme.InkGray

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
                contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 8.dp, bottom = 28.dp),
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
                                shape = AppShape.pill,
                                border = BorderStroke(1.dp, if (term == state.selectedTerm) Color.Transparent else Hairline),
                                colors = FilterChipDefaults.filterChipColors(
                                    containerColor = CardWhite,
                                    labelColor = InkMid,
                                    selectedContainerColor = BrandGreen,
                                    selectedLabelColor = Color.White,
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
                        SectionTitle("课程成绩", Modifier.padding(top = 8.dp))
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

private val gradeAccent: Color get() = BrandInk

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
                style = AppType.title2,
                modifier = Modifier.semantics { heading() },
            )
            val status = when {
                state.busy -> "正在读取教务成绩…"
                snapshot == null -> "尚未读取这个学期"
                state.offline -> "${snapshot.totalCount()} 门课 · 本地缓存"
                else -> "${snapshot.totalCount()} 门课 · 更新于 ${formatUpdateTime(snapshot.fetchedAt)}"
            }
            Text(status, color = InkGray, style = AppType.footnote)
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
    HeroCard(Modifier.fillMaxWidth(), contentPadding = PaddingValues(14.dp)) {
        BoxWithConstraints {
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
                            .background(CampusHighlightInk.copy(alpha = 0.12f), RoundedCornerShape(16.dp))
                            .padding(horizontal = 14.dp, vertical = 11.dp),
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        Text(label, color = CampusHighlightMuted, style = AppType.footnote)
                        Text(
                            value,
                            color = CampusHighlightInk,
                            style = AppType.title1.copy(fontSize = 26.sp, fontFeatureSettings = AppType.TabularNumbers),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun EmptyGrades(state: GradeUiState, snapshot: GradeSnapshot?, onImport: () -> Unit) {
    Surface(
        color = CardWhite,
        shape = AppShape.card,
        border = CardBorder,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            IconBadge(Icons.Outlined.EmojiEvents, Accents.Grades, size = 48.dp)
            Text(
                if (state.offline && snapshot == null) "暂无本地成绩缓存" else "本学期暂无成绩",
                color = InkDark,
                style = AppType.title3,
            )
            Text(
                if (snapshot != null) "成绩公布后，可以点右上角刷新。"
                else "登录教务系统后可读取成绩，也可以通过网页登录导入。",
                color = InkMid,
                fontSize = 14.sp,
                lineHeight = 21.sp,
            )
            SoftButton(
                "使用教务网页登录读取",
                onClick = onImport,
                modifier = Modifier.fillMaxWidth(),
                icon = Icons.Outlined.CloudDownload,
            )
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
        color = CardWhite,
        shape = AppShape.tile,
        border = CardBorder,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            Modifier.padding(start = 16.dp, end = 12.dp, top = 12.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(record.title, color = InkDark, style = AppType.headline)
                if (details.isNotBlank()) Text(details, color = InkGray, style = AppType.footnote)
                if (record.gradeNature.isNotBlank()) {
                    Text(record.gradeNature, color = InkGray, style = AppType.caption)
                }
            }
            Text(
                record.grade.ifBlank { "未公布" },
                Modifier.widthIn(min = 56.dp, max = 108.dp)
                    .background(accent.soft, AppShape.badge)
                    .padding(horizontal = 10.dp, vertical = 7.dp),
                color = accent.fg,
                style = AppType.title3.copy(fontWeight = FontWeight.Bold, fontFeatureSettings = AppType.TabularNumbers),
                textAlign = TextAlign.Center,
            )
        }
    }
}

/** 成绩胶囊的色相：不及格红、优良绿、其余用品牌蓝；没有成绩时是中性灰。 */
private fun scoreColor(record: GradeRecord): Accent {
    val score = record.score
    val grade = record.grade
    return when {
        score != null && score < 60 -> Accents.Danger
        score != null && score < 85 -> Accents.Brand
        score != null -> Accents.Grades
        grade.contains("不及格") || grade.contains("不通过") -> Accents.Danger
        grade.contains("优秀") || grade.contains("良好") -> Accents.Grades
        grade.contains("及格") || grade.contains("通过") -> Accents.Brand
        else -> Accents.Neutral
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
