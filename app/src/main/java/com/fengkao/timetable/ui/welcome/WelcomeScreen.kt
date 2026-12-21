package com.fengkao.timetable.ui.welcome

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.ArrowForward
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fengkao.timetable.SyncScheduler
import com.fengkao.timetable.R
import kotlinx.coroutines.delay
import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.pickup.PickupGraph
import com.fengkao.timetable.ui.pickup.PickupAccountScreen
import com.fengkao.timetable.ui.MainUiState
import com.fengkao.timetable.ui.MainViewModel
import com.fengkao.timetable.ui.login.AcademicLoginForm
import com.fengkao.timetable.ui.navigation.LocalPredictiveBack
import com.fengkao.timetable.ui.navigation.PageStack
import com.fengkao.timetable.ui.navigation.PageMotion
import com.fengkao.timetable.ui.profile.*
import com.fengkao.timetable.ui.wash.WashLogin
import com.fengkao.timetable.ui.wash.WashViewModel
import com.fengkao.timetable.ui.theme.*
import com.fengkao.timetable.ui.water.LifeCard
import com.fengkao.timetable.ui.water.LifeTheme
import com.fengkao.timetable.ui.water.ServiceMessage
import com.fengkao.timetable.ui.water.WaterLogin
import com.fengkao.timetable.ui.water.WaterViewModel
import com.fengkao.timetable.ui.xuexitong.XuexitongLogin
import com.fengkao.timetable.ui.xuexitong.XuexitongNotificationPermissionEffect
import com.fengkao.timetable.ui.xuexitong.XuexitongViewModel
import androidx.compose.foundation.BorderStroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import com.fengkao.timetable.ui.design.IconBadge
import com.fengkao.timetable.ui.design.Pill
import com.fengkao.timetable.ui.theme.Accent
import com.fengkao.timetable.ui.theme.Accents
import com.fengkao.timetable.ui.theme.AppShape
import com.fengkao.timetable.ui.theme.AppType
import com.fengkao.timetable.ui.theme.HairlineStrong
import com.fengkao.timetable.ui.theme.InkGray
import com.fengkao.timetable.ui.theme.IsDark
import com.fengkao.timetable.ui.theme.SurfaceMuted

private enum class WelcomeStep(val label: String, val title: String, val subtitle: String) {
    INTRO("欢迎", "欢迎使用泥石", "郑州师范学院校园生活，一处搞定"),
    TEACHING("教务", "连接教务账户", "使用郑州师范学院教务系统的学号和密码，自动同步课表和成绩。"),
    SERVICES("服务", "连接校园服务", "喝水、洗衣、快递与学习通账户分别管理，选择你需要的服务。"),
    PREFERENCES("偏好", "按你的习惯看课表", "调整常用设置，之后也能在“我的”里修改。"),
    READY("完成", "设置好了", "你的校园日常，准备就绪。"),
}

@Composable
fun WelcomeScreen(mainModel: MainViewModel) {
    val main by mainModel.state.collectAsStateWithLifecycle()
    // Same activity-scoped models as the bottom navigation and account settings.
    val waterModel: WaterViewModel = viewModel()
    val washModel: WashViewModel = viewModel()
    val xuexitongModel: XuexitongViewModel = viewModel()
    val water by waterModel.state.collectAsStateWithLifecycle()
    val wash by washModel.state.collectAsStateWithLifecycle()
    val xuexitong by xuexitongModel.state.collectAsStateWithLifecycle()
    val expressConnected = PickupGraph.session.credentials.collectAsStateWithLifecycle().value.size
    XuexitongNotificationPermissionEffect(xuexitongModel)
    var step by rememberSaveable { mutableIntStateOf(main.settings.welcomeStep) }
    var service by rememberSaveable { mutableStateOf<String?>(null) }
    var editor by rememberSaveable { mutableStateOf<String?>(null) }
    val holder = rememberSaveableStateHolder()
    val keyboard = LocalSoftwareKeyboardController.current
    val teaching = teachingPhase(
        main.loginBusy || main.firstFetchActive || main.syncing,
        main.firstFetchFailed, main.loggedIn, main.settings.account,
    )
    val learningReady = learningSessionReady(xuexitong.loggedIn, xuexitong.sessionExpired)
    val autoSync = autoSyncStatus(main.settings.autoSync, main.settings.account, main.settings.passwordEnc.isNotBlank())
    val busy = teaching == TeachingPhase.SYNCING || main.welcomeSaving ||
        water.busy || wash.busy || xuexitong.busy

    fun go(next: Int) {
        keyboard?.hide()
        service = null
        step = next.coerceIn(0, WelcomeStep.entries.lastIndex)
        mainModel.setWelcomeStep(step)
    }
    fun back() {
        keyboard?.hide()
        if (!main.loginBusy && !main.firstFetchActive && !main.welcomeSaving) {
            if (service != null) service = null else go(step - 1)
        }
    }
    LaunchedEffect(service, water.loggedIn, wash.loggedIn, learningReady) {
        if ((service == "water" && water.loggedIn) ||
            (service == "wash" && wash.loggedIn) ||
            (service == "xuexitong" && learningReady)
        ) {
            service = null
        }
    }

    val pages = WelcomeStep.entries.take(step + 1).map { it.name } + listOfNotNull(service)
    LifeTheme {
        CompositionLocalProvider(LocalPredictiveBack provides main.settings.predictiveBack) {
            val isService = service != null
            val current = WelcomeStep.entries[step]
            val deferTeaching = current == WelcomeStep.TEACHING && teaching != TeachingPhase.READY
            WelcomeLayout(
                step = current,
                onBack = if (current == WelcomeStep.INTRO) null else ::back,
                backEnabled = !main.loginBusy && !main.firstFetchActive && !main.welcomeSaving,
                nextLabel = when {
                    isService -> "返回账户列表"
                    current == WelcomeStep.INTRO -> "开始设置"
                    current == WelcomeStep.TEACHING -> teaching.nextLabel
                    current == WelcomeStep.READY -> if (main.loggedIn) "开始使用" else "完成并去登录"
                    else -> "下一步"
                },
                nextEnabled = !busy,
                saving = main.welcomeSaving,
                onNext = {
                    if (isService) { keyboard?.hide(); service = null }
                    else if (current == WelcomeStep.READY) mainModel.finishWelcome()
                    else {
                        // Defer the failed import and advance in one tap; do not leave
                        // firstFetchFailed behind to reopen the error after setup.
                        if (current == WelcomeStep.TEACHING && teaching == TeachingPhase.FAILED) {
                            mainModel.skipFirstFetch()
                        }
                        go(current.ordinal + 1)
                    }
                },
                deferTeaching = deferTeaching,
                error = main.welcomeError,
                servicePage = isService,
            ) {
                PageStack(pages, ::back, motion = PageMotion.WELCOME) { page ->
                    holder.SaveableStateProvider(page) {
                        val current = if (page == "water" || page == "wash" || page == "express" || page == "xuexitong") WelcomeStep.SERVICES else WelcomeStep.valueOf(page)
                        WelcomeBody(step = current,
                            title = when (page) {
                                "water" -> "登录喝水账户"
                                "wash" -> "登录洗衣账户"
                                "express" -> "登录快递账号"
                                "xuexitong" -> "登录学习通账户"
                                else -> current.title
                            },
                            subtitle = when (page) {
                                "water" -> "使用慧生活798账户，登录后可绑定饮水设备。"
                                "wash" -> "使用手机号和短信验证码登录，扫码即可查看洗衣机与历史订单。"
                                "express" -> "登录顺丰、淘宝或拼多多后，可汇总包裹和取件码。"
                                "xuexitong" -> "登录后可导入学习通课表，并自动汇总作业、签到与课程公告。"
                                else -> if (current == WelcomeStep.READY && !main.loggedIn)
                                    "偏好已保存，接下来登录教务账户即可查看课程。" else current.subtitle
                            },
                            isService = page == "water" || page == "wash" || page == "express" || page == "xuexitong",
                        ) {
                            when (page) {
                                "water" -> {
                                    WaterLogin(water, waterModel, showHeading = false, submitLabel = "登录喝水账户")
                                    ServiceMessage(water.message, water.error)
                                }
                                "wash" -> {
                                    WashLogin(wash, washModel, showHeading = false, submitLabel = "登录洗衣账户")
                                    ServiceMessage(wash.message, wash.error)
                                }
                                "express" -> PickupAccountScreen()
                                "xuexitong" -> {
                                    if (xuexitong.sessionExpired) SettingsHint("学习通登录已过期，请重新登录。", error = true)
                                    XuexitongLogin(xuexitong, xuexitongModel, showHeading = false,
                                        submitLabel = if (xuexitong.sessionExpired) "重新登录学习通" else "登录学习通")
                                    ServiceMessage(xuexitong.message, xuexitong.error)
                                }
                                else -> when (current) {
                                    WelcomeStep.INTRO -> WelcomeIntro()
                                    WelcomeStep.TEACHING -> TeachingSetup(main, mainModel, teaching)
                                    WelcomeStep.SERVICES -> {
                                        SettingsSection {
                                            SetupAccountItem("喝水账户", Icons.Outlined.WaterDrop,
                                                if (water.loggedIn) maskAccount(water.phone) else "慧生活798 · 连接饮水设备",
                                                water.loggedIn, water.busy) { service = "water" }
                                            SettingsDivider()
                                            SetupAccountItem("洗衣账户", Icons.Outlined.LocalLaundryService,
                                                if (wash.loggedIn) maskAccount(wash.phone) else "手机号验证码 · 扫码洗衣",
                                                wash.loggedIn, wash.busy) { service = "wash" }
                                            SettingsDivider()
                                            SetupAccountItem("快递账号", Icons.Outlined.LocalShipping,
                                                if (expressConnected == 0) "淘宝 · 拼多多 · 顺丰" else "已连接 $expressConnected 个平台",
                                                expressConnected > 0, false) { service = "express" }
                                            SettingsDivider()
                                            SetupAccountItem("学习通账户", Icons.Outlined.Notifications,
                                                when {
                                                    xuexitong.sessionExpired -> "登录已过期，请重新登录"
                                                    learningReady -> maskAccount(xuexitong.phone)
                                                    else -> "可导入课表 · 汇总作业与通知"
                                                },
                                                learningReady, xuexitong.busy) { service = "xuexitong" }
                                        }
                                    }
                                    WelcomeStep.PREFERENCES -> {
                                        SettingsSection {
                                            SettingsSwitchItem("显示周末", Icons.Outlined.DateRange,
                                                "显示周六、周日", main.settings.showWeekend,
                                                mainModel::setShowWeekend, divider = true, subtitleColor = InkMid)
                                            SettingsSwitchItem("自动更新课程表", Icons.Outlined.Sync,
                                                "每 ${SyncScheduler.PERIOD_LABEL}后台自动同步",
                                                main.settings.autoSync, mainModel::setAutoSync, subtitleColor = InkMid)
                                        }
                                        SettingsSection("学期与作息") {
                                            val term = main.term ?: TermCalculator.autoTerm()
                                            SettingsItem("第一周第一天", Icons.Outlined.Event,
                                                value = mainModel.termStartOf(main.settings, term).toString(), divider = true, valueColor = InkMid) { editor = "date" }
                                            SettingsItem("学期周数", Icons.Outlined.CalendarMonth,
                                                value = "${main.settings.termWeeks} 周", divider = true, valueColor = InkMid) { editor = "weeks" }
                                            SettingsItem("上课时间", Icons.Outlined.Schedule,
                                                "查看并调整每一节课的时间") { editor = "periods" }
                                        }
                                        SettingsHint(when (autoSync) {
                                            AutoSyncStatus.OFF -> "已关闭自动更新，仍可在“我的 → 同步与数据”手动同步。"
                                            AutoSyncStatus.MISSING_CREDENTIALS -> "自动更新需要教务账户和已保存的密码。登录时勾选“记住密码”后生效。"
                                            AutoSyncStatus.ENABLED -> "已开启后台自动更新，可在“我的 → 同步与数据”中调整。"
                                        })
                                    }
                                    WelcomeStep.READY -> {
                                        ReadyMark()
                                        SettingsSection("账户连接") {
                                            SetupStatus("教务账户", if (teaching == TeachingPhase.READY) "已设置" else "稍后登录",
                                                teaching == TeachingPhase.READY)
                                            SetupStatus("喝水账户", if (water.loggedIn) "已登录" else "稍后登录", water.loggedIn)
                                            SetupStatus("洗衣账户", if (wash.loggedIn) "已登录" else "稍后登录", wash.loggedIn)
                                            SetupStatus("快递账号", if (expressConnected > 0) "已连接 $expressConnected 个平台" else "稍后登录", expressConnected > 0)
                                            SetupStatus("学习通账户", when {
                                                xuexitong.sessionExpired -> "需重新登录"
                                                learningReady -> "已登录"
                                                else -> "稍后登录"
                                            }, learningReady)
                                        }
                                        SettingsSection("课表偏好") {
                                            SettingsValue("显示周末", if (main.settings.showWeekend) "开启" else "关闭", InkMid)
                                            SettingsValue("自动更新", autoSync.label, InkMid)
                                            SettingsValue("学期周数", "${main.settings.termWeeks} 周", InkMid)
                                        }
                                        SettingsHint("喝水、洗衣和快递可在首页快捷入口打开；学习通通知可在课程页卡片中查看。")
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        ProfileEditors(editor, main.settings,
            mainModel.termStartOf(main.settings, main.term ?: TermCalculator.autoTerm()), mainModel) { editor = null }
    }
}

@Composable
private fun WelcomeLayout(
    step: WelcomeStep, onBack: (() -> Unit)?, backEnabled: Boolean,
    nextLabel: String, nextEnabled: Boolean, saving: Boolean, onNext: () -> Unit,
    deferTeaching: Boolean, error: String?, servicePage: Boolean, content: @Composable () -> Unit,
) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) .98f else 1f, tween(if (pressed) 80 else 160), label = "welcome-button")
    Column(Modifier.fillMaxSize().background(appBackground())
        .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))
        .navigationBarsPadding().imePadding()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp).height(48.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(44.dp), contentAlignment = Alignment.Center) {
                if (onBack != null) IconButton(onClick = onBack, enabled = backEnabled) {
                    Icon(Icons.AutoMirrored.Outlined.ArrowBack, "上一步", tint = InkDark)
                }
            }
            Text("初次设置", color = InkMid, style = AppType.callout, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
            Text("${step.ordinal + 1} / ${WelcomeStep.entries.size}", color = InkGray,
                style = AppType.footnote.copy(fontFeatureSettings = AppType.TabularNumbers), modifier = Modifier.padding(end = 4.dp))
        }
        WelcomeProgressBar(step)
        Box(Modifier.weight(1f).fillMaxWidth()) { content() }
        Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(top = 8.dp, bottom = 16.dp)) {
            if (error != null) Text(error, color = MaterialTheme.colorScheme.error, style = AppType.caption,
                modifier = Modifier.padding(bottom = 8.dp))
            if (deferTeaching) {
                OutlinedButton(onClick = onNext, enabled = nextEnabled,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp), shape = AppShape.control,
                    border = BorderStroke(1.dp, HairlineStrong)) {
                    Text(nextLabel, style = AppType.headline, color = InkDark)
                }
            } else Button(onClick = onNext, enabled = nextEnabled, interactionSource = interaction,
                modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp).graphicsLayer { scaleX = scale; scaleY = scale },
                shape = AppShape.control,
                colors = ButtonDefaults.buttonColors(containerColor = BrandGreen, contentColor = Color.White,
                    disabledContainerColor = BrandGreen.copy(alpha = if (IsDark) 0.45f else 0.38f),
                    disabledContentColor = Color.White.copy(alpha = 0.85f))) {
                if (saving) CircularProgressIndicator(Modifier.size(20.dp), color = Color.White, strokeWidth = 2.dp)
                else {
                    AnimatedContent(nextLabel, transitionSpec = {
                        fadeIn(tween(140)) togetherWith fadeOut(tween(100))
                    }, label = "welcome-action-label") { label ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(label, style = AppType.headline)
                            Spacer(Modifier.width(10.dp))
                            Icon(Icons.AutoMirrored.Outlined.ArrowForward, null, Modifier.size(18.dp))
                        }
                    }
                }
            }
            val hint = when {
                servicePage -> "可以稍后登录"
                step == WelcomeStep.SERVICES -> "可跳过，之后也能添加"
                step == WelcomeStep.READY -> "之后可在“我的”中修改设置"
                else -> null
            }
            if (hint != null) Text(hint, color = InkGray, style = AppType.caption, textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(top = 10.dp))
        }
    }
}

@Composable
private fun WelcomeProgressBar(step: WelcomeStep) {
    val position by animateFloatAsState(step.ordinal.toFloat(), tween(360, easing = FastOutSlowInEasing), label = "welcome-step-marker")
    Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp)) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val width = (maxWidth - 24.dp) / WelcomeStep.entries.size
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                WelcomeStep.entries.forEach { _ ->
                    Box(Modifier.width(width).height(4.dp).clip(CircleShape).background(SurfaceMuted))
                }
            }
            Box(Modifier.offset(x = (width + 6.dp) * position).width(width).height(4.dp)
                .clip(CircleShape).background(BrandInk))
        }
        Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            WelcomeStep.entries.forEach { item -> Text(item.label, Modifier.weight(1f),
                color = if (item == step) BrandInk else InkGray, textAlign = TextAlign.Center,
                style = AppType.caption, fontWeight = if (item == step) FontWeight.SemiBold else FontWeight.Normal) }
        }
    }
}

@Composable
private fun WelcomeBody(step: WelcomeStep, title: String, subtitle: String, isService: Boolean,
    content: @Composable ColumnScope.() -> Unit) {
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val centered = !isService && step == WelcomeStep.INTRO
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).heightIn(min = maxHeight)
            .padding(horizontal = 20.dp, vertical = 24.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp, if (centered) Alignment.CenterVertically else Alignment.Top)) {
            if (step != WelcomeStep.INTRO) Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(title, color = InkDark, style = AppType.title1,
                        modifier = Modifier.weight(1f).semantics { heading() })
                    if (step == WelcomeStep.SERVICES && !isService) Pill("可选", Accents.Brand)
                }
                Text(subtitle, color = InkMid, style = AppType.body)
            }
            content()
        }
    }
}

@Composable
private fun WelcomeIntro() {
    IntroReveal(0, scale = true) {
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
            Image(painterResource(R.drawable.ic_app_logo), "泥石 App 图标", modifier = Modifier.size(128.dp))
        }
    }
    IntroReveal(70) {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(WelcomeStep.INTRO.title, color = InkDark, style = AppType.display,
                modifier = Modifier.fillMaxWidth().semantics { heading() }, textAlign = TextAlign.Center)
            Text(WelcomeStep.INTRO.subtitle, color = InkMid, style = AppType.body,
                modifier = Modifier.fillMaxWidth(), textAlign = TextAlign.Center)
        }
    }
    IntroReveal(140) {
        SettingsSection {
            WelcomeFeature("课程", "学习通同步与课表", Icons.Outlined.CalendarMonth, Accents.Brand)
            SettingsDivider()
            WelcomeFeature("喝水", "绑定常用饮水设备", Icons.Outlined.WaterDrop, Accents.Water)
            SettingsDivider()
            WelcomeFeature("洗衣", "扫码查看洗衣机与订单", Icons.Outlined.LocalLaundryService, Accents.Laundry)
            SettingsDivider()
            WelcomeFeature("快递", "汇总各平台取件码", Icons.Outlined.LocalShipping, Accents.Express)
        }
    }
}

@Composable
private fun IntroReveal(delayMillis: Long, scale: Boolean = false, content: @Composable () -> Unit) {
    var appeared by rememberSaveable { mutableStateOf(false) }
    val reveal = remember { Animatable(if (appeared) 1f else 0f) }
    LaunchedEffect(Unit) {
        if (!appeared) {
            appeared = true
            delay(delayMillis)
            reveal.animateTo(1f, tween(360, easing = FastOutSlowInEasing))
        }
    }
    Box(Modifier.fillMaxWidth().graphicsLayer {
        alpha = reveal.value
        translationY = (1f - reveal.value) * 16.dp.toPx()
        scaleX = if (scale) .96f + .04f * reveal.value else 1f
        scaleY = scaleX
    }) { content() }
}

@Composable
private fun WelcomeFeature(title: String, detail: String, icon: ImageVector, accent: Accent) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 13.dp), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        IconBadge(icon, accent, size = 36.dp, shape = RoundedCornerShape(11.dp))
        Column(Modifier.weight(1f)) {
            Text(title, color = InkDark, style = AppType.body, fontWeight = FontWeight.Medium)
            Text(detail, color = InkGray, style = AppType.caption)
        }
    }
}

@Composable
private fun TeachingSetup(state: MainUiState, model: MainViewModel, phase: TeachingPhase) {
    if (phase == TeachingPhase.READY) {
        LifeCard {
            IconBadge(Icons.Outlined.CheckCircle, Accents.Success, size = 48.dp)
            Spacer(Modifier.height(14.dp))
            Text(if (state.schedule != null) "已读取课表" else "教务账户已设置",
                color = InkDark, style = AppType.title2)
            Text(state.schedule?.student?.name?.takeIf { it.isNotBlank() } ?: maskAccount(state.settings.account),
                color = InkMid, style = AppType.body, modifier = Modifier.padding(top = 4.dp))
            Text(state.syncMessage ?: "可在“我的 → 同步与数据”中更新课表。",
                color = InkGray, style = AppType.caption, modifier = Modifier.padding(top = 8.dp))
        }
    } else {
        // Keep the same form in composition during the request so a failure does
        // not discard the typed account, password or local preference.
        AcademicLoginForm(model,
            submitLabel = if (phase == TeachingPhase.FAILED) "重试登录并同步" else "登录并导入课表与成绩",
            showError = phase == TeachingPhase.FAILED)
        SettingsHint("也可以先完成设置，之后再登录教务或导入学习通课表。")
    }
}

@Composable
private fun SetupAccountItem(title: String, icon: ImageVector, subtitle: String,
    connected: Boolean, busy: Boolean, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(enabled = !connected && !busy, role = Role.Button, onClick = onClick)
        .heightIn(min = 72.dp).padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        IconBadge(icon, if (connected) Accents.Success else Accents.Brand, size = 36.dp, shape = RoundedCornerShape(11.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, color = InkDark, style = AppType.body, fontWeight = FontWeight.Medium)
            Text(subtitle, color = InkGray, style = AppType.caption)
        }
        if (busy) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
        else if (connected) Icon(Icons.Outlined.CheckCircle, "已登录", tint = Accents.Success.fg, modifier = Modifier.size(22.dp))
        else Text("登录", color = BrandInk, style = AppType.callout, fontWeight = FontWeight.SemiBold,
            modifier = Modifier.clip(CircleShape).background(BrandGreenSoft).padding(horizontal = 14.dp, vertical = 6.dp))
    }
}

@Composable
private fun ReadyMark() {
    Box(Modifier.fillMaxWidth().padding(vertical = 8.dp), contentAlignment = Alignment.Center) {
        Box(Modifier.size(80.dp), contentAlignment = Alignment.Center) {
            Image(painterResource(R.drawable.ic_app_logo), null, modifier = Modifier.size(64.dp))
            Icon(Icons.Outlined.CheckCircle, "设置完成", tint = Accents.Success.fg,
                modifier = Modifier.align(Alignment.BottomEnd).size(24.dp).clip(CircleShape).background(CardWhite))
        }
    }
}

@Composable
private fun SetupStatus(title: String, status: String, connected: Boolean) {
    Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, color = InkDark, style = AppType.callout, modifier = Modifier.weight(1f))
        Text(status, color = if (connected) Accents.Success.fg else InkGray, style = AppType.callout)
    }
}
