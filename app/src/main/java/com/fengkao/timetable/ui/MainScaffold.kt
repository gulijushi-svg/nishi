package com.fengkao.timetable.ui

import com.fengkao.timetable.ui.theme.IsDark
import com.fengkao.timetable.ui.theme.InkGray
import com.fengkao.timetable.ui.theme.Hairline
import com.fengkao.timetable.ui.theme.CardWhite
import com.fengkao.timetable.ui.theme.BrandInk
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.material.icons.filled.School
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.animateColorAsState
import android.annotation.SuppressLint
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.School
import androidx.compose.material3.Icon

import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fengkao.timetable.data.update.UpdateInfo
import com.fengkao.timetable.ui.grades.LearningScreen
import com.fengkao.timetable.ui.home.HomeScreen
import com.fengkao.timetable.ui.navigation.LocalPageActive
import com.fengkao.timetable.ui.navigation.LocalPredictiveBack
import com.fengkao.timetable.ui.profile.ProfileScreen
import com.fengkao.timetable.ui.schedule.AgendaScreen
import com.fengkao.timetable.ui.theme.BrandGreenSoft

import com.fengkao.timetable.ui.theme.appBackground
import com.fengkao.timetable.ui.wash.WashViewModel
import com.fengkao.timetable.ui.water.WaterScreen
import com.fengkao.timetable.ui.water.WaterViewModel
import com.fengkao.timetable.ui.xuexitong.XuexitongNotificationPermissionEffect
import com.fengkao.timetable.ui.xuexitong.XuexitongViewModel
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map

private class TabDef(val icon: ImageVector, val selectedIcon: ImageVector, val label: String)

private val TabDefs = listOf(
    TabDef(Icons.Outlined.Home, Icons.Filled.Home, "首页"),
    TabDef(Icons.Outlined.CalendarMonth, Icons.Filled.CalendarMonth, "日程"),
    TabDef(Icons.Outlined.School, Icons.Filled.School, "学习"),
    TabDef(Icons.Outlined.Person, Icons.Filled.Person, "我的"),
)

private data class ScaffoldState(
    val selectedTab: Int,
    val visitedTabs: Set<Int>,
    val tabResetVersions: Map<Int, Int>,
    val predictiveBack: Boolean,
    val updateAvailable: UpdateInfo?,
)

/** 画布排课时收起底栏，给表单留出底部空间。 */
val LocalArrangeMode = staticCompositionLocalOf<(Boolean) -> Unit> { {} }

/** 首页进入独立全屏子模块（如 PU 口袋）时收起主悬浮底栏，避免两层底栏或操作栏重叠。 */
val LocalHomeFullscreen = staticCompositionLocalOf<(Boolean) -> Unit> { {} }

@SuppressLint("StateFlowValueCalledInComposition")
@Composable
fun MainScaffold(
    viewModel: MainViewModel,
    homeWaterContent: @Composable (WaterViewModel) -> Unit = { WaterScreen(it, embedded = true) },
) {
    val scaffoldState by remember(viewModel) {
        viewModel.state.map {
            ScaffoldState(
                selectedTab = it.selectedTab,
                visitedTabs = it.visitedTabs,
                tabResetVersions = it.tabResetVersions,
                predictiveBack = it.settings.predictiveBack,
                updateAvailable = it.updateAvailable,
            )
        }.distinctUntilChanged()
    }.collectAsStateWithLifecycle(
        initialValue = viewModel.state.value.let {
            ScaffoldState(it.selectedTab, it.visitedTabs, it.tabResetVersions, it.settings.predictiveBack, it.updateAvailable)
        },
    )
    BackHandler(enabled = scaffoldState.selectedTab != 0) {
        viewModel.setTab(0)
    }
    val waterModel: WaterViewModel = viewModel()
    val washModel: WashViewModel = viewModel()
    val xuexitongModel: XuexitongViewModel = viewModel()
    XuexitongNotificationPermissionEffect(xuexitongModel)
    val focusManager = LocalFocusManager.current
    // 画布排课模式：底栏让位，否则会压住底部的排课表单（demo 也是这么处理的）
    var arrangeActive by remember { mutableStateOf(false) }
    val updateArrangeMode = remember { { on: Boolean -> arrangeActive = on } }
    // 首页全屏子模块（PU 口袋）：收起悬浮底栏，避免遮挡其自身底栏与详情操作按钮
    var homeFullscreen by remember { mutableStateOf(false) }
    val updateHomeFullscreen = remember { { on: Boolean -> homeFullscreen = on } }

    Box(
        Modifier
            .fillMaxSize()
            .background(appBackground())
    ) {
        val selected = scaffoldState.selectedTab
        val tabs = (scaffoldState.visitedTabs + selected).sorted()
        // 保留已访问页面的状态，但每帧只测量和放置当前页面。
        Layout(
            modifier = Modifier.fillMaxSize(),
            content = {
                tabs.forEach { tab ->
                    key(tab, scaffoldState.tabResetVersions[tab] ?: 0) {
                        Box(Modifier.fillMaxSize()) {
                            CompositionLocalProvider(
                                LocalPredictiveBack provides scaffoldState.predictiveBack,
                                LocalPageActive provides (tab == selected),
                                LocalArrangeMode provides updateArrangeMode,
                                LocalHomeFullscreen provides updateHomeFullscreen,
                            ) {
                                when (tab) {
                                    0 -> HomeScreen(viewModel, waterModel, washModel, xuexitongModel) {
                                        homeWaterContent(waterModel)
                                    }
                                    1 -> AgendaScreen(viewModel, xuexitongModel)
                                    2 -> LearningScreen(viewModel)
                                    else -> ProfileScreen(viewModel, waterModel, washModel, xuexitongModel)
                                }
                            }
                        }
                    }
                }
            },
        ) { measurables, constraints ->
            val page = measurables[tabs.indexOf(selected)].measure(constraints)
            layout(page.width, page.height) { page.placeRelative(0, 0) }
        }

        // 排课模式或首页全屏子模块收起底栏，避免悬浮底栏遮挡内部操作栏
        AnimatedVisibility(
            visible = (selected != 1 || !arrangeActive) && (selected != 0 || !homeFullscreen),
            enter = fadeIn(tween(120)),
            exit = fadeOut(tween(120)),
            modifier = Modifier.align(Alignment.BottomCenter),
        ) {
            BottomTabs(
                selected = selected,
                onTabSelected = {
                    focusManager.clearFocus()
                    viewModel.setTab(it)
                },
                modifier = Modifier
                    .padding(horizontal = 20.dp)
                    .navigationBarsPadding()
                    .padding(bottom = 10.dp),
            )
        }
    }

    // 检查更新：冷启动在后台静默查一次（12 小时内不重复），命中就弹窗
    val context = LocalContext.current
    LaunchedEffect(Unit) { viewModel.autoCheckUpdate() }
    scaffoldState.updateAvailable?.let { info ->
        com.fengkao.timetable.ui.update.UpdateDialog(
            info = info,
            onDownload = {
                com.fengkao.timetable.ui.update.openUpdatePage(context, info)
                viewModel.dismissUpdatePrompt()
            },
            onLater = { viewModel.dismissUpdatePrompt() },
            onSkipVersion = { viewModel.skipUpdateVersion(info.version) },
        )
    }
}

@Composable
private fun BottomTabs(
    selected: Int,
    onTabSelected: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val latestSelection by rememberUpdatedState(onTabSelected)
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    var dragTab by remember { mutableStateOf<Int?>(null) }
    val highlightedTab = dragTab ?: selected
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = CircleShape,
        color = CardWhite,
        border = BorderStroke(1.dp, Hairline),
        shadowElevation = if (IsDark) 0.dp else 8.dp,
    ) {
        BoxWithConstraints(Modifier.padding(5.dp)) {
            // 选中底块跟着手指和选中项滑动，而不是逐个 tab 闪现。
            val tabWidth = maxWidth / TabDefs.size
            val indicatorOffset by animateDpAsState(
                tabWidth * highlightedTab,
                spring(dampingRatio = 0.8f, stiffness = Spring.StiffnessMediumLow),
                label = "tabIndicator",
            )
            Box(
                Modifier
                    .matchParentSize()
                    .offset(x = indicatorOffset)
                    .wrapContentWidth(Alignment.Start)
                    .width(tabWidth)
                    .clip(CircleShape)
                    .background(BrandGreenSoft),
            )
            Row(
                Modifier.selectableGroup().pointerInput(rtl) {
                    fun tabAt(x: Float): Int {
                        val index = (x * TabDefs.size / size.width).toInt().coerceIn(TabDefs.indices)
                        return if (rtl) TabDefs.lastIndex - index else index
                    }
                    detectHorizontalDragGestures(
                        onDragStart = { dragTab = tabAt(it.x) },
                        onDragCancel = { dragTab = null },
                        onDragEnd = {
                            dragTab?.let(latestSelection)
                            dragTab = null
                        },
                    ) { change, _ ->
                        dragTab = tabAt(change.position.x)
                    }
                },
            ) {
                TabDefs.forEachIndexed { index, tab ->
                    val highlighted = index == highlightedTab
                    val ink by animateColorAsState(if (highlighted) BrandInk else InkGray, label = "tabInk")
                    Column(
                        Modifier.weight(1f)
                            .heightIn(min = 56.dp)
                            .clip(CircleShape)
                            .selectable(selected = index == selected, role = Role.Tab) { onTabSelected(index) }
                            .padding(vertical = 7.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
                    ) {
                        Icon(
                            if (highlighted) tab.selectedIcon else tab.icon,
                            contentDescription = null,
                            tint = ink,
                            modifier = Modifier.size(23.dp),
                        )
                        Text(
                            tab.label,
                            fontSize = 12.sp,
                            lineHeight = 16.sp,
                            color = ink,
                            fontWeight = if (highlighted) FontWeight.SemiBold else FontWeight.Medium,
                            maxLines = 1,
                        )
                    }
                }
            }
        }
    }
}
