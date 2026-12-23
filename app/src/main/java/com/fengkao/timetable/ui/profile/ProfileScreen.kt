package com.fengkao.timetable.ui.profile

import android.app.Activity
import kotlinx.coroutines.launch
import android.content.Intent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.automirrored.outlined.List
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel as composeViewModel
import com.fengkao.timetable.SyncScheduler
import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.pickup.PickupGraph
import com.fengkao.timetable.data.pocket.PocketIdentity
import com.fengkao.timetable.ui.MainViewModel
import com.fengkao.timetable.ui.collectMainPageState
import com.fengkao.timetable.ui.discover.DiscoverScreen
import com.fengkao.timetable.ui.wash.WashViewModel
import com.fengkao.timetable.ui.water.WaterViewModel
import com.fengkao.timetable.ui.xuexitong.XuexitongAccountPage
import com.fengkao.timetable.ui.xuexitong.XuexitongViewModel
import com.fengkao.timetable.ui.pickup.PickupAccountScreen
import com.fengkao.timetable.ui.pocket.PocketAccountPage
import com.fengkao.timetable.ui.pocket.PocketViewModel
import com.fengkao.timetable.ui.theme.*
import com.fengkao.timetable.ui.navigation.PageStack

@Composable
fun ProfileScreen(
    viewModel: MainViewModel,
    waterModel: WaterViewModel,
    washModel: WashViewModel,
    xuexitongModel: XuexitongViewModel,
) {
    val state = viewModel.collectMainPageState()
    val water by waterModel.state.collectAsStateWithLifecycle()
    val wash by washModel.state.collectAsStateWithLifecycle()
    val xuexitong by xuexitongModel.state.collectAsStateWithLifecycle()
    val pocketModel: PocketViewModel = composeViewModel()
    val pocket by pocketModel.state.collectAsStateWithLifecycle()
    val infoModel: ProfileInfoViewModel = composeViewModel()
    val context = LocalContext.current
    val webImportLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK) viewModel.reloadAfterWebImport()
    }
    val pageStateHolder = rememberSaveableStateHolder()
    var stack by rememberSaveable { mutableStateOf(listOf(ProfilePage.HOME.name)) }
    fun go(next: ProfilePage) { stack = pushProfilePage(stack, next) }
    fun back() { stack = popProfilePage(stack) }
    var editor by rememberSaveable { mutableStateOf<String?>(null) }
    var editingAvatar by rememberSaveable { mutableStateOf(false) }
    var confirm by rememberSaveable { mutableStateOf<String?>(null) }
    var confirmXuexitongImport by rememberSaveable { mutableStateOf(false) }
    val s = state.settings
    val avatarFile = rememberPhotoFile(s.avatarRevision, viewModel::avatarFile)
    val appearanceLabel = "${ThemePreference.palette.label} · ${ThemePreference.mode.label}"
    val learningReady = xuexitong.loggedIn && !xuexitong.sessionExpired
    val scope = rememberCoroutineScope()
    var academicReady by remember(s.account, s.passwordEnc) { mutableStateOf<Boolean?>(null) }
    LaunchedEffect(s.account, s.passwordEnc) {
        academicReady = viewModel.canSyncAcademically(s)
    }
    val manualRoute = academicReady?.let { manualSyncRoute(s.account, it, learningReady) }
    val importing = state.loginBusy || state.firstFetchActive || state.syncing || state.backgroundSyncing
    val student = state.schedule?.student
    val name = student?.name?.takeIf { it.isNotBlank() } ?: s.account.ifBlank { "当前用户" }
    val studentId = student?.studentId?.takeIf { it.isNotBlank() } ?: s.account
    val pocketStudentId = PocketIdentity.academicStudentId(student?.studentId, s.account)
    LaunchedEffect(pocketStudentId) { pocketModel.bindStudent(pocketStudentId) }
    val expressConnected = PickupGraph.session.credentials.collectAsStateWithLifecycle().value.size
    val pocketLoggedIn = pocket.loggedIn
    val pocketBusy = pocket.busy
    val term = state.term ?: TermCalculator.autoTerm()
    val start = viewModel.termStartOf(s, term)
    val today = TermCalculator.today()
    val week = TermCalculator.weekOf(start, today)
    val weekText = when {
        today.isBefore(start) -> "尚未开学 · 共 ${s.termWeeks} 周"
        week > s.termWeeks -> "学期已结束 · 共 ${s.termWeeks} 周"
        else -> "当前第 $week 周 · 共 ${s.termWeeks} 周"
    }
    SettingsTheme {
        PageStack(stack, ::back) { key ->
        val page = ProfilePage.valueOf(key)
        if (page == ProfilePage.INSIGHTS) DiscoverScreen(viewModel, onBack = ::back)
        else pageStateHolder.SaveableStateProvider(page.name) {
        SettingsPage(page.title, if (page == ProfilePage.HOME) null else ::back) {
            when (page) {
                ProfilePage.HOME -> {
                    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(CardWhite)
                        .clickable { go(ProfilePage.ACCOUNT) }.padding(16.dp), verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        StudentAvatar(name, avatarFile = avatarFile, avatarRevision = s.avatarRevision)
                        Column(Modifier.weight(1f)) {
                            Text(name, color = InkDark, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                            Text("学号 ${studentId.ifBlank { "暂无信息" }}", color = InkGray, fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp))
                        }
                        Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, null, tint = InkGray)
                    }
                    SettingsSection("课程与同步") {
                        SettingsItem("课程表设置", Icons.Outlined.CalendarMonth, "学期、上课时间、显示设置", divider = true) { go(ProfilePage.SCHEDULE) }
                        SettingsItem("同步与数据", Icons.Outlined.Sync, "教务同步、自动更新") { go(ProfilePage.SYNC) }
                    }
                    SettingsSection("校园服务") { SettingsItem("校园服务账户", Icons.Outlined.WaterDrop, "教务 · 喝水 · 洗衣 · 快递 · 学习通 · PU口袋") { go(ProfilePage.SERVICES) } }

                    SettingsSection("其他") {
                        SettingsItem("外观与个性化", Icons.Outlined.Palette, appearanceLabel, divider = true) {
                            go(ProfilePage.APPEARANCE)
                        }
                        SettingsItem("应用设置", Icons.Outlined.Settings, divider = true) { go(ProfilePage.APP) }
                        SettingsItem("关于", Icons.Outlined.Info) { go(ProfilePage.ABOUT) }
                    }
                }
                ProfilePage.ACCOUNT -> {
                    Column(Modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        StudentAvatar(name, large = true, avatarFile = avatarFile, avatarRevision = s.avatarRevision,
                            showEditBadge = true) { editingAvatar = true }
                        Text(name, fontSize = 21.sp, fontWeight = FontWeight.Bold, color = InkDark)
                        Text("学号 ${studentId.ifBlank { "暂无信息" }}", color = InkGray, fontSize = 13.sp)
                    }
                    SettingsSection {
                        SettingsItem("个人信息", Icons.Outlined.Person, divider = true) { go(ProfilePage.PERSONAL_INFO) }
                        SettingsItem("学习通账户", Icons.Outlined.Notifications) { go(ProfilePage.XUEXITONG) }
                    }
                    SettingsSection(danger = true) {
                        SettingsItem("退出当前用户", Icons.AutoMirrored.Outlined.Logout, danger = true,
                            enabled = !state.syncing && !state.backgroundSyncing) { confirm = "user" }
                    }
                    if (state.syncing || state.backgroundSyncing) SettingsHint("正在同步，完成后可退出当前用户")
                }
                ProfilePage.PERSONAL_INFO -> {
                    SettingsSection {
                        SettingsValue("姓名", student?.name.orEmpty()); SettingsValue("学号", studentId)
                        SettingsValue("专业", student?.major.orEmpty()); SettingsValue("年级", student?.grade.orEmpty())
                        SettingsValue("学院", student?.department.orEmpty()); SettingsValue("班级", student?.className.orEmpty())
                    }
                    SettingsHint(if (student == null) "暂无学生信息，完成学习通同步后会自动显示" else "个人信息来自学习通课表，本页仅展示当前学生身份")
                }
                ProfilePage.TEACHING_ACCOUNT -> TeachingAccountPage(state, viewModel, academicReady) {
                    webImportLauncher.launch(Intent(context, com.fengkao.timetable.ui.login.ScheduleWebImportActivity::class.java))
                }
                ProfilePage.SCHEDULE -> {
                    SettingsSection {
                        SettingsItem("学期设置", Icons.Outlined.CalendarMonth, weekText, divider = true) { go(ProfilePage.TERM) }
                        SettingsItem("上课时间", Icons.Outlined.Schedule, divider = true) { go(ProfilePage.PERIODS) }
                        SettingsSwitchItem("显示周末", Icons.Outlined.DateRange, "在课程表中显示周六 / 周日", s.showWeekend, viewModel::setShowWeekend)
                    }
                    SettingsSection { SettingsItem("管理已添加课程", Icons.AutoMirrored.Outlined.List) { go(ProfilePage.COURSES) } }
                }
                ProfilePage.TERM -> {
                    SettingsSection {
                        SettingsValue("当前学期", term.label)
                        SettingsItem("第一周第一天", Icons.Outlined.Event, value = start.toString(), divider = true) { editor = "date" }
                        SettingsItem("学期周数", Icons.Outlined.DateRange, value = "${s.termWeeks} 周") { editor = "weeks" }
                    }
                    SettingsHint(weekText)
                }
                ProfilePage.PERIODS -> {
                    SettingsSection {
                        s.periodTimes().forEach { SettingsValue("第 ${it.period} 节", "${it.startText()} – ${it.endText()}") }
                        SettingsItem("编辑上课时间", Icons.Outlined.Edit) { editor = "periods" }
                    }
                }
                ProfilePage.COURSES -> CourseManagement(state, viewModel)
                ProfilePage.SYNC -> {
                    SyncSummary(state, manualRoute?.action ?: "检查中", manualRoute != null) {
                        when (manualRoute) {
                            ManualSyncRoute.ACADEMIC -> scope.launch {
                                if (!viewModel.tryAcademicRefresh()) {
                                    academicReady = false
                                    if (learningReady) confirmXuexitongImport = true else go(ProfilePage.SERVICES)
                                }
                            }
                            ManualSyncRoute.LEARNING -> confirmXuexitongImport = true
                            ManualSyncRoute.CONNECT -> go(ProfilePage.SERVICES)
                            null -> Unit
                        }
                    }
                    val needsLogin = autoSyncStatus(s.autoSync, s.account, academicReady != false) ==
                        AutoSyncStatus.MISSING_CREDENTIALS
                    SettingsSection {
                        SettingsSwitchItem("自动更新课程表", Icons.Outlined.Sync,
                            if (needsLogin) "已暂停，需先保存教务登录凭据" else "每 ${SyncScheduler.PERIOD_LABEL}后台自动同步；关闭后只手动同步",
                            s.autoSync, viewModel::setAutoSync, divider = true)
                        if (needsLogin) {
                            SettingsItem("登录教务账户", Icons.Outlined.School, "登录时勾选“在本机记住密码”，即可启用自动更新",
                                divider = true) { go(ProfilePage.TEACHING_ACCOUNT) }
                        }
                        SettingsItem("从学习通导入课表", Icons.Outlined.MenuBook,
                            if (learningReady) "确认后覆盖本地课表" else "请先登录学习通账户",
                            enabled = !importing && !xuexitong.busy, divider = true) {
                            if (learningReady) confirmXuexitongImport = true else go(ProfilePage.XUEXITONG)
                        }
                        SettingsItem("从教务网页导入课表", Icons.Outlined.Language,
                            "郑州师范学院网页登录 · 不保存密码", enabled = !importing, divider = true) {
                            webImportLauncher.launch(Intent(context, com.fengkao.timetable.ui.login.ScheduleWebImportActivity::class.java))
                        }
                        SettingsItem("课表同步设置", Icons.Outlined.School, divider = true) { go(ProfilePage.TEACHING_SYNC) }
                        SettingsItem("课程表洞察", Icons.Outlined.Insights, "课程异动 · 课表统计") { go(ProfilePage.INSIGHTS) }
                    }
                }
                ProfilePage.TEACHING_SYNC -> {
                    SettingsSection {
                        SettingsValue("学习通账号", maskAccount(xuexitong.phone))
                        SettingsValue("手动同步来源", manualRoute?.source ?: "正在检查凭据")
                        SettingsItem("教务系统地址", Icons.Outlined.Language, value = hostOf(s.baseUrl)) { editor = "url" }
                    }
                    SettingsHint("自动更新需要已保存的教务密码。也可手动从学习通或教务网页导入课表。")
                    SettingsHint("当前学校适配引擎固定连接郑州师范学院教务系统 jwgl.zznu.edu.cn；地址设置保留原有保存行为，修改不会切换学校适配。")
                }
                ProfilePage.SERVICES -> {
                    SettingsSection {
                        AccountItem("教务系统账户", Icons.Outlined.School, maskAccount(s.account), state.loggedIn && s.account.isNotBlank(),
                            state.loginBusy || state.syncing || state.backgroundSyncing, { go(ProfilePage.TEACHING_ACCOUNT) }, divider = true)
                        AccountItem("喝水账户", Icons.Outlined.WaterDrop, maskAccount(water.phone), water.loggedIn, water.busy, { go(ProfilePage.WATER) }, divider = true)
                        AccountItem("洗衣账户", Icons.Outlined.LocalLaundryService, maskAccount(wash.phone), wash.loggedIn, wash.busy, { go(ProfilePage.LAUNDRY) }, divider = true)
                        AccountItem(
                            "快递账号",
                            Icons.Outlined.LocalShipping,
                            if (expressConnected == 0) "淘宝 · 拼多多 · 顺丰" else "已连接 $expressConnected 个平台",
                            expressConnected > 0,
                            false,
                            { go(ProfilePage.EXPRESS) },
                            divider = true,
                        )
                        AccountItem("学习通账户", Icons.Outlined.Notifications, maskAccount(xuexitong.phone), xuexitong.loggedIn && !xuexitong.sessionExpired, xuexitong.busy, { go(ProfilePage.XUEXITONG) }, divider = true)
                        AccountItem("PU 口袋", Icons.AutoMirrored.Outlined.MenuBook, maskAccount(pocket.account.ifBlank { pocketStudentId }), pocketLoggedIn, pocketBusy, { go(ProfilePage.POCKET) })
                    }
                    SettingsHint("分别管理教务、校园喝水、洗衣、快递、学习通与 PU 口袋账户。快递账号只保存在本机，用来汇总取件码。PU 口袋学校固定为郑州师范学院，默认预填教务学号，登录时也可修改为实际 PU 账号。")
                }
                ProfilePage.WATER -> WaterAccountPage(water, waterModel) { confirm = it }
                ProfilePage.LAUNDRY -> WashAccountPage(wash, washModel) { confirm = it }
                ProfilePage.EXPRESS -> PickupAccountScreen()
                ProfilePage.XUEXITONG -> XuexitongAccountPage(xuexitong, xuexitongModel)
                ProfilePage.POCKET -> PocketAccountPage(pocketStudentId)
                ProfilePage.APPEARANCE -> AppearanceScreen(
                    name = name,
                    avatarFile = avatarFile,
                    settings = s,
                    viewModel = viewModel,
                    onEditAvatar = { editingAvatar = true },
                )
                ProfilePage.APP -> {
                    SettingsSection {
                        SettingsItem("外观", Icons.Outlined.DarkMode, value = appearanceLabel,
                            divider = true) { go(ProfilePage.APPEARANCE) }
                        SettingsItem("欢迎与初次设置", Icons.Outlined.WavingHand,
                            "账户连接、课表偏好", divider = true, onClick = viewModel::reopenWelcome)
                        SettingsItem("高级设置", Icons.Outlined.Settings) { go(ProfilePage.ADVANCED) }
                    }
                }
                ProfilePage.ADVANCED -> {
                    SettingsSection {
                        SettingsItem("教务连接设置", Icons.Outlined.Language, "地址与数据来源", divider = true) { go(ProfilePage.TEACHING_SYNC) }
                        SettingsSwitchItem("预测性返回手势", Icons.Outlined.Swipe, "返回时随手势预览上一页，可取消返回", s.predictiveBack, viewModel::setPredictiveBack)
                    }
                    SettingsHint("连接设置与同步与数据使用同一份配置")
                }
                ProfilePage.ABOUT -> AboutPage(
                    openLicenses = { go(ProfilePage.LICENSES) },
                    state = state,
                    onCheckUpdate = { viewModel.checkUpdate(manual = true) },
                    onOpenUpdate = { com.fengkao.timetable.ui.update.openUpdatePage(context, it) },
                )
                ProfilePage.LICENSES -> LicensesPage(infoModel)
                ProfilePage.INSIGHTS -> Unit
            }
        }
        }
        }
        ProfileEditors(editor, s, start, viewModel) { editor = null }
        if (editingAvatar) {
            AvatarCropDialog(name, avatarFile, s.avatarRevision, viewModel) { editingAvatar = false }
        }
        if (confirmXuexitongImport) {
            LearningImportDialog(
                busy = importing || xuexitong.busy,
                onDismiss = { confirmXuexitongImport = false },
                onImport = viewModel::importXuexitongSchedule,
                onReauthenticate = if (learningReady) null else ({ go(ProfilePage.XUEXITONG) }),
            )
        }
        confirm?.let { action ->
            val user = action == "user"
            val waterAction = action.startsWith("water")
            val relogin = action.endsWith("login")
            val service = if (waterAction) "喝水" else "洗衣"
            val busy = if (user) state.syncing || state.backgroundSyncing
                else if (waterAction) water.busy else wash.busy
            AlertDialog(onDismissRequest = { confirm = null }, title = { Text(if (user) "确认退出当前用户？" else if (relogin) "重新登录${service}账户？" else "退出${service}账户？") },
                text = { Text(if (user) com.fengkao.timetable.ui.LOGOUT_EFFECTS
                    else "仅移除${service}服务的登录凭据，保留同一账户的常用设备，其他账户不受影响。") },
                confirmButton = { TextButton(enabled = !busy, onClick = {
                    confirm = null
                    if (user) viewModel.logout() else if (waterAction) waterModel.logout() else washModel.logout()
                }) { Text(if (relogin) "重新登录" else "退出", color = DangerFg) } },
                dismissButton = { TextButton(onClick = { confirm = null }) { Text("取消") } }, containerColor = CardWhite)
        }
    }
}

private fun hostOf(url: String) = runCatching { java.net.URI(url).host ?: url }.getOrDefault(url)
