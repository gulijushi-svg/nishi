package com.fengkao.timetable.ui.pocket

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fengkao.timetable.data.pocket.PocketActivity
import com.fengkao.timetable.data.pocket.PocketIdentity
import com.fengkao.timetable.data.pocket.pocketShortcuts
import com.fengkao.timetable.ui.navigation.LocalPageActive
import com.fengkao.timetable.ui.theme.BrandGreenSoft
import com.fengkao.timetable.ui.theme.CampusCard
import com.fengkao.timetable.ui.theme.CampusCardEdge
import com.fengkao.timetable.ui.theme.CardWhite
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkGray
import com.fengkao.timetable.ui.theme.InkMid
import com.fengkao.timetable.ui.theme.bottomBarClearance
import com.fengkao.timetable.ui.theme.campusBackground

private val MY_ACTIVITY_TABS = listOf(
    5 to "待审核",
    1 to "未开始",
    2 to "进行中",
    3 to "已结束",
    4 to "已完结",
)

@Composable
fun PocketHomeCard(studentId: String, onClick: () -> Unit) {
    val model: PocketViewModel = viewModel()
    val state by model.state.collectAsStateWithLifecycle()
    LaunchedEffect(studentId) { model.bindStudent(studentId) }
    val subtitle = when {
        state.loggedIn -> {
            val who = state.realname.ifBlank { state.userName }.ifBlank { "已登录" }
            "$who · 活动、部落和消息"
        }
        studentId.isBlank() -> "先登录教务，学号会自动填入"
        else -> "郑州师范学院 · 使用教务学号，只需密码"
    }
    Surface(
        onClick = onClick,
        color = CampusCard,
        shape = RoundedCornerShape(18.dp),
        border = BorderStroke(1.dp, CampusCardEdge),
        modifier = Modifier.fillMaxWidth().heightIn(min = 72.dp),
    ) {
        Row(
            Modifier.padding(horizontal = 14.dp, vertical = 14.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier.size(40.dp).background(BrandGreenSoft, RoundedCornerShape(12.dp)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.AutoMirrored.Outlined.MenuBook, null, Modifier.size(22.dp), tint = MaterialTheme.colorScheme.onPrimaryContainer)
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("PU 口袋", color = InkDark, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                Text(subtitle, color = InkMid, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, null, tint = InkMid)
        }
    }
}

@Composable
fun PocketScreen(
    studentId: String,
    onBack: () -> Unit,
    requestedActivityId: Long? = null,
    onActivityOpened: () -> Unit = {},
) {
    val model: PocketViewModel = viewModel()
    val state by model.state.collectAsStateWithLifecycle()
    var stack by rememberSaveable { mutableStateOf(listOf("root")) }
    var tab by rememberSaveable { mutableIntStateOf(0) }
    val route = stack.last()
    val active = LocalPageActive.current
    LaunchedEffect(studentId) { model.bindStudent(studentId) }
    LaunchedEffect(requestedActivityId) {
        val id = requestedActivityId ?: return@LaunchedEffect
        stack = listOf("root", "detail:$id")
        onActivityOpened()
    }
    LaunchedEffect(active, state.loggedIn, route, tab) {
        if (!active || !state.loggedIn) return@LaunchedEffect
        when {
            route == "root" && tab == 0 -> model.loadActivities(reset = true)
            route == "root" && tab == 1 -> model.loadStats()
            route == "tribes" -> model.loadTribes(reset = true)
            route.startsWith("tribe:") -> model.openTribe(route.substringAfter(":").toLongOrNull() ?: return@LaunchedEffect)
            route.startsWith("detail:") -> model.openActivity(route.substringAfter(":").toLongOrNull() ?: return@LaunchedEffect)
            route == "messages" -> model.loadMessages(reset = true)
            route.startsWith("mine:") -> {
                val type = route.substringAfter(":").toIntOrNull() ?: 5
                model.loadMyActivities(type, MY_ACTIVITY_TABS.firstOrNull { it.first == type }?.second ?: "我的活动")
            }
            route.startsWith("todo:") -> {
                val name = route.substringAfter(":")
                val title = when (name) {
                    "signInTodo" -> "待签到"
                    "signOutTodo" -> "待签退"
                    "evaluate" -> "待评价"
                    else -> "待办"
                }
                model.loadTodo(name, title)
            }
            route == "collects" -> model.loadCollects()
        }
    }
    BackHandler(enabled = active) {
        if (stack.size > 1) stack = stack.dropLast(1) else onBack()
    }
    Column(Modifier.fillMaxSize().background(campusBackground()).statusBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(start = 4.dp, end = 8.dp, top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { if (stack.size > 1) stack = stack.dropLast(1) else onBack() }) {
                Icon(Icons.AutoMirrored.Outlined.ArrowBack, "返回", tint = InkDark)
            }
            Text(
                when {
                    route == "root" -> "PU 口袋"
                    route == "tribes" -> "二课部落"
                    route.startsWith("tribe:") -> "部落"
                    route.startsWith("detail:") -> "活动详情"
                    route == "messages" -> "消息"
                    route.startsWith("sign:") -> if (route.endsWith(":out")) "签退" else "签到"
                    route.startsWith("evaluate:") -> "评价"
                    else -> state.listTitle.ifBlank { "PU 口袋" }
                },
                color = InkDark,
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.weight(1f).semantics { heading() },
            )
        }
        if (state.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
        Box(Modifier.weight(1f)) {
            when {
                !state.loggedIn -> PocketLogin(model, state, studentId, openingShared = route.startsWith("detail:"))
                route == "root" -> PocketRoot(model, state, tab, onTab = { tab = it }, onOpen = { stack = stack + it })
                route == "tribes" -> TribeList(state, model, onOpen = { stack = stack + "tribe:$it" })
                route.startsWith("tribe:") -> TribeDetail(state, model)
                route.startsWith("detail:") -> ActivityDetail(state, model, onOpen = { stack = stack + it })
                route == "messages" -> MessageList(state, model)
                route.startsWith("sign:") -> SignForm(route, model)
                route.startsWith("evaluate:") -> EvaluateForm(route, model, onDone = { stack = stack.dropLast(1) })
                else -> ActivityList(
                    state.listTitle,
                    state.listItems,
                    more = state.listMore,
                    onOpen = { stack = stack + "detail:$it" },
                    onMore = {
                        when {
                            route.startsWith("mine:") -> model.loadMyActivities(
                                route.substringAfter(":").toIntOrNull() ?: 5,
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
    }
}

@Composable
fun PocketAccountPage(studentId: String) {
    val model: PocketViewModel = viewModel()
    val state by model.state.collectAsStateWithLifecycle()
    LaunchedEffect(studentId) { model.bindStudent(studentId) }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("学校固定为郑州师范学院。学号来自教务系统，只需填写 PU 口袋密码。", color = InkGray, fontSize = 13.sp, lineHeight = 18.sp)
        if (state.loggedIn) {
            Text(state.realname.ifBlank { state.userName }.ifBlank { studentId }, color = InkDark, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
            Text("学号 ${studentId.ifBlank { "暂无" }}", color = InkMid, fontSize = 13.sp)
            OutlinedButton(onClick = model::logout, modifier = Modifier.fillMaxWidth()) { Text("退出 PU 口袋") }
            state.message?.let { PocketNote(it, state.error, model::dismissMessage) }
        } else {
            PocketLogin(model, state, studentId)
        }
    }
}

@Composable
private fun PocketRoot(
    model: PocketViewModel,
    state: PocketUiState,
    tab: Int,
    onTab: (Int) -> Unit,
    onOpen: (String) -> Unit,
) {
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(selected = tab == 0, onClick = { onTab(0) }, label = { Text("第二课堂") })
            FilterChip(selected = tab == 1, onClick = { onTab(1) }, label = { Text("我的") })
        }
        if (tab == 0) {
            Column(
                Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = bottomBarClearance()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                var query by rememberSaveable { mutableStateOf("") }
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it },
                    label = { Text("搜索活动") },
                    singleLine = true,
                    keyboardActions = KeyboardActions(onSearch = { model.searchActivities(query) }, onDone = { model.searchActivities(query) }),
                    keyboardOptions = KeyboardOptions(imeAction = androidx.compose.ui.text.input.ImeAction.Search),
                    modifier = Modifier.fillMaxWidth(),
                )
                Text("第二课堂：活动、部落和消息。", color = InkGray, fontSize = 12.sp)
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    pocketShortcuts().forEach { entry ->
                        FilterChip(
                            selected = false,
                            onClick = {
                                onOpen(when (entry.code) {
                                    "pu_organization" -> "tribes"
                                    "my_activity" -> "mine:5"
                                    else -> "messages"
                                })
                            },
                            label = { Text(entry.name) },
                        )
                    }
                }
                state.message?.let { PocketNote(it, state.error, model::dismissMessage) }
                if (state.activities.isEmpty() && !state.busy) {
                    Text("暂无活动", color = InkMid, fontSize = 14.sp, modifier = Modifier.padding(vertical = 24.dp))
                }
                state.activities.forEach { activity ->
                    ActivityCard(activity) { onOpen("detail:${activity.id}") }
                }
                if (state.activitiesMore) TextButton(onClick = { model.loadActivities(reset = false) }) { Text("加载更多") }
            }
        } else {
            MineTab(state, onOpen)
        }
    }
}

@Composable
private fun MineTab(state: PocketUiState, onOpen: (String) -> Unit) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).padding(bottom = bottomBarClearance()),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(state.realname.ifBlank { state.userName }.ifBlank { "同学" }, color = InkDark, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        Text("${state.schoolName} · ${state.studentId.ifBlank { state.userName }}", color = InkMid, fontSize = 13.sp)
        Surface(color = CardWhite, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                StatLine("实践学时", state.stats.credit.ifBlank { "—" })
                StatLine("诚信度", state.stats.cx.ifBlank { "—" })
                StatLine("PU 银豆", state.stats.puAmount.ifBlank { "—" })
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TodoChip("待签到", state.stats.signIn) { onOpen("todo:signInTodo") }
            TodoChip("待签退", state.stats.signOut) { onOpen("todo:signOutTodo") }
            TodoChip("待评价", state.stats.evaluate) { onOpen("todo:evaluate") }
        }
        listOf("我的活动" to "mine:5", "我的收藏" to "collects", "消息" to "messages", "二课部落" to "tribes").forEach { (label, route) ->
            Surface(onClick = { onOpen(route) }, color = CardWhite, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(label, Modifier.weight(1f), color = InkDark, fontSize = 15.sp)
                    Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, null, tint = InkMid)
                }
            }
        }
    }
}

@Composable
private fun TodoChip(label: String, count: Int, onClick: () -> Unit) {
    FilterChip(selected = false, onClick = onClick, label = { Text("$label $count") })
}

@Composable
private fun StatLine(label: String, value: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, color = InkMid, fontSize = 14.sp)
        Text(value, color = InkDark, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun PocketLogin(model: PocketViewModel, state: PocketUiState, studentId: String, openingShared: Boolean = false) {
    var password by rememberSaveable { mutableStateOf("") }
    var code by rememberSaveable { mutableStateOf("") }
    var showPassword by rememberSaveable { mutableStateOf(false) }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = bottomBarClearance()),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            if (openingShared) "学校和学号已填好。输入密码后会打开分享的这场活动。"
            else "学校和学号已填好，输入 PU 口袋密码即可。",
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
            value = studentId,
            onValueChange = {},
            enabled = false,
            label = { Text("学号") },
            placeholder = { Text("登录教务后自动填入", color = InkGray) },
            modifier = Modifier.fillMaxWidth(),
        )
        if (state.needsSms) {
            Text("验证码将发到 ${maskPhone(state.smsPhone)}", color = InkMid, fontSize = 13.sp)
            OutlinedTextField(
                value = code,
                onValueChange = { code = it.filter(Char::isDigit).take(6) },
                label = { Text("短信验证码") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                modifier = Modifier.fillMaxWidth(),
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = model::sendCode, enabled = !state.busy) { Text("发送验证码") }
                Button(onClick = { model.submitSms(code) }, enabled = !state.busy && code.length >= 4) { Text("验证并登录") }
            }
        } else {
            OutlinedTextField(
                value = password,
                onValueChange = { password = it },
                label = { Text("密码") },
                placeholder = { Text("PU 口袋密码", color = InkGray) },
                singleLine = true,
                visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                keyboardActions = KeyboardActions(onDone = {
                    if (studentId.isNotBlank() && password.isNotBlank()) model.login(studentId, password)
                }),
                trailingIcon = {
                    IconButton(onClick = { showPassword = !showPassword }) {
                        Icon(if (showPassword) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility, if (showPassword) "隐藏密码" else "显示密码")
                    }
                },
                modifier = Modifier.fillMaxWidth(),
            )
            Button(
                onClick = { model.login(studentId, password) },
                enabled = !state.busy && studentId.isNotBlank() && password.isNotBlank(),
                modifier = Modifier.fillMaxWidth(),
            ) {
                if (state.busy) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                else Text("登录")
            }
            if (studentId.isBlank()) {
                Text("还没有教务学号。请先在「我的」登录教务系统。", color = MaterialTheme.colorScheme.error, fontSize = 13.sp)
            }
        }
        state.message?.let { PocketNote(it, state.error, model::dismissMessage) }
        Text("密码只用 Android 密钥库加密保存在本机，不会上传到泥石的服务器。", color = InkGray, fontSize = 12.sp, lineHeight = 18.sp)
    }
}

@Composable
private fun ActivityCard(activity: PocketActivity, onClick: () -> Unit) {
    Surface(
        color = CardWhite,
        shape = RoundedCornerShape(16.dp),
        modifier = Modifier.fillMaxWidth().clickable(onClickLabel = activity.name, role = Role.Button, onClick = onClick),
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(activity.name, color = InkDark, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
            val meta = listOfNotNull(
                activity.statusName.takeIf { it.isNotBlank() },
                activity.startTime.takeIf { it.isNotBlank() }?.let { if (it.length >= 16) it.substring(0, 16) else it },
                activity.address.takeIf { it.isNotBlank() },
            ).joinToString(" · ")
            if (meta.isNotBlank()) Text(meta, color = InkMid, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            val extra = listOfNotNull(
                activity.credit.takeIf { it.isNotBlank() && it != "0" }?.let { "学时 $it" },
                "参与 ${activity.joinUserCount.ifBlank { "0" }}" + activity.allowUserCount.takeIf { it.isNotBlank() }?.let { "/$it" }.orEmpty(),
            ).joinToString(" · ")
            Text(extra, color = InkGray, fontSize = 12.sp)
        }
    }
}

@Composable
private fun ActivityList(
    title: String,
    items: List<PocketActivity>,
    more: Boolean,
    onOpen: (Long) -> Unit,
    onMore: () -> Unit,
) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).padding(bottom = bottomBarClearance()),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (title.isNotBlank()) Text(title, color = InkDark, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        if (items.isEmpty()) Text("这里还没有内容", color = InkMid, fontSize = 14.sp)
        items.forEach { ActivityCard(it) { onOpen(it.id) } }
        if (more) TextButton(onClick = onMore) { Text("加载更多") }
    }
}

@Composable
private fun ActivityDetail(state: PocketUiState, model: PocketViewModel, onOpen: (String) -> Unit) {
    val detail = state.detail
    var confirm by rememberSaveable { mutableStateOf<String?>(null) }
    var reason by rememberSaveable { mutableStateOf("") }
    if (detail == null) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            if (state.busy || state.message == null) CircularProgressIndicator()
            else Text(state.message, color = InkMid)
        }
        return
    }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).padding(bottom = bottomBarClearance()),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(detail.name, color = InkDark, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        if (detail.statusName.isNotBlank()) Text(detail.statusName, color = InkMid, fontSize = 13.sp)
        DetailLine("时间", listOf(detail.startTime, detail.endTime).filter { it.isNotBlank() }.joinToString(" — "))
        DetailLine("地点", detail.address)
        DetailLine("学时", detail.credit)
        if (detail.content.isNotBlank()) Text(detail.content, color = InkDark, fontSize = 14.sp, lineHeight = 22.sp)
        state.message?.let { PocketNote(it, state.error, model::dismissMessage) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = { model.perform(detail.id, if (detail.collected) "cancelCollect" else "collect") }, enabled = !state.busy) {
                Text(if (detail.collected) "取消收藏" else "收藏")
            }
        }
        Button(
            onClick = {
                when (detail.actionEvent) {
                    "cancel" -> confirm = "cancel"
                    "cancel_apply" -> confirm = "cancel_apply"
                    "signIn" -> onOpen("sign:${detail.id}:in")
                    "signOut" -> onOpen("sign:${detail.id}:out")
                    "evaluate" -> onOpen("evaluate:${detail.id}")
                    else -> if (detail.actionEnabled) model.perform(detail.id, detail.actionEvent)
                }
            },
            enabled = !state.busy && (detail.actionEnabled || detail.actionEvent.isNotBlank()),
            modifier = Modifier.fillMaxWidth(),
        ) { Text(detail.actionLabel) }
    }
    if (confirm != null) {
        AlertDialog(
            onDismissRequest = { confirm = null },
            title = { Text(if (confirm == "cancel") "确定取消报名？" else "取消申请") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(detail.name)
                    if (detail.ruleName.isNotBlank()) Text("取消规则：${detail.ruleName}", color = InkMid, fontSize = 13.sp)
                    if (confirm == "cancel_apply") {
                        OutlinedTextField(value = reason, onValueChange = { reason = it }, label = { Text("原因") }, modifier = Modifier.fillMaxWidth())
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    val event = confirm
                    confirm = null
                    if (event != null) model.perform(detail.id, event, reason = reason)
                }) { Text("确定") }
            },
            dismissButton = { TextButton(onClick = { confirm = null }) { Text("再想想") } },
        )
    }
}

@Composable
private fun DetailLine(label: String, value: String) {
    if (value.isBlank()) return
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(label, color = InkGray, fontSize = 13.sp, modifier = Modifier.size(width = 40.dp, height = 18.dp))
        Text(value, color = InkDark, fontSize = 13.sp, modifier = Modifier.weight(1f))
    }
}

@Composable
private fun SignForm(route: String, model: PocketViewModel) {
    val id = route.substringAfter(":").substringBefore(":").toLongOrNull() ?: return
    val signOut = route.endsWith(":out")
    var address by rememberSaveable { mutableStateOf(PocketIdentity.SCHOOL_NAME) }
    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(if (signOut) "填写签退地点" else "填写签到地点", color = InkDark, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        OutlinedTextField(value = address, onValueChange = { address = it }, label = { Text("地点") }, modifier = Modifier.fillMaxWidth())
        Button(onClick = { model.perform(id, if (signOut) "signOut" else "signIn", address = address) }, enabled = address.isNotBlank(), modifier = Modifier.fillMaxWidth()) {
            Text(if (signOut) "签退" else "签到")
        }
    }
}

@Composable
private fun EvaluateForm(route: String, model: PocketViewModel, onDone: () -> Unit) {
    val id = route.substringAfter(":").toLongOrNull() ?: return
    var star by rememberSaveable { mutableIntStateOf(5) }
    var content by rememberSaveable { mutableStateOf("") }
    val state by model.state.collectAsStateWithLifecycle()
    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("给这个活动打分", color = InkDark, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            (1..5).forEach { value ->
                FilterChip(selected = star == value, onClick = { star = value }, label = { Text("$value 星") })
            }
        }
        OutlinedTextField(value = content, onValueChange = { content = it }, label = { Text("评价") }, modifier = Modifier.fillMaxWidth(), minLines = 3)
        Button(
            onClick = {
                model.perform(id, "evaluate", star = star, content = content)
                onDone()
            },
            enabled = !state.busy,
            modifier = Modifier.fillMaxWidth(),
        ) { Text("提交评价") }
    }
}

@Composable
private fun TribeList(state: PocketUiState, model: PocketViewModel, onOpen: (Long) -> Unit) {
    var query by rememberSaveable { mutableStateOf("") }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).padding(bottom = bottomBarClearance()),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            label = { Text("搜索部落") },
            singleLine = true,
            keyboardActions = KeyboardActions(onDone = { model.searchTribes(query) }),
            modifier = Modifier.fillMaxWidth(),
        )
        state.tribes.forEach { tribe ->
            Surface(onClick = { onOpen(tribe.id) }, color = CardWhite, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(tribe.name, color = InkDark, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    val meta = listOf(tribe.typeName, tribe.college, tribe.activeNum.takeIf { it.isNotBlank() }?.let { "活跃 $it" })
                        .filter { it?.isNotBlank() == true }
                        .joinToString(" · ")
                    if (meta.isNotBlank()) Text(meta, color = InkMid, fontSize = 12.sp)
                }
            }
        }
        if (state.tribes.isEmpty() && !state.busy) Text("没有找到部落", color = InkMid, fontSize = 14.sp)
        if (state.tribesMore) TextButton(onClick = { model.loadTribes(reset = false) }) { Text("加载更多") }
    }
}

@Composable
private fun TribeDetail(state: PocketUiState, model: PocketViewModel) {
    val tribe = state.tribe
    if (tribe == null) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            if (!state.busy) Text(state.message ?: "部落加载失败", color = InkMid)
        }
        return
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).padding(bottom = bottomBarClearance()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(tribe.name, color = InkDark, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        Text(listOf(tribe.typeName, tribe.college).filter { it.isNotBlank() }.joinToString(" · "), color = InkMid, fontSize = 13.sp)
        if (tribe.intro.isNotBlank()) Text(tribe.intro, color = InkDark, fontSize = 14.sp, lineHeight = 22.sp)
        state.message?.let { PocketNote(it, state.error, model::dismissMessage) }
        when {
            tribe.member -> OutlinedButton(onClick = { model.exitTribe(tribe.id) }, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { Text("退出部落") }
            tribe.pending -> OutlinedButton(onClick = { model.cancelTribe(tribe.id) }, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { Text("取消申请") }
            else -> Button(onClick = { model.joinTribe(tribe.id) }, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { Text("申请加入") }
        }
    }
}

@Composable
private fun MessageList(state: PocketUiState, model: PocketViewModel) {
    var openKey by rememberSaveable { mutableStateOf<String?>(null) }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).padding(bottom = bottomBarClearance()),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (state.messages.isEmpty() && !state.busy) Text("暂无消息", color = InkMid, fontSize = 14.sp)
        state.messages.forEach { message ->
            val open = openKey == message.key
            Surface(onClick = { openKey = if (open) null else message.key }, color = CardWhite, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(message.title, color = InkDark, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    Text(listOf(if (message.kind == "sys") "系统通知" else "校内通知", message.time).filter { it.isNotBlank() }.joinToString(" · "), color = InkGray, fontSize = 12.sp)
                    if (open && message.content.isNotBlank()) Text(message.content, color = InkDark, fontSize = 14.sp, lineHeight = 20.sp)
                }
            }
        }
        if (state.messagesMore) TextButton(onClick = { model.loadMessages(reset = false) }) { Text("加载更多") }
    }
}

@Composable
private fun PocketNote(message: String, error: Boolean, onDismiss: () -> Unit = {}) {
    Surface(color = if (error) MaterialTheme.colorScheme.errorContainer else MaterialTheme.colorScheme.primaryContainer, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(message, color = if (error) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onPrimaryContainer, fontSize = 13.sp, modifier = Modifier.weight(1f))
            TextButton(onClick = onDismiss) { Text("关闭") }
        }
    }
}

private fun maskPhone(phone: String): String =
    if (phone.length >= 7) phone.take(3) + "****" + phone.takeLast(4) else phone
