package com.fengkao.timetable.ui.classroom

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Apartment
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.Domain
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.MeetingRoom
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fengkao.timetable.data.classroom.BuildingClassroomGroup
import com.fengkao.timetable.data.classroom.EmptyClassroomItem
import com.fengkao.timetable.data.classroom.EmptyClassroomParser
import com.fengkao.timetable.data.model.PeriodTime
import com.fengkao.timetable.ui.navigation.LocalPageActive
import com.fengkao.timetable.ui.theme.BrandGreenSoft
import com.fengkao.timetable.ui.theme.BrandInk
import com.fengkao.timetable.ui.theme.CampusCard
import com.fengkao.timetable.ui.theme.CampusCardEdge
import com.fengkao.timetable.ui.theme.CardWhite
import com.fengkao.timetable.ui.theme.GlassControlColor
import com.fengkao.timetable.ui.theme.Hairline
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkGray
import com.fengkao.timetable.ui.theme.InkMid
import com.fengkao.timetable.ui.theme.OnBrandInk
import com.fengkao.timetable.ui.theme.SheetColor
import com.fengkao.timetable.ui.theme.bottomBarClearance
import com.fengkao.timetable.ui.theme.campusBackground
import java.text.NumberFormat
import java.util.Locale

private data class PeriodPreset(
    val label: String,
    val periods: Set<Int>,
)

private val PERIOD_PRESETS = listOf(
    PeriodPreset("1-2 节", setOf(1, 2)),
    PeriodPreset("3-4 节", setOf(3, 4)),
    PeriodPreset("5-6 节", setOf(5, 6)),
    PeriodPreset("7-8 节", setOf(7, 8)),
    PeriodPreset("9-10 节", setOf(9, 10)),
    PeriodPreset("11-13 节", setOf(11, 12, 13)),
)

private val WEEKDAY_SHORT = listOf("一", "二", "三", "四", "五", "六", "日")

private val CAMPUS_TABS = listOf(
    "" to "全部",
    "1" to "西校区",
    "2" to "东校区",
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EmptyClassroomScreen(
    onBack: (() -> Unit)? = null,
    onOpenLogin: () -> Unit = {},
    viewModel: EmptyClassroomViewModel = viewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    var showWeekPicker by rememberSaveable { mutableStateOf(false) }
    var showPeriodPicker by rememberSaveable { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        viewModel.enter()
    }

    val isDetailOpen = state.selectedBuildingKey != null && !state.needsLogin
    BackHandler(enabled = LocalPageActive.current && isDetailOpen) {
        viewModel.closeBuilding()
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(campusBackground())
            .statusBarsPadding(),
        contentAlignment = Alignment.TopCenter,
    ) {
        AnimatedContent(
            targetState = isDetailOpen,
            modifier = Modifier.widthIn(max = 640.dp).fillMaxSize(),
            transitionSpec = {
                if (targetState) {
                    (slideInHorizontally(tween(260, easing = FastOutSlowInEasing)) { it / 4 } +
                        fadeIn(tween(200))) togetherWith
                        (slideOutHorizontally(tween(260, easing = FastOutSlowInEasing)) { -it / 8 } +
                            fadeOut(tween(150)))
                } else {
                    (slideInHorizontally(tween(260, easing = FastOutSlowInEasing)) { -it / 8 } +
                        fadeIn(tween(200))) togetherWith
                        (slideOutHorizontally(tween(260, easing = FastOutSlowInEasing)) { it / 4 } +
                            fadeOut(tween(150)))
                }
            },
            label = "empty-classroom-level",
        ) { detail ->
            val selectedBuilding = state.selectedBuilding
            if (detail && selectedBuilding != null) {
                BuildingRoomsDetailContent(
                    state = state,
                    building = selectedBuilding,
                    onBack = viewModel::closeBuilding,
                    onRefresh = viewModel::refresh,
                    onToggleRegularOnly = { viewModel.setRegularOnly(!state.regularOnly) },
                    onClearSearch = { viewModel.setSearchQuery("") },
                )
            } else {
                BuildingListLevelContent(
                    state = state,
                    onBack = onBack,
                    onRefresh = viewModel::refresh,
                    onOpenWeekPicker = { showWeekPicker = true },
                    onSelectDay = viewModel::selectDayOfWeek,
                    onSelectPeriodPreset = viewModel::selectPeriodPreset,
                    onOpenPeriodPicker = { showPeriodPicker = true },
                    onSelectCampus = viewModel::selectCampus,
                    onToggleRegularOnly = { viewModel.setRegularOnly(!state.regularOnly) },
                    onSearchChange = viewModel::setSearchQuery,
                    onOpenBuilding = viewModel::openBuilding,
                    onOpenLogin = onOpenLogin,
                )
            }
        }
    }

    if (showWeekPicker) {
        WeekPickerBottomSheet(
            selectedWeek = state.week,
            currentAcademicWeek = state.currentAcademicWeek,
            totalWeeks = state.totalWeeks,
            onSelect = { week ->
                showWeekPicker = false
                viewModel.selectWeek(week)
            },
            onDismiss = { showWeekPicker = false },
        )
    }

    if (showPeriodPicker) {
        PeriodPickerBottomSheet(
            initialSelected = state.selectedPeriods,
            periodTimes = state.periodTimes,
            onConfirm = { periods ->
                showPeriodPicker = false
                viewModel.selectPeriodPreset(periods)
            },
            onDismiss = { showPeriodPicker = false },
        )
    }
}

@Composable
private fun BuildingListLevelContent(
    state: EmptyClassroomUiState,
    onBack: (() -> Unit)?,
    onRefresh: () -> Unit,
    onOpenWeekPicker: () -> Unit,
    onSelectDay: (Int) -> Unit,
    onSelectPeriodPreset: (Set<Int>) -> Unit,
    onOpenPeriodPicker: () -> Unit,
    onSelectCampus: (String) -> Unit,
    onToggleRegularOnly: () -> Unit,
    onSearchChange: (String) -> Unit,
    onOpenBuilding: (BuildingClassroomGroup) -> Unit,
    onOpenLogin: () -> Unit,
) {
    val buildings = remember(state.allItems, state.campusId, state.regularOnly, state.searchQuery) {
        state.buildings
    }
    val totalMatching = remember(buildings) { buildings.sumOf { it.freeCount } }
    val campusSections = remember(buildings, state.campusId) {
        if (state.campusId.isNotBlank()) {
            emptyList()
        } else {
            buildCampusSections(buildings)
        }
    }
    val timeSummary = remember(state.week, state.dayOfWeek, state.selectedPeriods) {
        "第 ${state.week} 周 · ${weekdayLabel(state.dayOfWeek)} · ${formatPeriodsSummary(state.selectedPeriods)}"
    }

    Column(Modifier.fillMaxSize()) {
        ClassroomTopBar(
            title = "空教室",
            subtitle = timeSummary,
            loading = state.loading,
            onBack = onBack,
            backContentDescription = "返回",
            onRefresh = onRefresh,
        )

        AnimatedVisibility(visible = state.loading && state.loadedOnce) {
            LinearProgressIndicator(
                modifier = Modifier.fillMaxWidth().height(2.dp),
                color = BrandInk,
                trackColor = BrandGreenSoft,
            )
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(
                start = 16.dp,
                end = 16.dp,
                top = 8.dp,
                bottom = bottomBarClearance(),
            ),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item(key = "filter_card") {
                FilterPanelCard(
                    state = state,
                    totalMatching = totalMatching,
                    onOpenWeekPicker = onOpenWeekPicker,
                    onSelectDay = onSelectDay,
                    onSelectPeriodPreset = onSelectPeriodPreset,
                    onOpenPeriodPicker = onOpenPeriodPicker,
                    onSelectCampus = onSelectCampus,
                    onToggleRegularOnly = onToggleRegularOnly,
                    onSearchChange = onSearchChange,
                )
            }

            when {
                state.needsLogin -> {
                    item(key = "state_login") {
                        LoginRequiredCard(
                            message = state.errorMessage,
                            onOpenLogin = onOpenLogin,
                            onRetry = onRefresh,
                        )
                    }
                }
                state.loading && !state.loadedOnce -> {
                    item(key = "state_loading") {
                        LoadingStateCard()
                    }
                }
                state.errorMessage != null && buildings.isEmpty() -> {
                    item(key = "state_error") {
                        ErrorStateCard(
                            message = state.errorMessage,
                            onRetry = onRefresh,
                        )
                    }
                }
                state.loadedOnce && !state.loading && buildings.isEmpty() -> {
                    item(key = "state_empty") {
                        EmptyResultCard(
                            state = state,
                            onShowAllVenues = { if (state.regularOnly) onToggleRegularOnly() },
                            onClearSearch = { onSearchChange("") },
                            onShowAllCampuses = { onSelectCampus("") },
                        )
                    }
                }
                else -> {
                    if (state.errorMessage != null) {
                        item(key = "inline_error") {
                            InlineNoticeBanner(
                                message = state.errorMessage,
                                onRetry = onRefresh,
                            )
                        }
                    }

                    if (state.campusId.isBlank() && campusSections.size > 1) {
                        campusSections.forEach { section ->
                            item(key = "campus_header_${section.campusId}") {
                                ListSectionHeader(
                                    title = section.campusName,
                                    trailing = "${section.buildings.size} 栋 · ${section.totalRooms} 间空闲",
                                )
                            }
                            items(
                                items = section.buildings,
                                key = { "b_${it.campusId}_${it.buildingCode}" },
                            ) { group ->
                                BuildingListCard(
                                    group = group,
                                    showCampusInSubtitle = true,
                                    onClick = { onOpenBuilding(group) },
                                )
                            }
                        }
                    } else if (buildings.isNotEmpty()) {
                        val headerTitle = when (state.campusId) {
                            "1" -> "西校区"
                            "2" -> "东校区"
                            else -> buildings.first().campusName.ifBlank { "教学楼" }
                        }
                        item(key = "single_campus_header") {
                            ListSectionHeader(
                                title = headerTitle,
                                trailing = "${buildings.size} 栋 · $totalMatching 间空闲",
                            )
                        }
                        items(
                            items = buildings,
                            key = { "b_${it.campusId}_${it.buildingCode}" },
                        ) { group ->
                            BuildingListCard(
                                group = group,
                                showCampusInSubtitle = true,
                                onClick = { onOpenBuilding(group) },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ClassroomTopBar(
    title: String,
    subtitle: String,
    loading: Boolean,
    onBack: (() -> Unit)?,
    backContentDescription: String,
    onRefresh: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = if (onBack != null) 4.dp else 16.dp, end = 8.dp, top = 6.dp, bottom = 4.dp)
            .heightIn(min = 52.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (onBack != null) {
            IconButton(onClick = onBack) {
                Icon(
                    imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                    contentDescription = backContentDescription,
                    tint = InkDark,
                    modifier = Modifier.size(23.dp),
                )
            }
        }
        Column(
            modifier = Modifier
                .weight(1f)
                .padding(horizontal = 4.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(
                text = title,
                color = InkDark,
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.semantics { heading() },
            )
            Text(
                text = subtitle,
                color = InkMid,
                fontSize = 12.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        IconButton(onClick = onRefresh, enabled = !loading) {
            Icon(
                imageVector = Icons.Outlined.Refresh,
                contentDescription = "刷新空教室",
                tint = if (loading) InkGray.copy(alpha = 0.45f) else InkDark,
                modifier = Modifier.size(22.dp),
            )
        }
    }
}

@Composable
private fun FilterPanelCard(
    state: EmptyClassroomUiState,
    totalMatching: Int,
    onOpenWeekPicker: () -> Unit,
    onSelectDay: (Int) -> Unit,
    onSelectPeriodPreset: (Set<Int>) -> Unit,
    onOpenPeriodPicker: () -> Unit,
    onSelectCampus: (String) -> Unit,
    onToggleRegularOnly: () -> Unit,
    onSearchChange: (String) -> Unit,
) {
    val focusManager = LocalFocusManager.current
    val isPresetMatch = remember(state.selectedPeriods) {
        PERIOD_PRESETS.any { it.periods == state.selectedPeriods }
    }

    Surface(
        color = CampusCard,
        shape = RoundedCornerShape(20.dp),
        border = BorderStroke(1.dp, CampusCardEdge),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            // Row 1a: Week selector pill + quick "本周" indicator
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Surface(
                    onClick = onOpenWeekPicker,
                    color = BrandGreenSoft,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.semantics { role = Role.Button },
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 11.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Text(
                            text = "第 ${state.week} 周",
                            color = BrandInk,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            style = TextStyle(fontFeatureSettings = "tnum"),
                        )
                        if (state.week == state.currentAcademicWeek) {
                            Text(
                                text = "本周",
                                color = BrandInk.copy(alpha = 0.78f),
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Medium,
                            )
                        }
                        Icon(
                            imageVector = Icons.Outlined.KeyboardArrowDown,
                            contentDescription = "选择周次",
                            tint = BrandInk,
                            modifier = Modifier.size(16.dp),
                        )
                    }
                }

                Text(
                    text = "${weekdayLabel(state.dayOfWeek)} · ${formatPeriodsSummary(state.selectedPeriods)}",
                    color = InkMid,
                    fontSize = 12.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    style = TextStyle(fontFeatureSettings = "tnum"),
                )
            }

            // Row 1b: 7-day compact weekday strip
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                WEEKDAY_SHORT.forEachIndexed { index, label ->
                    val day = index + 1
                    val selected = state.dayOfWeek == day
                    val isToday = state.todayDayOfWeek == day
                    val bgColor = when {
                        selected -> BrandInk
                        isToday -> BrandGreenSoft
                        else -> GlassControlColor
                    }
                    val fgColor = when {
                        selected -> OnBrandInk
                        isToday -> BrandInk
                        else -> InkMid
                    }
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .height(36.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(bgColor)
                            .clickable(role = Role.Button) { onSelectDay(day) },
                        contentAlignment = Alignment.Center,
                    ) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(
                                text = label,
                                color = fgColor,
                                fontSize = 13.sp,
                                fontWeight = if (selected || isToday) FontWeight.SemiBold else FontWeight.Medium,
                            )
                            if (isToday && !selected) {
                                Box(
                                    modifier = Modifier
                                        .padding(top = 1.dp)
                                        .size(3.5.dp)
                                        .clip(CircleShape)
                                        .background(BrandInk),
                                )
                            }
                        }
                    }
                }
            }

            // Row 2: Period presets + custom period sheet trigger
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                PERIOD_PRESETS.forEach { preset ->
                    val selected = state.selectedPeriods == preset.periods
                    PeriodFilterChip(
                        label = preset.label,
                        selected = selected,
                        onClick = { onSelectPeriodPreset(preset.periods) },
                    )
                }
                PeriodFilterChip(
                    label = if (isPresetMatch) "自选节次" else "自选 · ${formatPeriodsCompact(state.selectedPeriods)}",
                    selected = !isPresetMatch,
                    leadingIcon = {
                        Icon(
                            imageVector = Icons.Outlined.Tune,
                            contentDescription = null,
                            tint = if (!isPresetMatch) OnBrandInk else InkMid,
                            modifier = Modifier.size(14.dp),
                        )
                    },
                    onClick = onOpenPeriodPicker,
                )
            }

            HorizontalDivider(thickness = 0.5.dp, color = Hairline)

            // Row 3a: Campus segmented control
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(GlassControlColor)
                    .padding(3.dp),
                horizontalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                CAMPUS_TABS.forEach { (id, label) ->
                    val selected = state.campusId == id
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .height(34.dp)
                            .clip(RoundedCornerShape(9.dp))
                            .background(if (selected) BrandInk else GlassControlColor)
                            .clickable(role = Role.Button) { onSelectCampus(id) },
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = label,
                            color = if (selected) OnBrandInk else InkMid,
                            fontSize = 13.sp,
                            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                        )
                    }
                }
            }

            // Row 3b: Regular classroom filter chip + concise room count
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                RegularOnlyChip(
                    checked = state.regularOnly,
                    onClick = onToggleRegularOnly,
                )

                val countText = when {
                    !state.loadedOnce && state.loading -> "查询中…"
                    state.searchQuery.isNotBlank() -> "匹配 $totalMatching 间"
                    state.regularOnly -> "普通教室 ${state.totalRegularRoomsInScope} 间"
                    else -> "全部场地 ${state.totalAllRoomsInScope} 间"
                }
                Text(
                    text = countText,
                    color = InkGray,
                    fontSize = 12.sp,
                    style = TextStyle(fontFeatureSettings = "tnum"),
                )
            }

            // Row 3c: Compact search field
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(40.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(GlassControlColor)
                    .padding(horizontal = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(
                    imageVector = Icons.Outlined.Search,
                    contentDescription = null,
                    tint = InkGray,
                    modifier = Modifier.size(18.dp),
                )
                Box(
                    modifier = Modifier.weight(1f),
                    contentAlignment = Alignment.CenterStart,
                ) {
                    if (state.searchQuery.isEmpty()) {
                        Text(
                            text = "搜索楼栋、教室号或类别，如 7108 / 尚德",
                            color = InkGray,
                            fontSize = 13.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    BasicTextField(
                        value = state.searchQuery,
                        onValueChange = onSearchChange,
                        singleLine = true,
                        textStyle = TextStyle(
                            color = InkDark,
                            fontSize = 13.sp,
                        ),
                        cursorBrush = SolidColor(BrandInk),
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                        keyboardActions = KeyboardActions(onSearch = { focusManager.clearFocus() }),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                if (state.searchQuery.isNotEmpty()) {
                    Box(
                        modifier = Modifier
                            .size(24.dp)
                            .clip(CircleShape)
                            .clickable(role = Role.Button) { onSearchChange("") },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.Close,
                            contentDescription = "清除搜索",
                            tint = InkGray,
                            modifier = Modifier.size(16.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun PeriodFilterChip(
    label: String,
    selected: Boolean,
    leadingIcon: (@Composable () -> Unit)? = null,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        color = if (selected) BrandInk else GlassControlColor,
        shape = RoundedCornerShape(10.dp),
        modifier = Modifier.semantics { role = Role.Button },
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 11.dp, vertical = 7.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            if (leadingIcon != null) leadingIcon()
            Text(
                text = label,
                color = if (selected) OnBrandInk else InkMid,
                fontSize = 12.sp,
                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                style = TextStyle(fontFeatureSettings = "tnum"),
            )
        }
    }
}

@Composable
private fun RegularOnlyChip(
    checked: Boolean,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        color = if (checked) BrandGreenSoft else GlassControlColor,
        shape = RoundedCornerShape(999.dp),
        border = if (checked) BorderStroke(1.dp, BrandInk.copy(alpha = 0.25f)) else null,
        modifier = Modifier.semantics { role = Role.Button },
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 11.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            if (checked) {
                Icon(
                    imageVector = Icons.Outlined.Check,
                    contentDescription = null,
                    tint = BrandInk,
                    modifier = Modifier.size(14.dp),
                )
            }
            Text(
                text = "只看普通教室",
                color = if (checked) BrandInk else InkMid,
                fontSize = 12.sp,
                fontWeight = if (checked) FontWeight.SemiBold else FontWeight.Medium,
            )
        }
    }
}

@Composable
private fun ListSectionHeader(
    title: String,
    trailing: String,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 4.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(
            text = title,
            color = InkMid,
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.semantics { heading() },
        )
        Text(
            text = trailing,
            color = InkGray,
            fontSize = 12.sp,
            style = TextStyle(fontFeatureSettings = "tnum"),
        )
    }
}

@Composable
private fun BuildingListCard(
    group: BuildingClassroomGroup,
    showCampusInSubtitle: Boolean,
    onClick: () -> Unit,
) {
    val subtitle = remember(group, showCampusInSubtitle) {
        buildList {
            if (group.officialName.isNotBlank() && group.officialName != group.displayName) {
                add("教务楼名 ${group.officialName}")
            }
            if (showCampusInSubtitle && group.campusName.isNotBlank()) {
                add(group.campusName)
            }
            if (group.totalSeats > 0) {
                add("${formatCount(group.totalSeats)} 座")
            }
        }.joinToString(" · ").ifBlank { group.campusName }
    }

    Surface(
        onClick = onClick,
        color = CampusCard,
        shape = RoundedCornerShape(18.dp),
        border = BorderStroke(1.dp, CampusCardEdge),
        modifier = Modifier.fillMaxWidth().semantics { role = Role.Button },
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 13.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(42.dp)
                    .clip(RoundedCornerShape(13.dp))
                    .background(BrandGreenSoft),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = if (group.campusId == "2") Icons.Outlined.Domain else Icons.Outlined.Apartment,
                    contentDescription = null,
                    tint = BrandInk,
                    modifier = Modifier.size(21.dp),
                )
            }

            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                Text(
                    text = group.displayName,
                    color = InkDark,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (subtitle.isNotBlank()) {
                    Text(
                        text = subtitle,
                        color = InkMid,
                        fontSize = 12.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        style = TextStyle(fontFeatureSettings = "tnum"),
                    )
                }
            }

            Surface(
                color = BrandGreenSoft,
                shape = RoundedCornerShape(999.dp),
            ) {
                Text(
                    text = "${group.freeCount} 间空",
                    color = BrandInk,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    style = TextStyle(fontFeatureSettings = "tnum"),
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                )
            }

            Icon(
                imageVector = Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                contentDescription = null,
                tint = InkGray,
                modifier = Modifier.size(18.dp),
            )
        }
    }
}

@Composable
private fun BuildingRoomsDetailContent(
    state: EmptyClassroomUiState,
    building: BuildingClassroomGroup,
    onBack: () -> Unit,
    onRefresh: () -> Unit,
    onToggleRegularOnly: () -> Unit,
    onClearSearch: () -> Unit,
) {
    val floorGroups = remember(building.rooms) {
        EmptyClassroomParser.groupRoomsByFloor(building.rooms)
    }
    val subtitle = remember(state.week, state.dayOfWeek, state.selectedPeriods, building.freeCount) {
        "第 ${state.week} 周 · ${weekdayLabel(state.dayOfWeek)} · ${formatPeriodsSummary(state.selectedPeriods)} · 共 ${building.freeCount} 间空闲"
    }
    val buildingMeta = remember(building) {
        buildList {
            if (building.officialName.isNotBlank() && building.officialName != building.displayName) {
                add("教务楼名 ${building.officialName}")
            }
            if (building.campusName.isNotBlank()) add(building.campusName)
            if (building.totalSeats > 0) add("${formatCount(building.totalSeats)} 座")
        }.joinToString(" · ")
    }

    Column(Modifier.fillMaxSize()) {
        ClassroomTopBar(
            title = building.displayName,
            subtitle = subtitle,
            loading = state.loading,
            onBack = onBack,
            backContentDescription = "返回楼栋列表",
            onRefresh = onRefresh,
        )

        AnimatedVisibility(visible = state.loading) {
            LinearProgressIndicator(
                modifier = Modifier.fillMaxWidth().height(2.dp),
                color = BrandInk,
                trackColor = BrandGreenSoft,
            )
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            RegularOnlyChip(
                checked = state.regularOnly,
                onClick = onToggleRegularOnly,
            )
            if (buildingMeta.isNotBlank()) {
                Text(
                    text = buildingMeta,
                    color = InkGray,
                    fontSize = 12.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    style = TextStyle(fontFeatureSettings = "tnum"),
                    modifier = Modifier.padding(start = 10.dp),
                )
            }
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(
                start = 16.dp,
                end = 16.dp,
                top = 6.dp,
                bottom = bottomBarClearance(),
            ),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (floorGroups.isEmpty()) {
                item(key = "building_empty") {
                    Surface(
                        color = CampusCard,
                        shape = RoundedCornerShape(20.dp),
                        border = BorderStroke(1.dp, CampusCardEdge),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(
                            modifier = Modifier.padding(24.dp).fillMaxWidth(),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.MeetingRoom,
                                contentDescription = null,
                                tint = InkGray,
                                modifier = Modifier.size(32.dp),
                            )
                            Text(
                                text = "当前筛选条件下该楼栋暂无空闲教室",
                                color = InkDark,
                                fontSize = 15.sp,
                                fontWeight = FontWeight.SemiBold,
                                textAlign = TextAlign.Center,
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                if (state.regularOnly) {
                                    OutlinedButton(onClick = onToggleRegularOnly) {
                                        Text("查看该楼全部场地", color = BrandInk, fontSize = 13.sp)
                                    }
                                }
                                if (state.searchQuery.isNotBlank()) {
                                    OutlinedButton(onClick = onClearSearch) {
                                        Text("清除搜索", color = BrandInk, fontSize = 13.sp)
                                    }
                                }
                            }
                        }
                    }
                }
            } else {
                floorGroups.forEach { (floorLabel, rooms) ->
                    val rows = packRoomsIntoAdaptiveRows(rooms)
                    item(key = "floor_header_$floorLabel") {
                        FloorSectionHeader(floorLabel = floorLabel, count = rooms.size)
                    }
                    items(
                        count = rows.size,
                        key = { idx -> "row_${floorLabel}_$idx" },
                    ) { idx ->
                        val rowRooms = rows[idx]
                        if (rowRooms.size == 1 && isLongRoomName(rowRooms.first())) {
                            RoomDetailCard(
                                room = rowRooms.first(),
                                modifier = Modifier.fillMaxWidth(),
                            )
                        } else {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                RoomDetailCard(
                                    room = rowRooms[0],
                                    modifier = Modifier.weight(1f),
                                )
                                if (rowRooms.size > 1) {
                                    RoomDetailCard(
                                        room = rowRooms[1],
                                        modifier = Modifier.weight(1f),
                                    )
                                } else {
                                    Spacer(Modifier.weight(1f))
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun FloorSectionHeader(
    floorLabel: String,
    count: Int,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 6.dp, bottom = 2.dp, start = 2.dp, end = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Box(
                modifier = Modifier
                    .width(3.dp)
                    .height(14.dp)
                    .clip(RoundedCornerShape(2.dp))
                    .background(BrandInk),
            )
            Text(
                text = floorLabel,
                color = InkDark,
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.semantics { heading() },
            )
        }
        Text(
            text = "$count 间",
            color = InkGray,
            fontSize = 12.sp,
            style = TextStyle(fontFeatureSettings = "tnum"),
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun RoomDetailCard(
    room: EmptyClassroomItem,
    modifier: Modifier = Modifier,
) {
    val displayTitle = room.name.ifBlank { room.code }
    Surface(
        color = CampusCard,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, CampusCardEdge),
        modifier = modifier,
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 13.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.Top,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = displayTitle,
                    color = InkDark,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                    style = TextStyle(fontFeatureSettings = "tnum"),
                )
                if (room.borrowable) {
                    Surface(
                        color = BrandGreenSoft,
                        shape = RoundedCornerShape(6.dp),
                    ) {
                        Text(
                            text = "可借用",
                            color = BrandInk,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Medium,
                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                        )
                    }
                }
            }

            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                if (room.seats > 0) {
                    Text(
                        text = "${room.seats} 座",
                        color = InkMid,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                        style = TextStyle(fontFeatureSettings = "tnum"),
                        modifier = Modifier.align(Alignment.CenterVertically),
                    )
                }
                if (room.category.isNotBlank()) {
                    Surface(
                        color = GlassControlColor,
                        shape = RoundedCornerShape(6.dp),
                    ) {
                        Text(
                            text = room.category,
                            color = InkMid,
                            fontSize = 11.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun LoginRequiredCard(
    message: String?,
    onOpenLogin: () -> Unit,
    onRetry: () -> Unit,
) {
    Surface(
        color = CampusCard,
        shape = RoundedCornerShape(20.dp),
        border = BorderStroke(1.dp, CampusCardEdge),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 20.dp, vertical = 26.dp).fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(52.dp)
                    .clip(CircleShape)
                    .background(BrandGreenSoft),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Outlined.School,
                    contentDescription = null,
                    tint = BrandInk,
                    modifier = Modifier.size(26.dp),
                )
            }
            Text(
                text = "请先登录教务账号",
                color = InkDark,
                fontSize = 17.sp,
                fontWeight = FontWeight.SemiBold,
            )
            Text(
                text = "请先登录郑州师范学院教务账号，空教室与课表/成绩共用同一会话。",
                color = InkMid,
                fontSize = 13.sp,
                lineHeight = 19.sp,
                textAlign = TextAlign.Center,
            )
            if (!message.isNullOrBlank() && !message.contains("教务系统账户")) {
                Text(
                    text = message,
                    color = InkGray,
                    fontSize = 12.sp,
                    textAlign = TextAlign.Center,
                )
            }
            Row(
                modifier = Modifier.padding(top = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Button(
                    onClick = onOpenLogin,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = BrandInk,
                        contentColor = OnBrandInk,
                    ),
                    shape = RoundedCornerShape(12.dp),
                ) {
                    Text("前往教务登录", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                }
                OutlinedButton(
                    onClick = onRetry,
                    shape = RoundedCornerShape(12.dp),
                ) {
                    Text("重试", color = BrandInk, fontSize = 14.sp)
                }
            }
        }
    }
}

@Composable
private fun LoadingStateCard() {
    Surface(
        color = CampusCard,
        shape = RoundedCornerShape(20.dp),
        border = BorderStroke(1.dp, CampusCardEdge),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(vertical = 44.dp, horizontal = 20.dp).fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            CircularProgressIndicator(
                color = BrandInk,
                strokeWidth = 2.5.dp,
                modifier = Modifier.size(30.dp),
            )
            Text(
                text = "正在查询空闲教室…",
                color = InkMid,
                fontSize = 14.sp,
            )
        }
    }
}

@Composable
private fun ErrorStateCard(
    message: String,
    onRetry: () -> Unit,
) {
    Surface(
        color = CampusCard,
        shape = RoundedCornerShape(20.dp),
        border = BorderStroke(1.dp, CampusCardEdge),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 20.dp, vertical = 28.dp).fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(48.dp)
                    .clip(CircleShape)
                    .background(GlassControlColor),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Outlined.CloudOff,
                    contentDescription = null,
                    tint = InkMid,
                    modifier = Modifier.size(24.dp),
                )
            }
            Text(
                text = message,
                color = InkDark,
                fontSize = 15.sp,
                fontWeight = FontWeight.Medium,
                textAlign = TextAlign.Center,
            )
            Button(
                onClick = onRetry,
                colors = ButtonDefaults.buttonColors(
                    containerColor = BrandInk,
                    contentColor = OnBrandInk,
                ),
                shape = RoundedCornerShape(12.dp),
            ) {
                Text("重新查询", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
            }
        }
    }
}

@Composable
private fun InlineNoticeBanner(
    message: String,
    onRetry: () -> Unit,
) {
    Surface(
        color = CardWhite,
        shape = RoundedCornerShape(14.dp),
        border = BorderStroke(1.dp, CampusCardEdge),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(
                text = message,
                color = InkMid,
                fontSize = 12.sp,
                modifier = Modifier.weight(1f),
            )
            TextButton(onClick = onRetry) {
                Text("重试", color = BrandInk, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun EmptyResultCard(
    state: EmptyClassroomUiState,
    onShowAllVenues: () -> Unit,
    onClearSearch: () -> Unit,
    onShowAllCampuses: () -> Unit,
) {
    val hint = when {
        state.searchQuery.isNotBlank() -> "没有找到匹配「${state.searchQuery.trim()}」的空闲教室"
        state.regularOnly && state.totalAllRoomsInScope > 0 ->
            "当前时段暂无普通自习教室，但还有 ${state.totalAllRoomsInScope} 间实验室或其他场地空闲"
        else -> "可以尝试切换节次、校区或周次再查一次"
    }

    Surface(
        color = CampusCard,
        shape = RoundedCornerShape(20.dp),
        border = BorderStroke(1.dp, CampusCardEdge),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 20.dp, vertical = 28.dp).fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(48.dp)
                    .clip(CircleShape)
                    .background(BrandGreenSoft),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Outlined.MeetingRoom,
                    contentDescription = null,
                    tint = BrandInk,
                    modifier = Modifier.size(24.dp),
                )
            }
            Text(
                text = "当前筛选条件下没有空闲教室",
                color = InkDark,
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold,
                textAlign = TextAlign.Center,
            )
            Text(
                text = hint,
                color = InkMid,
                fontSize = 13.sp,
                lineHeight = 19.sp,
                textAlign = TextAlign.Center,
            )
            FlowRow(
                modifier = Modifier.padding(top = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (state.regularOnly) {
                    Button(
                        onClick = onShowAllVenues,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = BrandInk,
                            contentColor = OnBrandInk,
                        ),
                        shape = RoundedCornerShape(12.dp),
                    ) {
                        Text("查看全部场地", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
                if (state.searchQuery.isNotBlank()) {
                    OutlinedButton(
                        onClick = onClearSearch,
                        shape = RoundedCornerShape(12.dp),
                    ) {
                        Text("清除搜索", color = BrandInk, fontSize = 13.sp)
                    }
                }
                if (state.campusId.isNotBlank()) {
                    OutlinedButton(
                        onClick = onShowAllCampuses,
                        shape = RoundedCornerShape(12.dp),
                    ) {
                        Text("查看全部校区", color = BrandInk, fontSize = 13.sp)
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun WeekPickerBottomSheet(
    selectedWeek: Int,
    currentAcademicWeek: Int,
    totalWeeks: Int,
    onSelect: (Int) -> Unit,
    onDismiss: () -> Unit,
) {
    val weeks = remember(totalWeeks) { (1..totalWeeks.coerceAtLeast(1)).toList() }
    val rows = remember(weeks) { weeks.chunked(4) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = SheetColor,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 20.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    text = "选择教学周",
                    color = InkDark,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                )
                if (selectedWeek != currentAcademicWeek) {
                    TextButton(onClick = { onSelect(currentAcademicWeek) }) {
                        Text("回到本周", color = BrandInk, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
            }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f, fill = false)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                rows.forEach { rowWeeks ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        rowWeeks.forEach { week ->
                            val selected = week == selectedWeek
                            val isCurrent = week == currentAcademicWeek
                            val bg = when {
                                selected -> BrandInk
                                isCurrent -> BrandGreenSoft
                                else -> GlassControlColor
                            }
                            val fg = when {
                                selected -> OnBrandInk
                                isCurrent -> BrandInk
                                else -> InkDark
                            }
                            Surface(
                                onClick = { onSelect(week) },
                                color = bg,
                                shape = RoundedCornerShape(14.dp),
                                modifier = Modifier
                                    .weight(1f)
                                    .height(52.dp)
                                    .semantics { role = Role.Button },
                            ) {
                                Column(
                                    modifier = Modifier.fillMaxSize(),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.Center,
                                ) {
                                    Text(
                                        text = "第 $week 周",
                                        color = fg,
                                        fontSize = 13.sp,
                                        fontWeight = if (selected || isCurrent) FontWeight.SemiBold else FontWeight.Medium,
                                        style = TextStyle(fontFeatureSettings = "tnum"),
                                    )
                                    if (isCurrent) {
                                        Text(
                                            text = "本周",
                                            color = if (selected) OnBrandInk.copy(alpha = 0.85f) else BrandInk,
                                            fontSize = 10.sp,
                                            fontWeight = FontWeight.Medium,
                                        )
                                    }
                                }
                            }
                        }
                        repeat(4 - rowWeeks.size) {
                            Spacer(Modifier.weight(1f))
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PeriodPickerBottomSheet(
    initialSelected: Set<Int>,
    periodTimes: List<PeriodTime>,
    onConfirm: (Set<Int>) -> Unit,
    onDismiss: () -> Unit,
) {
    var draft by remember(initialSelected) { mutableStateOf(initialSelected) }
    val periods = remember(periodTimes) {
        val byIndex = periodTimes.associateBy { it.period }
        val maxP = maxOf(13, periodTimes.maxOfOrNull { it.period } ?: 13)
        (1..maxP).map { p -> p to byIndex[p] }
    }
    val rows = remember(periods) { periods.chunked(3) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = SheetColor,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 20.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        text = "自选节次",
                        color = InkDark,
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        text = "已选：${formatPeriodsSummary(draft)}（可多选连续或跨时段节次）",
                        color = InkMid,
                        fontSize = 12.sp,
                        style = TextStyle(fontFeatureSettings = "tnum"),
                    )
                }
            }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f, fill = false)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                rows.forEach { rowItems ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        rowItems.forEach { (period, time) ->
                            val selected = period in draft
                            Surface(
                                onClick = {
                                    draft = if (selected) {
                                        if (draft.size <= 1) draft else draft - period
                                    } else {
                                        draft + period
                                    }
                                },
                                color = if (selected) BrandInk else GlassControlColor,
                                shape = RoundedCornerShape(14.dp),
                                modifier = Modifier
                                    .weight(1f)
                                    .height(58.dp)
                                    .semantics { role = Role.Button },
                            ) {
                                Column(
                                    modifier = Modifier.fillMaxSize().padding(horizontal = 6.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.Center,
                                ) {
                                    Text(
                                        text = "第 $period 节",
                                        color = if (selected) OnBrandInk else InkDark,
                                        fontSize = 13.sp,
                                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                                        style = TextStyle(fontFeatureSettings = "tnum"),
                                    )
                                    if (time != null) {
                                        Text(
                                            text = "${time.startText()}–${time.endText()}",
                                            color = if (selected) OnBrandInk.copy(alpha = 0.82f) else InkGray,
                                            fontSize = 10.sp,
                                            style = TextStyle(fontFeatureSettings = "tnum"),
                                            maxLines = 1,
                                        )
                                    }
                                }
                            }
                        }
                        repeat(3 - rowItems.size) {
                            Spacer(Modifier.weight(1f))
                        }
                    }
                }
            }

            Button(
                onClick = { onConfirm(draft) },
                modifier = Modifier.fillMaxWidth().height(46.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = BrandInk,
                    contentColor = OnBrandInk,
                ),
                shape = RoundedCornerShape(14.dp),
            ) {
                Text(
                    text = "查询 ${formatPeriodsSummary(draft)}",
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }
    }
}

private data class CampusBuildingSection(
    val campusId: String,
    val campusName: String,
    val buildings: List<BuildingClassroomGroup>,
) {
    val totalRooms: Int get() = buildings.sumOf { it.freeCount }
}

private fun buildCampusSections(buildings: List<BuildingClassroomGroup>): List<CampusBuildingSection> {
    if (buildings.isEmpty()) return emptyList()
    val grouped = buildings.groupBy { it.campusId }
    val order = listOf("1", "2")
    val orderedKeys = order.filter { it in grouped } + grouped.keys.filterNot { it in order }.sorted()
    return orderedKeys.map { id ->
        val list = grouped[id].orEmpty()
        val label = list.firstOrNull()?.campusName?.takeIf { it.isNotBlank() } ?: when (id) {
            "1" -> "西校区"
            "2" -> "东校区"
            else -> "其他校区"
        }
        CampusBuildingSection(campusId = id, campusName = label, buildings = list)
    }
}

private fun isLongRoomName(room: EmptyClassroomItem): Boolean {
    val title = room.name.ifBlank { room.code }
    return title.length > 10 || room.category.length > 7
}

private fun packRoomsIntoAdaptiveRows(rooms: List<EmptyClassroomItem>): List<List<EmptyClassroomItem>> {
    val rows = mutableListOf<List<EmptyClassroomItem>>()
    var pendingShort: EmptyClassroomItem? = null
    for (room in rooms) {
        if (isLongRoomName(room)) {
            pendingShort?.let {
                rows += listOf(it)
                pendingShort = null
            }
            rows += listOf(room)
        } else {
            val prev = pendingShort
            if (prev == null) {
                pendingShort = room
            } else {
                rows += listOf(prev, room)
                pendingShort = null
            }
        }
    }
    pendingShort?.let { rows += listOf(it) }
    return rows
}

internal fun weekdayLabel(dayOfWeek: Int): String = when (dayOfWeek) {
    1 -> "周一"
    2 -> "周二"
    3 -> "周三"
    4 -> "周四"
    5 -> "周五"
    6 -> "周六"
    7 -> "周日"
    else -> "周一"
}

internal fun formatPeriodsCompact(periods: Set<Int>): String {
    val sorted = periods.filter { it in 1..16 }.sorted()
    if (sorted.isEmpty()) return "1-2"
    val runs = mutableListOf<String>()
    var start = sorted.first()
    var end = start
    for (i in 1 until sorted.size) {
        val current = sorted[i]
        if (current == end + 1) {
            end = current
        } else {
            runs += if (start == end) "$start" else "$start-$end"
            start = current
            end = current
        }
    }
    runs += if (start == end) "$start" else "$start-$end"
    return runs.joinToString("、")
}

internal fun formatPeriodsSummary(periods: Set<Int>): String = "第 ${formatPeriodsCompact(periods)} 节"

private fun formatCount(value: Int): String = NumberFormat.getIntegerInstance(Locale.US).format(value)
