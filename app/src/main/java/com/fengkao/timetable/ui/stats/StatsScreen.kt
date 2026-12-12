package com.fengkao.timetable.ui.stats

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fengkao.timetable.data.model.StudentInfo
import com.fengkao.timetable.data.schedule.CourseResolver
import com.fengkao.timetable.ui.MainViewModel
import com.fengkao.timetable.ui.collectMainPageState
import com.fengkao.timetable.ui.theme.InkDark

/** 统计区：嵌入「发现」页（课程异动置顶之下），滚动与底栏留白由宿主页负责 */
@Composable
fun StatsContent(viewModel: MainViewModel) {
    val state = viewModel.collectMainPageState()
    val schedule = state.schedule
    val courses = remember(schedule, state.settings.customCourses, state.settings.hiddenCourses) {
        CourseResolver.visible(schedule, state.settings)
    }
    val periods = remember(state.settings.periodTimesJson) { state.settings.periodTimes() }
    val bundle = remember(courses, state.week, state.settings.termWeeks, periods) {
        StatsCalculator.compute(courses, state.week, state.settings.termWeeks, periods)
    }

    var showMetaSheet by remember { mutableStateOf(false) }
    var showBusyDialog by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxWidth()) {
        Text(
            "课表统计",
            fontSize = 20.sp,
            fontWeight = FontWeight.Bold,
            // 小节标题直接坐在页面背景上，深色模式跟随主题（卡片内文字仍用 Token 色）
            color = InkDark,
            modifier = Modifier.padding(horizontal = 20.dp),
        )
        Text(
            if (bundle.hasData) "第 ${bundle.week} 周 · 共 ${bundle.weekCourses.size} 门课" else "暂无课表数据",
            fontSize = 12.sp,
            color = TEXT_WEAK,
            modifier = Modifier.padding(horizontal = 20.dp).padding(top = 3.dp),
        )
        Spacer(Modifier.height(12.dp))

        when {
            schedule == null && courses.isEmpty() -> EmptyCard("尚未同步课表\n去「课程表」页登录并同步后查看统计")
            !bundle.hasData -> EmptyCard("本周没有课程\n切到有课的周次再来查看统计")
            else -> {
                val portrait = remember(courses, state.settings.courseMeta) {
                    StatsCalculator.typePortrait(courses, state.settings.courseMeta)
                }
                // 学费按教务专业名自动匹配收费标准（专业 / 班级 / 学院文本最长关键词匹配）
                val student = schedule?.student ?: StudentInfo()
                val tuitionInfo = remember(schedule) {
                    MajorFee.lookup(student.major, student.className, student.department)
                }
                val tuition = tuitionInfo?.second ?: state.settings.tuitionFee
                val progress = remember(courses, state.week, state.settings.termWeeks) {
                    StatsCalculator.semesterProgress(courses, state.week, state.settings.termWeeks)
                }
                // 两个趣味指数：统计范围跟随「显示周六/周日」设置
                val statDays = if (state.settings.showWeekend) 7 else 5
                val health = remember(courses, state.week, periods, statDays) {
                    StatsCalculator.healthIndex(
                        courses, state.week, periods, statDays,
                    )
                }
                val prison = remember(courses, state.week, periods, statDays) {
                    StatsCalculator.prisonIndex(
                        courses, state.week, periods, statDays,
                    )
                }
                val freeBlocks = remember(courses, state.week, periods, statDays, state.settings.busyBlocks) {
                    StatsCalculator.freeBlockAnalysis(
                        courses, state.week, periods, statDays,
                        state.settings.busyBlocks,
                    )
                }
                SemesterCard(progress, tuition)
                Spacer(Modifier.height(14.dp))
                TuitionCard(
                    daily = bundle.dailyLessons,
                    progress = progress,
                    tuition = tuition,
                )
                Spacer(Modifier.height(14.dp))
                PeriodProfileCard(bundle)
                Spacer(Modifier.height(14.dp))
                TypeCard(portrait) { showMetaSheet = true }
                Spacer(Modifier.height(14.dp))
                WeekDensityCard(bundle)
                Spacer(Modifier.height(14.dp))
                HealthIndexCard(health)
                Spacer(Modifier.height(14.dp))
                PrisonIndexCard(prison)
                Spacer(Modifier.height(14.dp))
                FreeTimeCard(
                    analysis = freeBlocks,
                    busyBlocks = state.settings.busyBlocks,
                    weekDays = statDays,
                    onAdd = { showBusyDialog = true },
                    onRemove = viewModel::removeBusyBlock,
                )
            }
        }

        Spacer(Modifier.height(80.dp))

        if (showBusyDialog) {
            BusyBlockDialog(
                weekDays = if (state.settings.showWeekend) 7 else 5,
                onConfirm = viewModel::addBusyBlock,
                onDismiss = { showBusyDialog = false },
            )
        }
        if (showMetaSheet && courses.isNotEmpty()) {
            MetaSheet(
                courses = courses,
                metaMap = state.settings.courseMeta,
                onSave = { name, meta -> viewModel.setCourseMeta(name, meta) },
                onDismiss = { showMetaSheet = false },
            )
        }
    }
}
