package com.fengkao.timetable.ui.pocket

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Star
import androidx.compose.material.icons.outlined.StarBorder
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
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
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.fengkao.timetable.data.pocket.PocketActivity
import com.fengkao.timetable.data.pocket.PocketLocation
import kotlinx.coroutines.launch

@Composable
fun ActivityListPage(
    title: String,
    items: List<PocketActivity>,
    more: Boolean,
    busy: Boolean,
    tabs: List<Pair<Int, String>>,
    selected: Int?,
    onSelect: (Int) -> Unit,
    onOpen: (Long) -> Unit,
    onMore: () -> Unit,
) {
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (tabs.isNotEmpty()) {
            item(key = "tabs") {
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    tabs.forEach { (type, label) ->
                        FilterChip(selected = selected == type, onClick = { onSelect(type) }, label = { Text(label) })
                    }
                }
            }
        } else if (title.isNotBlank()) {
            item(key = "title") { Text(title, color = Ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold) }
        }
        if (items.isEmpty() && !busy) {
            item(key = "empty") { Text("这里还没有内容", color = InkMid, fontSize = 14.sp, modifier = Modifier.padding(vertical = 12.dp)) }
        }
        items(items, key = { it.id }, contentType = { "activity" }) { activity ->
            ActivityRow(activity) { onOpen(activity.id) }
        }
        if (more) item(key = "more") { TextButton(onClick = onMore) { Text("加载更多") } }
    }
}

@Composable
fun ActivityDetailPage(state: PocketUiState, model: PocketViewModel, onOpen: (String) -> Unit) {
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
    val rows = remember(detail) { detailRows(detail) }
    val tags = listOfNotNull(
        detail.statusName.takeIf { it.isNotBlank() },
        "需审核".takeIf { detail.needAudit },
        detail.levelName.takeIf { it.isNotBlank() },
        detail.categoryName.takeIf { it.isNotBlank() },
    )
    Column(Modifier.fillMaxSize()) {
        LazyColumn(
            Modifier.weight(1f),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            item(key = "head") {
                Surface(color = Color.White, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(detail.name, color = Ink, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                        if (tags.isNotEmpty()) {
                            Text(tags.joinToString(" · "), color = Brand, fontSize = 13.sp)
                        }
                    }
                }
            }
            item(key = "facts") {
                Surface(color = Color.White, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        rows.forEach { (label, value) -> FactLine(label, value) }
                    }
                }
            }
            item(key = "links") {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton(onClick = { onOpen("news:${detail.id}") }) { Text("公告") }
                    TextButton(onClick = { onOpen("sign:${detail.id}:in") }) { Text("签到") }
                    TextButton(onClick = { onOpen("signlog:${detail.id}") }) { Text("签到记录") }
                    TextButton(onClick = { onOpen("members:${detail.id}") }) { Text("成员") }
                }
            }
            if (detail.content.isNotBlank()) {
                item(key = "body") {
                    Surface(color = Color.White, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("详情", color = Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                            Text(detail.content, color = Ink, fontSize = 14.sp, lineHeight = 22.sp)
                        }
                    }
                }
            }
            if (detail.newsTitle.isNotBlank() || detail.newsContent.isNotBlank()) {
                item(key = "news") {
                    Surface(color = Color.White, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("最新公告", color = Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                            if (detail.newsTitle.isNotBlank()) Text(detail.newsTitle, color = Ink, fontSize = 14.sp, fontWeight = FontWeight.Medium)
                            if (detail.newsContent.isNotBlank()) Text(detail.newsContent, color = InkMid, fontSize = 14.sp, lineHeight = 22.sp)
                        }
                    }
                }
            }
            if (detail.ruleName.isNotBlank()) {
                item(key = "rule") { Text("取消规则：${detail.ruleName}", color = InkGray, fontSize = 12.sp) }
            }
            state.message?.let { message ->
                item(key = "note") { PocketNote(message, state.error, model::dismissMessage) }
            }
        }
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            TextButton(onClick = { model.perform(detail.id, if (detail.collected) "cancelCollect" else "collect") }, enabled = !state.busy) {
                Icon(if (detail.collected) Icons.Outlined.Star else Icons.Outlined.StarBorder, null, tint = Brand)
                Text(if (detail.collected) "已收藏" else "收藏")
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
                enabled = !state.busy && detail.actionEnabled,
                modifier = Modifier.weight(1f),
            ) { Text(detail.actionLabel) }
        }
    }
    if (confirm != null) {
        AlertDialog(
            onDismissRequest = { confirm = null },
            title = { Text(if (confirm == "cancel") "确定取消报名？" else "取消申请") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(detail.name)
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
private fun FactLine(label: String, value: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(label, color = InkGray, fontSize = 13.sp, modifier = Modifier.width(96.dp))
        Text(value, color = Ink, fontSize = 13.sp, modifier = Modifier.weight(1f))
    }
}

@Composable
fun NoticePage(state: PocketUiState, model: PocketViewModel, id: Long) {
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (state.notices.isEmpty() && !state.busy) {
            item(key = "empty") { Text(state.message ?: "暂无公告", color = InkMid, fontSize = 14.sp) }
        }
        items(state.notices, key = { it.id }) { notice ->
            Surface(color = Color.White, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(notice.title, color = Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    Text(listOf(notice.author, notice.time).filter { it.isNotBlank() }.joinToString(" · "), color = InkGray, fontSize = 12.sp)
                    if (notice.content.isNotBlank()) Text(notice.content, color = Ink, fontSize = 14.sp, lineHeight = 20.sp)
                }
            }
        }
        if (state.noticesMore) item(key = "more") { TextButton(onClick = { model.loadNotices(id, reset = false) }) { Text("加载更多") } }
    }
}

@Composable
fun MemberPage(state: PocketUiState, model: PocketViewModel, id: Long) {
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (state.members.isEmpty() && !state.busy) {
            item(key = "empty") { Text(state.message ?: "暂无成员", color = InkMid, fontSize = 14.sp) }
        }
        items(state.members, key = { it.id }) { member ->
            Surface(color = Color.White, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(member.name, color = Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    val meta = listOf(member.level, member.meta, member.signName).filter { it.isNotBlank() }.joinToString(" · ")
                    if (meta.isNotBlank()) Text(meta, color = InkGray, fontSize = 12.sp)
                }
            }
        }
        if (state.membersMore) item(key = "more") { TextButton(onClick = { model.loadMembers(id, reset = false) }) { Text("加载更多") } }
    }
}

@Composable
fun SignRecordPage(state: PocketUiState) {
    val record = state.signRecord
    if (record == null) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            if (state.busy || state.message == null) CircularProgressIndicator()
            else Text(state.message, color = InkMid)
        }
        return
    }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        items(record.marks, key = { it.title }) { mark ->
            Surface(color = Color.White, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(mark.title, color = Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        Text(if (mark.done) "已完成" else "未完成", color = if (mark.done) Brand else InkGray, fontSize = 12.sp)
                    }
                    if (mark.time.isNotBlank()) Text("时间  ${mark.time}", color = InkMid, fontSize = 13.sp)
                    if (mark.address.isNotBlank()) Text("地点  ${mark.address}", color = InkMid, fontSize = 13.sp)
                    if (mark.remark.isNotBlank()) Text("备注  ${mark.remark}", color = InkMid, fontSize = 13.sp)
                }
            }
        }
        if (record.midways.isNotEmpty()) {
            item(key = "mid") {
                Surface(color = Color.White, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("中途签到", color = Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                        record.midways.forEach { mark ->
                            Text(listOf(mark.title, mark.time).filter { it.isNotBlank() }.joinToString("  "), color = InkMid, fontSize = 13.sp)
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun SignPage(route: String, model: PocketViewModel) {
    val id = route.substringAfter(":").substringBefore(":").toLongOrNull() ?: return
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var signOut by rememberSaveable(route) { mutableStateOf(route.endsWith(":out")) }
    var address by rememberSaveable { mutableStateOf("") }
    var hint by rememberSaveable { mutableStateOf("正在读取当前位置") }
    var locating by remember { mutableStateOf(false) }
    fun locate() {
        scope.launch {
            locating = true
            hint = "正在读取当前位置"
            try {
                val text = PocketLocation.address(context)
                if (address.isBlank()) address = text
                hint = "已根据当前位置填入地址，可以修改后再提交。服务器只保存这段文字。"
            } catch (error: Exception) {
                hint = error.message ?: "定位失败，请手动填写地点"
            } finally {
                locating = false
            }
        }
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
        val allowed = granted[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            granted[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        if (allowed) locate() else hint = "没有定位权限。可以手动填写地点。"
    }
    LaunchedEffect(Unit) {
        val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (fine || coarse) locate() else permission.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
    }
    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(selected = !signOut, onClick = { signOut = false }, label = { Text("签到") })
            FilterChip(selected = signOut, onClick = { signOut = true }, label = { Text("签退") })
        }
        Text("当前位置会转成地址文字后再提交。", color = Ink, fontSize = 15.sp)
        OutlinedTextField(value = address, onValueChange = { address = it }, label = { Text("地点") }, modifier = Modifier.fillMaxWidth())
        if (locating) CircularProgressIndicator()
        Text(hint, color = InkGray, fontSize = 12.sp, lineHeight = 18.sp)
        Button(
            onClick = { model.perform(id, if (signOut) "signOut" else "signIn", address = address) },
            enabled = address.isNotBlank() && !locating,
            modifier = Modifier.fillMaxWidth(),
        ) { Text(if (signOut) "签退" else "签到") }
    }
}

@Composable
fun EvaluatePage(route: String, model: PocketViewModel, onDone: () -> Unit) {
    val id = route.substringAfter(":").toLongOrNull() ?: return
    var star by rememberSaveable { mutableIntStateOf(5) }
    var content by rememberSaveable { mutableStateOf("") }
    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("给这个活动打分", color = Ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            (1..5).forEach { value ->
                FilterChip(selected = star == value, onClick = { star = value }, label = { Text("$value 星") })
            }
        }
        OutlinedTextField(value = content, onValueChange = { content = it }, label = { Text("评价") }, modifier = Modifier.fillMaxWidth(), minLines = 3)
        Button(onClick = { model.perform(id, "evaluate", star = star, content = content); onDone() }, modifier = Modifier.fillMaxWidth()) {
            Text("提交评价")
        }
    }
}

@Composable
fun TribeListPage(state: PocketUiState, model: PocketViewModel, onOpen: (Long) -> Unit) {
    var query by rememberSaveable { mutableStateOf("") }
    Column(Modifier.fillMaxSize()) {
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            label = { Text("搜索部落") },
            singleLine = true,
            keyboardActions = KeyboardActions(onDone = { model.searchTribes(query) }),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
        )
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (state.tribes.isEmpty() && !state.busy) {
                item(key = "empty") { Text("没有找到部落", color = InkMid, fontSize = 14.sp) }
            }
            items(state.tribes, key = { it.id }) { tribe ->
                Surface(onClick = { onOpen(tribe.id) }, color = Color.White, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(tribe.name, color = Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                        val meta = listOf(tribe.typeName, tribe.college, tribe.activeNum.takeIf { it.isNotBlank() }?.let { "活跃 $it" })
                            .filter { !it.isNullOrBlank() }
                            .joinToString(" · ")
                        if (meta.isNotBlank()) Text(meta, color = InkMid, fontSize = 12.sp)
                    }
                }
            }
            if (state.tribesMore) item(key = "more") { TextButton(onClick = { model.loadTribes(reset = false) }) { Text("加载更多") } }
        }
    }
}

@Composable
fun TribeDetailPage(state: PocketUiState, model: PocketViewModel) {
    val tribe = state.tribe
    if (tribe == null) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            if (state.busy || state.message == null) CircularProgressIndicator()
            else Text(state.message, color = InkMid)
        }
        return
    }
    Column(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(tribe.name, color = Ink, fontSize = 22.sp, fontWeight = FontWeight.Bold)
        Text(listOf(tribe.typeName, tribe.college).filter { it.isNotBlank() }.joinToString(" · "), color = InkMid, fontSize = 13.sp)
        if (tribe.intro.isNotBlank()) Text(tribe.intro, color = Ink, fontSize = 14.sp, lineHeight = 22.sp)
        state.message?.let { PocketNote(it, state.error, model::dismissMessage) }
        when {
            tribe.member -> OutlinedButton(onClick = { model.exitTribe(tribe.id) }, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { Text("退出部落") }
            tribe.pending -> OutlinedButton(onClick = { model.cancelTribe(tribe.id) }, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { Text("取消申请") }
            else -> Button(onClick = { model.joinTribe(tribe.id) }, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { Text("申请加入") }
        }
    }
}

@Composable
fun MessagePage(state: PocketUiState, model: PocketViewModel) {
    var openKey by rememberSaveable { mutableStateOf<String?>(null) }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (state.messages.isEmpty() && !state.busy) {
            item(key = "empty") { Text("暂无消息", color = InkMid, fontSize = 14.sp) }
        }
        items(state.messages, key = { it.key }) { message ->
            val open = openKey == message.key
            Surface(
                onClick = { openKey = if (open) null else message.key },
                color = Color.White,
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(message.title, color = Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    Text(
                        listOf(if (message.kind == "sys") "系统通知" else "校内通知", message.time).filter { it.isNotBlank() }.joinToString(" · "),
                        color = InkGray,
                        fontSize = 12.sp,
                    )
                    if (open && message.content.isNotBlank()) Text(message.content, color = Ink, fontSize = 14.sp, lineHeight = 20.sp)
                }
            }
        }
        if (state.messagesMore) item(key = "more") { TextButton(onClick = { model.loadMessages(reset = false) }) { Text("加载更多") } }
    }
}
