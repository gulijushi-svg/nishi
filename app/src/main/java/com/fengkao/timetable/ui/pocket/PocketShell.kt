package com.fengkao.timetable.ui.pocket

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Clear
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.Search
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fengkao.timetable.data.pocket.PocketIdentity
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
        val route = stack.last()
        val context = LocalContext.current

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
                onRefresh = if (state.loggedIn) refreshHandler(route, tab, model) else null,
            )
            if (state.busy && screenNeedsSpinner(route, tab, state)) {
                LinearProgressIndicator(Modifier.fillMaxWidth())
            }
            Box(Modifier.weight(1f)) {
                when {
                    !state.loggedIn -> LoginPage(model, state)
                    route == "root" && tab == 0 -> FeedPage(state, model, onOpen = { stack = stack + it })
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
private fun TopBar(title: String, onBack: () -> Unit, onRefresh: (() -> Unit)? = null) {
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
        if (onRefresh != null) {
            IconButton(onClick = onRefresh) { Icon(Icons.Outlined.Refresh, "刷新", tint = InkMid) }
        }
    }
}

@Composable
private fun LoginPage(model: PocketViewModel, state: PocketUiState) {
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
            "学校已固定为${PocketIdentity.SCHOOL_NAME}。学号默认预填教务学号，不对时可直接改成实际的 PU 口袋账号，再输入密码。",
            color = InkMid,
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
private fun FeedPage(state: PocketUiState, model: PocketViewModel, onOpen: (String) -> Unit) {
    var query by rememberSaveable { mutableStateOf("") }
    val context = LocalContext.current
    Column(Modifier.fillMaxSize()) {
        Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                label = { Text("搜索活动") },
                singleLine = true,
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
                modifier = Modifier.fillMaxWidth(),
            )
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected = false, onClick = { onOpen("tribes") }, label = { Text("二课部落") })
                FilterChip(selected = false, onClick = { onOpen("calendar") }, label = { Text("活动日历") })
                FilterChip(selected = false, onClick = { onOpen("scan") }, label = { Text("扫码签到") })
                FilterChip(selected = false, onClick = { onOpen("mine:1") }, label = { Text("我的活动") })
                FilterChip(selected = false, onClick = { onOpen("messages") }, label = { Text("消息") })
            }
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                pocketH5Pages().forEach { page ->
                    FilterChip(
                        selected = false,
                        onClick = { WebActivity.open(context, page.url, page.name) },
                        label = { Text(page.name) },
                    )
                }
            }
        }
        PullToRefreshBox(
            isRefreshing = state.busy && state.activities.isNotEmpty(),
            onRefresh = { model.loadActivities(reset = true) },
            modifier = Modifier.weight(1f),
        ) {
            LazyColumn(
                Modifier.fillMaxSize().padding(horizontal = 16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = PaddingValues(top = 10.dp, bottom = 24.dp),
            ) {
                state.message?.let { message ->
                    item(key = "note") {
                        PocketNote(
                            message = message,
                            error = state.error,
                            onDismiss = model::dismissMessage,
                            actionLabel = if (state.error) "重试" else null,
                            onAction = if (state.error) ({ model.loadActivities(reset = true) }) else null,
                        )
                    }
                }
                if (state.activities.isEmpty() && !state.busy) {
                    item(key = "empty") {
                        PocketEmptyBlock(
                            title = "暂无活动",
                            hint = if (query.isNotBlank()) "换个关键词试试" else "下拉或点下方重试",
                            retryLabel = "重新加载",
                            onRetry = { model.loadActivities(reset = true) },
                        )
                    }
                }
                items(state.activities, key = { it.id }, contentType = { "activity" }) { activity ->
                    ActivityRow(activity) { onOpen("detail:${activity.id}") }
                }
                if (state.activitiesMore) {
                    item(key = "more") {
                        TextButton(
                            onClick = { model.loadActivities(reset = false) },
                            enabled = !state.busy,
                            modifier = Modifier.fillMaxWidth(),
                        ) { Text("加载更多") }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MinePage(state: PocketUiState, model: PocketViewModel, onOpen: (String) -> Unit) {
    PullToRefreshBox(
        isRefreshing = state.busy,
        onRefresh = model::loadStats,
        modifier = Modifier.fillMaxSize(),
    ) {
        LazyColumn(
            Modifier.fillMaxSize().padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
            contentPadding = PaddingValues(top = 8.dp, bottom = 24.dp),
        ) {
            item(key = "who") {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        state.realname.ifBlank { state.userName }.ifBlank { "同学" },
                        color = Ink,
                        fontSize = 22.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    Text("${state.schoolName} · ${state.account.ifBlank { state.userName }}", color = InkMid, fontSize = 13.sp)
                }
            }
            state.message?.let { message ->
                item(key = "note") { PocketNote(message, state.error, model::dismissMessage) }
            }
            item(key = "stats") {
                Surface(
                    color = CardBg,
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(0.5.dp, CardBorder),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        StatLine("实践学时", state.stats.credit.ifBlank { "—" })
                        StatLine("诚信度", state.stats.cx.ifBlank { "—" })
                        StatLine("PU 银豆", state.stats.puAmount.ifBlank { "—" })
                    }
                }
            }
            item(key = "todos") {
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = false, onClick = { onOpen("todo:signInTodo") }, label = { Text("待签到 ${state.stats.signIn}") })
                    FilterChip(selected = false, onClick = { onOpen("todo:signOutTodo") }, label = { Text("待签退 ${state.stats.signOut}") })
                    FilterChip(selected = false, onClick = { onOpen("todo:evaluate") }, label = { Text("待评价 ${state.stats.evaluate}") })
                }
            }
            item(key = "tools") {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { onOpen("calendar") }) { Text("活动日历") }
                    OutlinedButton(onClick = { onOpen("scan") }) { Text("扫码签到") }
                }
            }
            items(
                listOf("我的活动" to "mine:1", "我的收藏" to "collects", "消息" to "messages", "二课部落" to "tribes"),
                key = { it.second },
            ) { (label, route) ->
                Surface(
                    onClick = { onOpen(route) },
                    color = CardBg,
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(0.5.dp, CardBorder),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(label, Modifier.weight(1f), color = Ink, fontSize = 16.sp)
                        Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, null, tint = InkMid)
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
private fun StatLine(label: String, value: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, color = InkMid, fontSize = 14.sp)
        Text(value, color = Ink, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
    }
}
