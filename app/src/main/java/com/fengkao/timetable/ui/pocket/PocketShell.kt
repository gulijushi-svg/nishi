package com.fengkao.timetable.ui.pocket

import android.content.ClipboardManager
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.Assignment
import androidx.compose.material.icons.automirrored.outlined.EventNote
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Clear
import androidx.compose.material.icons.outlined.Flag
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material.icons.outlined.LocationOn
import androidx.compose.material.icons.outlined.MonetizationOn
import androidx.compose.material.icons.outlined.Newspaper
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material.icons.outlined.RateReview
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Star
import androidx.compose.material.icons.outlined.Verified
import androidx.compose.material.icons.outlined.WorkspacePremium
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fengkao.timetable.data.pocket.PocketIdentity
import com.fengkao.timetable.data.pocket.PocketLinks
import com.fengkao.timetable.data.pocket.pocketH5Pages
import com.fengkao.timetable.ui.navigation.LocalPageActive

private val MY_TABS = listOf(
    1 to "未开始",
    2 to "进行中",
    5 to "待审核",
    3 to "已结束",
    4 to "已完结",
)

@Composable
fun PocketApp(pendingActivityId: Long?, onActivityOpened: () -> Unit, onExit: () -> Unit) {
    MaterialTheme(colorScheme = pocketColors()) {
        val model: PocketViewModel = viewModel()
        val state by model.state.collectAsStateWithLifecycle()
        var stack by rememberSaveable { mutableStateOf(listOf("root")) }
        var tab by rememberSaveable { mutableIntStateOf(0) }
        var showLinkDialog by rememberSaveable { mutableStateOf(false) }
        val route = stack.last()
        val context = LocalContext.current

        LifecycleResumeEffect(model) {
            model.syncSession()
            onPauseOrDispose {}
        }
        LaunchedEffect(pendingActivityId) {
            val id = pendingActivityId ?: return@LaunchedEffect
            stack = listOf("root", "detail:$id")
            onActivityOpened()
        }
        LaunchedEffect(state.loggedIn, route, tab) {
            if (!state.loggedIn) return@LaunchedEffect
            when {
                route == "root" && tab == 0 -> model.ensureActivities()
                route == "root" && tab == 1 -> model.ensureStats()
                route == "calendar" || route == "scan" -> Unit
                route == "tribes" -> model.ensureTribes()
                route.startsWith("tribe:") -> model.openTribe(route.substringAfter(":").toLongOrNull() ?: return@LaunchedEffect)
                route.startsWith("detail:") -> model.openActivity(route.substringAfter(":").toLongOrNull() ?: return@LaunchedEffect)
                route.startsWith("news:") -> model.loadNotices(route.substringAfter(":").toLongOrNull() ?: return@LaunchedEffect, reset = true)
                route.startsWith("members:") -> model.loadMembers(route.substringAfter(":").toLongOrNull() ?: return@LaunchedEffect, reset = true)
                route.startsWith("signlog:") -> model.loadSignRecord(route.substringAfter(":").toLongOrNull() ?: return@LaunchedEffect)
                route == "messages" -> model.ensureMessages()
                route.startsWith("mine:") -> {
                    val type = route.substringAfter(":").toIntOrNull() ?: 1
                    model.ensureMyActivities(type, MY_TABS.firstOrNull { it.first == type }?.second ?: "我的活动")
                }
                route.startsWith("todo:") -> {
                    val name = route.substringAfter(":")
                    model.ensureTodo(name, todoTitle(name))
                }
                route == "collects" -> model.ensureCollects()
            }
        }
        // 仅在首页 Tab 处于激活态时拦截返回键，避免切换到其他 Tab 后劫持系统返回。
        BackHandler(enabled = LocalPageActive.current) {
            if (state.loggedIn && stack.size > 1) stack = stack.dropLast(1) else onExit()
        }

        val showBottomNav = state.loggedIn && route == "root"
        Column(
            Modifier
                .fillMaxSize()
                .background(PageBg)
                .statusBarsPadding(),
        ) {
            TopBar(
                title = if (state.loggedIn) titleFor(route, state.listTitle) else "PU口袋",
                onBack = {
                    if (state.loggedIn && stack.size > 1) stack = stack.dropLast(1) else onExit()
                },
                onOpenLink = if (state.loggedIn && route == "root") ({ showLinkDialog = true }) else null,
                onRefresh = if (state.loggedIn) refreshHandler(route, tab, model) else null,
            )
            if (state.busy && screenNeedsSpinner(route, tab, state)) {
                LinearProgressIndicator(Modifier.fillMaxWidth())
            }
            Box(Modifier.weight(1f)) {
                when {
                    !state.loggedIn -> LoginPage(model, state, openingShared = route.startsWith("detail:"))
                    route == "root" && tab == 0 -> FeedPage(
                        state = state,
                        model = model,
                        onOpen = { stack = stack + it },
                        onOpenLinkDialog = { showLinkDialog = true },
                    )
                    route == "root" && tab == 1 -> MinePage(state, model, onOpen = { stack = stack + it })
                    route == "calendar" -> CalendarPage(state, model, onOpen = { stack = stack + "detail:$it" })
                    route == "scan" -> StaffScanPage(
                        state = state,
                        model = model,
                        onOpenActivity = { stack = stack + "detail:$it" },
                        onOpenWeb = { url, title -> WebActivity.open(context, url, title) },
                    )
                    route == "tribes" -> TribeListPage(state, model, onOpen = { stack = stack + "tribe:$it" })
                    route.startsWith("tribe:") -> TribeDetailPage(
                        state = state,
                        model = model,
                        tribeId = route.substringAfter(":").toLongOrNull() ?: 0L,
                    )
                    route.startsWith("detail:") -> ActivityDetailPage(
                        state = state,
                        model = model,
                        activityId = route.substringAfter(":").toLongOrNull() ?: 0L,
                        onOpen = { stack = stack + it },
                    )
                    route.startsWith("news:") -> NoticePage(state, model, route.substringAfter(":").toLongOrNull() ?: 0L)
                    route.startsWith("members:") -> MemberPage(state, model, route.substringAfter(":").toLongOrNull() ?: 0L)
                    route.startsWith("signlog:") -> SignRecordPage(state, model, route.substringAfter(":").toLongOrNull() ?: 0L)
                    route == "messages" -> MessagePage(state, model)
                    route.startsWith("sign:") -> SignPage(
                        route = route,
                        state = state,
                        model = model,
                        onDone = { stack = stack.dropLast(1) },
                    )
                    route.startsWith("evaluate:") -> EvaluatePage(
                        route = route,
                        state = state,
                        model = model,
                        onDone = { stack = stack.dropLast(1) },
                    )
                    else -> ActivityListPage(
                        title = state.listTitle,
                        items = state.listItems,
                        more = state.listMore,
                        busy = state.busy,
                        message = state.message,
                        error = state.error,
                        onDismissMessage = model::dismissMessage,
                        tabs = if (route.startsWith("mine:")) MY_TABS else emptyList(),
                        selected = route.substringAfter(":").toIntOrNull(),
                        onSelect = { type -> stack = stack.dropLast(1) + "mine:$type" },
                        onOpen = { stack = stack + "detail:$it" },
                        onMore = {
                            when {
                                route.startsWith("mine:") -> model.loadMyActivities(
                                    route.substringAfter(":").toIntOrNull() ?: 1,
                                    state.listTitle,
                                    reset = false,
                                )
                                route.startsWith("todo:") -> model.loadTodo(route.substringAfter(":"), state.listTitle, reset = false)
                                route == "collects" -> model.loadCollects(reset = false)
                            }
                        },
                    )
                }
            }
            if (showBottomNav) {
                HorizontalDivider(thickness = 0.5.dp, color = CardBorder)
                NavigationBar(containerColor = CardBg) {
                    NavigationBarItem(
                        selected = tab == 0,
                        onClick = { tab = 0 },
                        icon = { Icon(Icons.Outlined.School, contentDescription = null) },
                        label = { Text("第二课堂") },
                    )
                    NavigationBarItem(
                        selected = tab == 1,
                        onClick = { tab = 1 },
                        icon = { Icon(Icons.Outlined.Person, contentDescription = null) },
                        label = { Text("我的") },
                    )
                }
            }
        }
        if (showLinkDialog) {
            PasteActivityLinkDialog(
                onDismiss = { showLinkDialog = false },
                onOpenActivity = { id ->
                    showLinkDialog = false
                    stack = stack + "detail:$id"
                },
            )
        }
    }
}

private fun refreshHandler(route: String, tab: Int, model: PocketViewModel): (() -> Unit)? = when {
    route == "root" && tab == 0 -> ({ model.loadActivities(reset = true) })
    route == "root" && tab == 1 -> ({ model.loadStats() })
    route == "tribes" -> ({ model.loadTribes(reset = true) })
    route == "messages" -> ({ model.loadMessages(reset = true) })
    route.startsWith("detail:") -> route.substringAfter(":").toLongOrNull()?.let { id -> { model.openActivity(id, forceRefresh = true) } }
    route.startsWith("tribe:") -> route.substringAfter(":").toLongOrNull()?.let { id -> { model.openTribe(id) } }
    route.startsWith("news:") -> route.substringAfter(":").toLongOrNull()?.let { id -> { model.loadNotices(id, reset = true) } }
    route.startsWith("members:") -> route.substringAfter(":").toLongOrNull()?.let { id -> { model.loadMembers(id, reset = true) } }
    route.startsWith("signlog:") -> route.substringAfter(":").toLongOrNull()?.let { id -> { model.loadSignRecord(id) } }
    route == "scan" -> ({ model.loadCanSign() })
    else -> null
}

private fun titleFor(route: String, listTitle: String): String = when {
    route == "root" -> "PU口袋"
    route == "calendar" -> "活动日历"
    route == "scan" -> "扫码签到"
    route == "tribes" -> "二课部落"
    route.startsWith("tribe:") -> "部落"
    route.startsWith("detail:") -> "活动详情"
    route.startsWith("news:") -> "活动公告"
    route.startsWith("members:") -> "全部成员"
    route.startsWith("signlog:") -> "签到记录"
    route == "messages" -> "消息"
    route.startsWith("sign:") -> if (route.endsWith(":out")) "签退" else "签到"
    route.startsWith("evaluate:") -> "评价"
    else -> listTitle.ifBlank { "PU口袋" }
}

private fun screenNeedsSpinner(route: String, tab: Int, state: PocketUiState): Boolean = when {
    route == "root" && tab == 0 -> state.activities.isEmpty()
    route == "root" && tab == 1 -> false
    route == "calendar" || route == "scan" -> false
    route.startsWith("detail:") -> state.detail == null
    route == "tribes" -> state.tribes.isEmpty()
    route.startsWith("tribe:") -> state.tribe == null
    route == "messages" -> state.messages.isEmpty()
    route.startsWith("news:") -> state.notices.isEmpty()
    route.startsWith("members:") -> state.members.isEmpty()
    route.startsWith("signlog:") -> state.signRecord == null
    route.startsWith("sign:") || route.startsWith("evaluate:") -> true
    else -> state.listItems.isEmpty()
}

private fun todoTitle(name: String) = when (name) {
    "signInTodo" -> "待签到"
    "signOutTodo" -> "待签退"
    "evaluate" -> "待评价"
    else -> "待办"
}

@Composable
private fun TopBar(
    title: String,
    onBack: () -> Unit,
    onOpenLink: (() -> Unit)? = null,
    onRefresh: (() -> Unit)? = null,
) {
    Row(
        Modifier.fillMaxWidth().padding(start = 4.dp, end = 8.dp, top = 6.dp, bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, "返回", tint = Ink) }
        Text(
            title,
            color = Ink,
            fontSize = 21.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.weight(1f).semantics { heading() },
        )
        if (onOpenLink != null) {
            IconButton(onClick = onOpenLink) { Icon(Icons.Outlined.Link, "通过链接打开活动", tint = InkMid) }
        }
        if (onRefresh != null) {
            IconButton(onClick = onRefresh) { Icon(Icons.Outlined.Refresh, "刷新", tint = InkMid) }
        }
    }
}

@Composable
private fun LoginPage(model: PocketViewModel, state: PocketUiState, openingShared: Boolean = false) {
    var account by rememberSaveable { mutableStateOf(state.account) }
    var password by rememberSaveable { mutableStateOf("") }
    var code by rememberSaveable { mutableStateOf("") }
    var showPassword by rememberSaveable { mutableStateOf(false) }

    // 仅在输入框为空时同步预填学号，绝不在登录失败或短信挑战时覆盖用户输入。
    LaunchedEffect(state.account) {
        if (account.isBlank() && state.account.isNotBlank()) account = state.account
    }

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .imePadding()
            .navigationBarsPadding()
            .padding(horizontal = 20.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            "连接 PU 口袋",
            color = Ink,
            fontSize = 26.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.semantics { heading() },
        )
        Text(
            if (openingShared) {
                "登录 PU 口袋后会自动打开你点开的这场活动。学校已固定为${PocketIdentity.SCHOOL_NAME}，学号可改成实际的 PU 口袋账号。"
            } else {
                "学校已固定为${PocketIdentity.SCHOOL_NAME}。学号默认预填教务学号，不对时可直接改成实际的 PU 口袋账号，再输入密码。"
            },
            color = if (openingShared) Brand else InkMid,
            fontSize = 14.sp,
            lineHeight = 20.sp,
        )
        OutlinedTextField(
            value = PocketIdentity.SCHOOL_NAME,
            onValueChange = {},
            enabled = false,
            label = { Text("学校") },
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = account,
            onValueChange = { account = it.trim() },
            enabled = !state.needsSms && !state.busy,
            label = { Text("账号") },
            placeholder = { Text("学号或手机号") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
            modifier = Modifier.fillMaxWidth(),
        )
        if (state.needsSms) {
            Text("验证码将发到 ${maskPocketPhone(state.smsPhone)}", color = InkMid, fontSize = 13.sp)
            OutlinedTextField(
                value = code,
                onValueChange = { code = it.filter(Char::isDigit).take(6) },
                label = { Text("短信验证码") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = {
                    if (!state.busy && code.length >= 4) model.submitSms(code)
                }),
                modifier = Modifier.fillMaxWidth(),
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = model::sendCode, enabled = !state.busy) { Text("发送验证码") }
                Button(
                    onClick = { model.submitSms(code) },
                    enabled = !state.busy && code.length >= 4,
                    modifier = Modifier.weight(1f),
                ) {
                    if (state.busy) {
                        CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                    } else {
                        Text("验证并登录")
                    }
                }
            }
            TextButton(
                onClick = {
                    code = ""
                    model.cancelSms()
                },
                enabled = !state.busy,
            ) { Text("返回账号密码登录") }
        } else {
            OutlinedTextField(
                value = password,
                onValueChange = { password = it },
                label = { Text("密码") },
                singleLine = true,
                visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = {
                    if (!state.busy && account.isNotBlank() && password.isNotBlank()) model.login(account, password)
                }),
                trailingIcon = {
                    TextButton(onClick = { showPassword = !showPassword }) { Text(if (showPassword) "隐藏" else "显示") }
                },
                modifier = Modifier.fillMaxWidth(),
            )
            Button(
                onClick = { model.login(account, password) },
                enabled = !state.busy && account.isNotBlank() && password.isNotBlank(),
                modifier = Modifier.fillMaxWidth(),
            ) {
                if (state.busy) {
                    CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                } else {
                    Text("登录")
                }
            }
        }
        state.message?.let { PocketNote(it, state.error, model::dismissMessage) }
        Text("密码与会话仅使用本机密钥库加密保存，不上传到任何第三方服务器。", color = InkGray, fontSize = 12.sp)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FeedPage(
    state: PocketUiState,
    model: PocketViewModel,
    onOpen: (String) -> Unit,
    onOpenLinkDialog: () -> Unit,
) {
    var query by rememberSaveable { mutableStateOf("") }
    val context = LocalContext.current
    Column(Modifier.fillMaxSize()) {
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text("搜索活动名称") },
            singleLine = true,
            shape = RoundedCornerShape(14.dp),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { model.searchActivities(query) }),
            trailingIcon = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (query.isNotEmpty()) {
                        IconButton(onClick = {
                            query = ""
                            model.searchActivities("")
                        }) { Icon(Icons.Outlined.Clear, "清空", tint = InkMid) }
                    }
                    IconButton(onClick = { model.searchActivities(query) }) {
                        Icon(Icons.Outlined.Search, "搜索", tint = Brand)
                    }
                }
            },
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
        )
        PullToRefreshBox(
            isRefreshing = state.busy && state.activities.isNotEmpty(),
            onRefresh = { model.loadActivities(reset = true) },
            modifier = Modifier.weight(1f),
        ) {
            LazyColumn(
                Modifier.fillMaxSize(),
                verticalArrangement = Arrangement.spacedBy(12.dp),
                contentPadding = PaddingValues(top = 8.dp, bottom = 24.dp),
            ) {
                item(key = "dock") {
                    Surface(
                        color = CardBg,
                        shape = RoundedCornerShape(18.dp),
                        border = BorderStroke(0.5.dp, CardBorder),
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                    ) {
                        Row(
                            Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 12.dp),
                            horizontalArrangement = Arrangement.SpaceEvenly,
                        ) {
                            PocketDockTile("二课部落", Icons.Outlined.Groups, AccentIndigo, Modifier.weight(1f)) { onOpen("tribes") }
                            PocketDockTile("活动日历", Icons.Outlined.CalendarMonth, AccentBlue, Modifier.weight(1f)) { onOpen("calendar") }
                            PocketDockTile("扫码签到", Icons.Outlined.QrCodeScanner, Brand, Modifier.weight(1f)) { onOpen("scan") }
                            PocketDockTile("我的活动", Icons.AutoMirrored.Outlined.EventNote, DotAccent, Modifier.weight(1f)) { onOpen("mine:1") }
                            PocketDockTile("消息", Icons.Outlined.Notifications, AccentRed, Modifier.weight(1f)) { onOpen("messages") }
                        }
                    }
                }
                item(key = "h5") {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState())
                            .padding(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        PocketServicePill("粘贴链接", Icons.Outlined.Link, Brand, onOpenLinkDialog)
                        pocketH5Pages().forEach { page ->
                            val (icon, tint) = h5Meta(page.code)
                            PocketServicePill(page.name, icon, tint) { WebActivity.open(context, page.url, page.name) }
                        }
                    }
                }
                state.message?.let { message ->
                    item(key = "note") {
                        Box(Modifier.padding(horizontal = 16.dp)) {
                            PocketNote(
                                message = message,
                                error = state.error,
                                onDismiss = model::dismissMessage,
                                actionLabel = if (state.error) "重试" else null,
                                onAction = if (state.error) ({ model.loadActivities(reset = true) }) else null,
                            )
                        }
                    }
                }
                item(key = "section-header") {
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            if (query.isBlank()) "校园活动" else "搜索结果",
                            color = Ink,
                            fontSize = 16.sp,
                            fontWeight = FontWeight.Bold,
                        )
                        if (state.activities.isNotEmpty()) {
                            Text("${state.activities.size} 场", color = InkMid, fontSize = 13.sp)
                        }
                    }
                }
                if (state.activities.isEmpty() && !state.busy) {
                    item(key = "empty") {
                        Box(Modifier.padding(horizontal = 16.dp)) {
                            PocketEmptyBlock(
                                title = "暂无活动",
                                hint = if (query.isNotBlank()) "换个关键词试试" else "下拉或点下方重试",
                                retryLabel = "重新加载",
                                onRetry = { model.loadActivities(reset = true) },
                            )
                        }
                    }
                }
                items(state.activities, key = { it.id }, contentType = { "activity" }) { activity ->
                    Box(Modifier.padding(horizontal = 16.dp)) {
                        ActivityRow(activity) { onOpen("detail:${activity.id}") }
                    }
                }
                if (state.activitiesMore) {
                    item(key = "more") {
                        OutlinedButton(
                            onClick = { model.loadActivities(reset = false) },
                            enabled = !state.busy,
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                        ) { Text("加载更多活动") }
                    }
                }
            }
        }
    }
}

@Composable
private fun PocketDockTile(
    label: String,
    icon: ImageVector,
    tint: Color,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .padding(vertical = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        PocketIconBadge(icon = icon, tint = tint, sizeDp = 38)
        Text(label, color = Ink, fontSize = 11.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun PocketServicePill(
    label: String,
    icon: ImageVector,
    tint: Color,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        color = CardBg,
        shape = CircleShape,
        border = BorderStroke(0.5.dp, CardBorder),
    ) {
        Row(
            Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(15.dp))
            Text(label, color = Ink, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
        }
    }
}

private fun h5Meta(code: String): Pair<ImageVector, Color> = when (code) {
    "apply" -> Icons.Outlined.WorkspacePremium to AccentIndigo
    "nationwide_activity" -> Icons.Outlined.AutoAwesome to DotAccent
    "youthnews" -> Icons.Outlined.Newspaper to AccentBlue
    "survey" -> Icons.AutoMirrored.Outlined.Assignment to AccentTeal
    else -> Icons.Outlined.Link to AccentBlue
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MinePage(state: PocketUiState, model: PocketViewModel, onOpen: (String) -> Unit) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    var directOpenEnabled by remember { mutableStateOf(PocketLinkSettings.isDirectOpenEnabled(context)) }
    DisposableEffect(lifecycleOwner, context) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                directOpenEnabled = PocketLinkSettings.isDirectOpenEnabled(context)
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }
    val displayName = state.realname.ifBlank { state.userName }.ifBlank { "同学" }
    PullToRefreshBox(
        isRefreshing = state.busy,
        onRefresh = model::loadStats,
        modifier = Modifier.fillMaxSize(),
    ) {
        LazyColumn(
            Modifier.fillMaxSize().padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            contentPadding = PaddingValues(top = 8.dp, bottom = 24.dp),
        ) {
            item(key = "who") {
                Surface(
                    color = CardBg,
                    shape = RoundedCornerShape(18.dp),
                    border = BorderStroke(0.5.dp, CardBorder),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(
                        Modifier.padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Box(
                            Modifier.size(48.dp).clip(CircleShape).background(BrandSoft),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                displayName.firstOrNull()?.toString() ?: "P",
                                color = OnBrandSoft,
                                fontSize = 20.sp,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Text(displayName, color = Ink, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                            Text(
                                "${state.schoolName} · ${state.account.ifBlank { state.userName }}",
                                color = InkMid,
                                fontSize = 12.sp,
                            )
                        }
                    }
                }
            }
            state.message?.let { message ->
                item(key = "note") { PocketNote(message, state.error, model::dismissMessage) }
            }
            item(key = "stats") {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    PocketKpiTile("实践学时", state.stats.credit.ifBlank { "—" }, "第二课堂", Icons.Outlined.School, AccentIndigo, Modifier.weight(1f))
                    PocketKpiTile("诚信度", state.stats.cx.ifBlank { "—" }, "当前评级", Icons.Outlined.Verified, AccentTeal, Modifier.weight(1f))
                    PocketKpiTile("PU 银豆", state.stats.puAmount.ifBlank { "—" }, "账户余额", Icons.Outlined.MonetizationOn, DotAccent, Modifier.weight(1f))
                }
            }
            item(key = "todos") {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    PocketTodoTile("待签到", state.stats.signIn, Icons.Outlined.LocationOn, Brand, Modifier.weight(1f)) { onOpen("todo:signInTodo") }
                    PocketTodoTile("待签退", state.stats.signOut, Icons.Outlined.Flag, DotAccent, Modifier.weight(1f)) { onOpen("todo:signOutTodo") }
                    PocketTodoTile("待评价", state.stats.evaluate, Icons.Outlined.RateReview, AccentBlue, Modifier.weight(1f)) { onOpen("todo:evaluate") }
                }
            }
            item(key = "menu") {
                Surface(
                    color = CardBg,
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(0.5.dp, CardBorder),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    val menuItems = listOf(
                        Triple("我的活动", Icons.AutoMirrored.Outlined.EventNote to DotAccent, "mine:1"),
                        Triple("我的收藏", Icons.Outlined.Star to DotAccent, "collects"),
                        Triple("活动日历", Icons.Outlined.CalendarMonth to AccentBlue, "calendar"),
                        Triple("扫码签到", Icons.Outlined.QrCodeScanner to Brand, "scan"),
                        Triple("二课部落", Icons.Outlined.Groups to AccentIndigo, "tribes"),
                        Triple("消息通知", Icons.Outlined.Notifications to AccentRed, "messages"),
                    )
                    Column {
                        menuItems.forEachIndexed { index, (label, iconTint, route) ->
                            if (index > 0) HorizontalDivider(Modifier.padding(start = 56.dp), thickness = 0.5.dp, color = CardBorder)
                            Row(
                                Modifier
                                    .fillMaxWidth()
                                    .clickable { onOpen(route) }
                                    .padding(horizontal = 14.dp, vertical = 12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                PocketIconBadge(iconTint.first, iconTint.second, sizeDp = 30)
                                Text(label, Modifier.weight(1f), color = Ink, fontSize = 15.sp, fontWeight = FontWeight.Medium)
                                Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, null, tint = InkGray)
                            }
                        }
                    }
                }
            }
            if (directOpenEnabled != null) {
                item(key = "direct-open") {
                    val enabled = directOpenEnabled == true
                    Surface(
                        onClick = { PocketLinkSettings.openDefaultLinkSettings(context) },
                        color = CardBg,
                        shape = RoundedCornerShape(16.dp),
                        border = BorderStroke(0.5.dp, CardBorder),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            Modifier.padding(14.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            PocketIconBadge(Icons.Outlined.Link, if (enabled) Brand else AccentBlue, sizeDp = 32)
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Text("点活动链接直接进泥石", color = Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                                Text(
                                    if (enabled) {
                                        "已授权接管 h5.pocketuni.net（微信内点「用浏览器打开」或分享给泥石即可直达）"
                                    } else {
                                        "在系统「默认打开 → 添加链接」勾选 h5.pocketuni.net 即可一点直跳泥石"
                                    },
                                    color = InkMid,
                                    fontSize = 12.sp,
                                    lineHeight = 17.sp,
                                )
                            }
                            PocketPill(if (enabled) "已开启" else "去设置", tint = if (enabled) Brand else AccentBlue)
                            Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, null, tint = InkGray)
                        }
                    }
                }
            }
            item(key = "logout") {
                OutlinedButton(onClick = model::logout, modifier = Modifier.fillMaxWidth()) { Text("退出登录") }
            }
        }
    }
}

@Composable
private fun PocketKpiTile(
    title: String,
    value: String,
    subtitle: String,
    icon: ImageVector,
    tint: Color,
    modifier: Modifier = Modifier,
) {
    Surface(
        color = CardBg,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(0.5.dp, CardBorder),
        modifier = modifier,
    ) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                PocketIconBadge(icon, tint, sizeDp = 24)
                Text(title, color = InkMid, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Text(value, color = Ink, fontSize = 18.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(subtitle, color = InkGray, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun PocketTodoTile(
    title: String,
    count: Int,
    icon: ImageVector,
    tint: Color,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    val activeTint = if (count > 0) tint else InkGray
    Surface(
        onClick = onClick,
        color = CardBg,
        shape = RoundedCornerShape(14.dp),
        border = BorderStroke(0.5.dp, CardBorder),
        modifier = modifier,
    ) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                PocketIconBadge(icon, activeTint, sizeDp = 26)
                Text(count.toString(), color = activeTint, fontSize = 18.sp, fontWeight = FontWeight.Bold)
            }
            Text(title, color = Ink, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
        }
    }
}

@Composable
private fun PasteActivityLinkDialog(
    onDismiss: () -> Unit,
    onOpenActivity: (Long) -> Unit,
) {
    val context = LocalContext.current
    var input by rememberSaveable { mutableStateOf("") }
    var error by rememberSaveable { mutableStateOf<String?>(null) }

    fun readClipboardText(): String? = runCatching {
        val manager = context.getSystemService(ClipboardManager::class.java)
        manager?.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString()
    }.getOrNull()

    LaunchedEffect(Unit) {
        if (input.isBlank()) {
            val clip = readClipboardText()
            if (PocketLinks.extractActivityId(clip) != null) {
                input = clip.orEmpty().trim()
            }
        }
    }

    fun submit() {
        val id = PocketLinks.extractActivityId(input)
        if (id != null) {
            error = null
            onOpenActivity(id)
        } else {
            error = "未识别到有效的 PU 活动链接（支持 h5.pocketuni.net、puapp://、nishi:// 或包含链接的分享文案）"
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("通过链接打开活动") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    "粘贴 PU 口袋活动分享链接或整段微信/QQ 分享文字，即可直接跳到对应活动详情页。",
                    color = InkMid,
                    fontSize = 13.sp,
                    lineHeight = 18.sp,
                )
                OutlinedTextField(
                    value = input,
                    onValueChange = {
                        input = it
                        error = null
                    },
                    label = { Text("活动链接或分享文案") },
                    placeholder = { Text("https://h5.pocketuni.net/share/activityDetail?...") },
                    maxLines = 4,
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton(onClick = {
                        val clip = readClipboardText()?.trim().orEmpty()
                        if (clip.isNotEmpty()) {
                            input = clip
                            error = null
                        } else {
                            error = "剪贴板为空"
                        }
                    }) { Text("粘贴剪贴板") }
                    if (input.isNotEmpty()) {
                        TextButton(onClick = {
                            input = ""
                            error = null
                        }) { Text("清空") }
                    }
                }
                error?.let {
                    Text(it, color = MaterialTheme.colorScheme.error, fontSize = 12.sp, lineHeight = 17.sp)
                }
            }
        },
        confirmButton = {
            Button(onClick = ::submit, enabled = input.isNotBlank()) { Text("打开活动") }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("取消") }
        },
    )
}
