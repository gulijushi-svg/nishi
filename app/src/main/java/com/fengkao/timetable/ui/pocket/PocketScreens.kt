package com.fengkao.timetable.ui.pocket

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.EventNote
import androidx.compose.material.icons.outlined.Campaign
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Clear
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.MonetizationOn
import androidx.compose.material.icons.outlined.MyLocation
import androidx.compose.material.icons.outlined.People
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Star
import androidx.compose.material.icons.outlined.StarBorder
import androidx.compose.material.icons.outlined.Timer
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.fengkao.timetable.data.pocket.PocketActivity
import com.fengkao.timetable.data.pocket.PocketException
import com.fengkao.timetable.data.pocket.PocketLocation
import com.fengkao.timetable.data.pocket.countdownText
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun ActivityListPage(
    title: String,
    items: List<PocketActivity>,
    more: Boolean,
    busy: Boolean,
    message: String?,
    error: Boolean,
    onDismissMessage: () -> Unit,
    tabs: List<Pair<Int, String>>,
    selected: Int?,
    onSelect: (Int) -> Unit,
    onOpen: (Long) -> Unit,
    onMore: () -> Unit,
) {
    LazyColumn(
        Modifier.fillMaxSize().navigationBarsPadding(),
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
        message?.let { note ->
            item(key = "note") { PocketNote(note, error, onDismissMessage) }
        }
        if (items.isEmpty() && !busy) {
            item(key = "empty") { PocketEmptyBlock("这里还没有内容") }
        }
        items(items, key = { it.id }, contentType = { "activity" }) { activity ->
            ActivityRow(activity) { onOpen(activity.id) }
        }
        if (more) {
            item(key = "more") {
                TextButton(onClick = onMore, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("加载更多") }
            }
        }
    }
}

@Composable
fun ActivityDetailPage(
    state: PocketUiState,
    model: PocketViewModel,
    activityId: Long,
    onOpen: (String) -> Unit,
) {
    val detail = state.detail
    var confirm by rememberSaveable { mutableStateOf<String?>(null) }
    var reason by rememberSaveable { mutableStateOf("") }
    if (detail == null) {
        Box(Modifier.fillMaxSize().navigationBarsPadding(), contentAlignment = Alignment.Center) {
            if (state.busy || state.message == null) {
                CircularProgressIndicator()
            } else {
                PocketEmptyBlock(
                    title = "活动没有打开",
                    hint = state.message,
                    retryLabel = "重试",
                    onRetry = { if (activityId > 0L) model.openActivity(activityId, forceRefresh = true) },
                )
            }
        }
        return
    }
    val statusTint = pocketStatusTint(detail.statusName)
    val tags = listOfNotNull(
        detail.statusName.takeIf { it.isNotBlank() }?.let { it to statusTint },
        if (detail.needAudit) "需审核" to DotAccent else null,
        detail.levelName.takeIf { it.isNotBlank() }?.let { it to AccentIndigo },
        detail.categoryName.takeIf { it.isNotBlank() }?.let { it to AccentTeal },
    )
    val scheduleRows = remember(detail) {
        listOf(
            "活动时间" to pocketTimeRange(detail.startTime, detail.endTime),
            "报名时间" to pocketTimeRange(detail.joinStartTime, detail.joinEndTime),
            "活动时长" to detail.duration,
            "活动地点" to detail.address,
            "报名范围" to detail.joinScope,
        ).filter { it.second.isNotBlank() }
    }
    val signRows = remember(detail) {
        listOf(
            "签到方式" to detail.signTypeName,
            "签到开始" to pocketShortTime(detail.signStartTime),
            "签到地点" to detail.signInAddress,
            "签退开始" to pocketShortTime(detail.signOutStartTime),
            "签退地点" to detail.signOutAddress,
            "签退要求" to detail.signOutRule,
            "取消规则" to detail.ruleName,
        ).filter { it.second.isNotBlank() }
    }
    val orgRows = remember(detail) {
        listOf(
            "主办方" to detail.creatorName,
            "联系人" to detail.contact,
            "活动评分" to detail.averageStar.takeIf { it.isNotBlank() }?.let { "$it 星" }.orEmpty(),
        ).filter { it.second.isNotBlank() }
    }
    var nowMillis by remember(detail.id, detail.endAtMillis) { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(detail.id, detail.endAtMillis) {
        if (detail.endAtMillis <= 0L) return@LaunchedEffect
        while (true) {
            nowMillis = System.currentTimeMillis()
            if (nowMillis >= detail.endAtMillis) break
            delay(1_000L)
        }
    }

    Column(Modifier.fillMaxSize()) {
        LazyColumn(
            Modifier.weight(1f),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item(key = "head") {
                Surface(
                    color = CardBg,
                    shape = RoundedCornerShape(18.dp),
                    border = BorderStroke(0.75.dp, statusTint.copy(alpha = 0.25f)),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(detail.name, color = Ink, fontSize = 20.sp, fontWeight = FontWeight.Bold, lineHeight = 27.sp)
                        if (tags.isNotEmpty()) {
                            Row(
                                Modifier.horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                tags.forEach { (label, tint) -> PocketPill(label, tint = tint) }
                            }
                        }
                    }
                }
            }
            if (detail.endAtMillis > 0L) {
                item(key = "countdown") {
                    val ended = nowMillis >= detail.endAtMillis
                    val timerTint = if (ended) InkGray else AccentIndigo
                    Surface(
                        color = CardBg,
                        shape = RoundedCornerShape(16.dp),
                        border = BorderStroke(0.5.dp, CardBorder),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            Modifier.padding(horizontal = 14.dp, vertical = 11.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            PocketIconBadge(Icons.Outlined.Timer, timerTint, sizeDp = 30)
                            Text(if (ended) "活动状态" else "距离活动结束", color = InkMid, fontSize = 14.sp, modifier = Modifier.weight(1f))
                            Text(
                                countdownText(detail.endAtMillis, nowMillis),
                                color = timerTint,
                                fontSize = 15.sp,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                    }
                }
            }
            item(key = "kpi") {
                val joinVal = when {
                    detail.joinUserCount.isBlank() && detail.allowUserCount.isBlank() -> "—"
                    detail.allowUserCount.isBlank() -> detail.joinUserCount
                    else -> "${detail.joinUserCount.ifBlank { "0" }}/${detail.allowUserCount}"
                }
                val signSub = if (detail.signInUserCount.isBlank()) {
                    "当前人数"
                } else {
                    "签 ${detail.signInUserCount} · 退 ${detail.signOutUserCount.ifBlank { "0" }}"
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    DetailMetricCard(
                        title = "实践学时",
                        value = detail.credit.ifBlank { "—" },
                        subtitle = detail.duration.ifBlank { "二课学时" },
                        icon = Icons.Outlined.School,
                        tint = AccentIndigo,
                        modifier = Modifier.weight(1f),
                    )
                    DetailMetricCard(
                        title = "报名人数",
                        value = joinVal,
                        subtitle = signSub,
                        icon = Icons.Outlined.People,
                        tint = AccentBlue,
                        modifier = Modifier.weight(1f),
                    )
                    DetailMetricCard(
                        title = "PU 银豆",
                        value = detail.puAmount.ifBlank { "0" },
                        subtitle = if (pocketNonZero(detail.puAmount)) "完成可获" else "暂无奖励",
                        icon = Icons.Outlined.MonetizationOn,
                        tint = DotAccent,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
            item(key = "links") {
                Surface(
                    color = CardBg,
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(0.5.dp, CardBorder),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 12.dp),
                        horizontalArrangement = Arrangement.SpaceEvenly,
                    ) {
                        DetailActionTile("活动公告", Icons.Outlined.Campaign, AccentBlue, Modifier.weight(1f)) { onOpen("news:${detail.id}") }
                        DetailActionTile("现场签到", Icons.Outlined.CheckCircle, Brand, Modifier.weight(1f)) { onOpen("sign:${detail.id}:in") }
                        DetailActionTile("签到记录", Icons.AutoMirrored.Outlined.EventNote, AccentIndigo, Modifier.weight(1f)) { onOpen("signlog:${detail.id}") }
                        DetailActionTile("全部成员", Icons.Outlined.Groups, DotAccent, Modifier.weight(1f)) { onOpen("members:${detail.id}") }
                    }
                }
            }
            if (scheduleRows.isNotEmpty()) {
                item(key = "schedule") { DetailSectionCard("时间与地点", scheduleRows) }
            }
            if (signRows.isNotEmpty()) {
                item(key = "sign-rules") { DetailSectionCard("签到与规则", signRows) }
            }
            if (detail.newsTitle.isNotBlank() || detail.newsContent.isNotBlank()) {
                item(key = "news") {
                    Surface(
                        color = CardBg,
                        shape = RoundedCornerShape(16.dp),
                        border = BorderStroke(0.5.dp, CardBorder),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("最新公告", color = Ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                            if (detail.newsTitle.isNotBlank()) Text(detail.newsTitle, color = Ink, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                            if (detail.newsContent.isNotBlank()) Text(detail.newsContent, color = InkMid, fontSize = 14.sp, lineHeight = 22.sp)
                        }
                    }
                }
            }
            if (detail.content.isNotBlank()) {
                item(key = "body") {
                    Surface(
                        color = CardBg,
                        shape = RoundedCornerShape(16.dp),
                        border = BorderStroke(0.5.dp, CardBorder),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("活动简介", color = Ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                            Text(detail.content, color = Ink, fontSize = 14.sp, lineHeight = 22.sp)
                        }
                    }
                }
            }
            if (orgRows.isNotEmpty()) {
                item(key = "org") { DetailSectionCard("主办信息", orgRows) }
            }
            state.message?.let { message ->
                item(key = "note") { PocketNote(message, state.error, model::dismissMessage) }
            }
        }
        val waitingForRead = state.pendingWrites["activity:${detail.id}"]
        if (waitingForRead != null) {
            Text(waitingForRead, modifier = Modifier.padding(horizontal = 16.dp), color = Ink)
            TextButton(onClick = { model.openActivity(detail.id, forceRefresh = true) },
                enabled = !state.busy, modifier = Modifier.fillMaxWidth().navigationBarsPadding()) { Text("刷新详情") }
        } else {
            HorizontalDivider(thickness = 0.5.dp, color = CardBorder)
            val isDestructive = detail.actionEvent == "cancel" || detail.actionEvent == "cancel_apply"
            Surface(color = CardBg) {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .navigationBarsPadding()
                        .padding(horizontal = 16.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Surface(
                        onClick = { model.perform(detail.id, if (detail.collected) "cancelCollect" else "collect") },
                        enabled = !state.busy,
                        color = if (detail.collected) DotAccent.copy(alpha = 0.14f) else PageBg,
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.size(width = 56.dp, height = 48.dp),
                    ) {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.Center,
                        ) {
                            Icon(
                                if (detail.collected) Icons.Outlined.Star else Icons.Outlined.StarBorder,
                                contentDescription = "收藏",
                                tint = if (detail.collected) DotAccent else InkMid,
                                modifier = Modifier.size(20.dp),
                            )
                            Text(
                                if (detail.collected) "已藏" else "收藏",
                                color = if (detail.collected) DotAccent else InkMid,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Medium,
                            )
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
                        enabled = !state.busy && detail.actionEnabled,
                        shape = RoundedCornerShape(14.dp),
                        colors = if (isDestructive) {
                            ButtonDefaults.buttonColors(containerColor = AccentRed, contentColor = Color.White)
                        } else {
                            ButtonDefaults.buttonColors()
                        },
                        modifier = Modifier.weight(1f).height(48.dp),
                    ) {
                        Text(detail.actionLabel, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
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
private fun DetailMetricCard(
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
private fun DetailActionTile(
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
        PocketIconBadge(icon, tint, sizeDp = 36)
        Text(label, color = Ink, fontSize = 11.sp, fontWeight = FontWeight.Medium, maxLines = 1)
    }
}

@Composable
private fun DetailSectionCard(title: String, rows: List<Pair<String, String>>) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(title, color = Ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
        Surface(
            color = CardBg,
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(0.5.dp, CardBorder),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                rows.forEachIndexed { index, (label, value) ->
                    if (index > 0) HorizontalDivider(thickness = 0.5.dp, color = CardBorder)
                    FactLine(label, value)
                }
            }
        }
    }
}

@Composable
private fun FactLine(label: String, value: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(label, color = InkMid, fontSize = 13.sp, modifier = Modifier.width(76.dp))
        Text(value, color = Ink, fontSize = 13.sp, modifier = Modifier.weight(1f), lineHeight = 19.sp)
    }
}

@Composable
fun NoticePage(state: PocketUiState, model: PocketViewModel, id: Long) {
    LazyColumn(
        Modifier.fillMaxSize().navigationBarsPadding(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        state.message?.takeIf { state.notices.isNotEmpty() }?.let { note ->
            item(key = "note") { PocketNote(note, state.error, model::dismissMessage) }
        }
        if (state.notices.isEmpty() && !state.busy) {
            item(key = "empty") {
                PocketEmptyBlock(
                    title = "暂无公告",
                    hint = state.message ?: "主办方还没有发布公告",
                    retryLabel = if (state.error) "重试" else null,
                    onRetry = if (state.error) ({ model.loadNotices(id, reset = true) }) else null,
                )
            }
        }
        items(state.notices, key = { it.id }) { notice ->
            Surface(
                color = CardBg,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(0.5.dp, CardBorder),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(notice.title, color = Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    Text(listOf(notice.author, notice.time).filter { it.isNotBlank() }.joinToString(" · "), color = InkGray, fontSize = 12.sp)
                    if (notice.content.isNotBlank()) Text(notice.content, color = Ink, fontSize = 14.sp, lineHeight = 20.sp)
                }
            }
        }
        if (state.noticesMore) {
            item(key = "more") {
                TextButton(onClick = { model.loadNotices(id, reset = false) }, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { Text("加载更多") }
            }
        }
    }
}

@Composable
fun MemberPage(state: PocketUiState, model: PocketViewModel, id: Long) {
    LazyColumn(
        Modifier.fillMaxSize().navigationBarsPadding(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        state.message?.takeIf { state.members.isNotEmpty() }?.let { note ->
            item(key = "note") { PocketNote(note, state.error, model::dismissMessage) }
        }
        if (state.members.isEmpty() && !state.busy) {
            item(key = "empty") {
                PocketEmptyBlock(
                    title = "暂无成员",
                    hint = state.message ?: "还没有人报名",
                    retryLabel = if (state.error) "重试" else null,
                    onRetry = if (state.error) ({ model.loadMembers(id, reset = true) }) else null,
                )
            }
        }
        items(state.members, key = { it.id }) { member ->
            Surface(
                color = CardBg,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(0.5.dp, CardBorder),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(member.name, color = Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                        if (member.level.isNotBlank()) PocketPill(member.level, tint = OnBrandSoft, bg = BrandSoft)
                    }
                    val meta = listOf(member.meta, member.signName).filter { it.isNotBlank() }.joinToString(" · ")
                    if (meta.isNotBlank()) Text(meta, color = InkGray, fontSize = 12.sp)
                }
            }
        }
        if (state.membersMore) {
            item(key = "more") {
                TextButton(onClick = { model.loadMembers(id, reset = false) }, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { Text("加载更多") }
            }
        }
    }
}

@Composable
fun SignRecordPage(state: PocketUiState, model: PocketViewModel, id: Long) {
    val record = state.signRecord
    if (record == null) {
        Box(Modifier.fillMaxSize().navigationBarsPadding(), contentAlignment = Alignment.Center) {
            if (state.busy || state.message == null) {
                CircularProgressIndicator()
            } else {
                PocketEmptyBlock(
                    title = "签到记录没有打开",
                    hint = state.message,
                    retryLabel = "重试",
                    onRetry = { if (id > 0L) model.loadSignRecord(id) },
                )
            }
        }
        return
    }
    LazyColumn(
        Modifier.fillMaxSize().navigationBarsPadding(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        items(record.marks, key = { it.title }) { mark ->
            Surface(
                color = CardBg,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(0.5.dp, CardBorder),
                modifier = Modifier.fillMaxWidth(),
            ) {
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
                Surface(
                    color = CardBg,
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(0.5.dp, CardBorder),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("中途签到", color = Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                        record.midways.forEach { mark ->
                            Text(listOf(mark.title, mark.time).filter { it.isNotBlank() }.joinToString("  "), color = InkMid, fontSize = 13.sp)
                        }
                    }
                }
            }
        }
        if (record.multi) {
            item(key = "multi") {
                Surface(
                    color = CardBg,
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(0.5.dp, CardBorder),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("多次签到", color = Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        Text("${record.multiDone} / ${record.multiTotal}", color = Brand, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }
    }
}

@Composable
fun SignPage(route: String, state: PocketUiState, model: PocketViewModel, onDone: () -> Unit) {
    val id = route.substringAfter(":").substringBefore(":").toLongOrNull() ?: return
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var signOut by rememberSaveable(route) { mutableStateOf(route.endsWith(":out")) }
    var address by rememberSaveable(route) { mutableStateOf("") }
    var hint by rememberSaveable(route) { mutableStateOf("正在读取当前位置") }
    var locating by remember { mutableStateOf(false) }

    fun locate(overwrite: Boolean = false) {
        if (locating) return
        scope.launch {
            locating = true
            hint = "正在读取当前位置"
            try {
                val text = PocketLocation.address(context)
                if (overwrite || address.isBlank()) address = text
                hint = "已根据当前位置填入地址，可以修改后再提交。服务器只保存这段文字。"
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: PocketException) {
                hint = error.message ?: "定位失败，请手动填写地点"
            } catch (_: Exception) {
                hint = "定位失败，请手动填写地点"
            } finally {
                locating = false
            }
        }
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
        val allowed = granted[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            granted[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        if (allowed) locate() else hint = "没有定位权限，请手动填写地点。"
    }
    LaunchedEffect(route) {
        model.dismissMessage()
        val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (fine || coarse) locate() else permission.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
    }

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .imePadding()
            .navigationBarsPadding()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(selected = !signOut, onClick = { signOut = false }, label = { Text("签到") })
            FilterChip(selected = signOut, onClick = { signOut = true }, label = { Text("签退") })
        }
        Text("当前位置会转成地址文字后再提交，不会上传经纬度。", color = Ink, fontSize = 15.sp)
        OutlinedTextField(
            value = address,
            onValueChange = { address = it },
            label = { Text("地点") },
            trailingIcon = {
                IconButton(
                    onClick = {
                        val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                        val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                        if (fine || coarse) locate(overwrite = true)
                        else permission.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
                    },
                    enabled = !locating,
                ) {
                    if (locating) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                    else Icon(Icons.Outlined.MyLocation, "重新定位", tint = Brand)
                }
            },
            modifier = Modifier.fillMaxWidth(),
        )
        Text(hint, color = InkGray, fontSize = 12.sp, lineHeight = 18.sp)
        state.message?.let { PocketNote(it, state.error, model::dismissMessage) }
        val signPending = "activity:$id" in state.pendingWrites
        // 手动填写地点后即使定位仍在进行也可立即提交，避免室内定位慢卡死按钮
        Button(
            onClick = {
                model.perform(
                    id = id,
                    event = if (signOut) "signOut" else "signIn",
                    address = address,
                    onSuccess = onDone,
                )
            },
            enabled = !state.busy && !signPending && address.isNotBlank(),
            modifier = Modifier.fillMaxWidth(),
        ) {
            if (state.busy) {
                CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
            } else {
                Text(if (signOut) "确认签退" else "确认签到")
            }
        }
    }
}

@Composable
fun EvaluatePage(route: String, state: PocketUiState, model: PocketViewModel, onDone: () -> Unit) {
    val id = route.substringAfter(":").toLongOrNull() ?: return
    var star by rememberSaveable(route) { mutableIntStateOf(5) }
    var content by rememberSaveable(route) { mutableStateOf("") }
    LaunchedEffect(route) { model.dismissMessage() }
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .imePadding()
            .navigationBarsPadding()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("给这个活动打分", color = Ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            (1..5).forEach { value ->
                FilterChip(selected = star == value, onClick = { star = value }, label = { Text("$value 星") })
            }
        }
        OutlinedTextField(
            value = content,
            onValueChange = { content = it },
            label = { Text("评价") },
            modifier = Modifier.fillMaxWidth(),
            minLines = 3,
        )
        state.message?.let { PocketNote(it, state.error, model::dismissMessage) }
        Button(
            onClick = { model.perform(id, "evaluate", star = star, content = content, onSuccess = onDone) },
            enabled = !state.busy,
            modifier = Modifier.fillMaxWidth(),
        ) {
            if (state.busy) {
                CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
            } else {
                Text("提交评价")
            }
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
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { model.searchTribes(query) }),
            trailingIcon = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (query.isNotEmpty()) {
                        IconButton(onClick = {
                            query = ""
                            model.searchTribes("")
                        }) { Icon(Icons.Outlined.Clear, "清空", tint = InkMid) }
                    }
                    IconButton(onClick = { model.searchTribes(query) }) {
                        Icon(Icons.Outlined.Search, "搜索", tint = Brand)
                    }
                }
            },
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
        )
        LazyColumn(
            Modifier.fillMaxSize().navigationBarsPadding(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            state.message?.let { note ->
                item(key = "note") { PocketNote(note, state.error, model::dismissMessage) }
            }
            if (state.tribes.isEmpty() && !state.busy) {
                item(key = "empty") {
                    PocketEmptyBlock(
                        title = "没有找到部落",
                        retryLabel = "重新加载",
                        onRetry = { model.loadTribes(reset = true) },
                    )
                }
            }
            items(state.tribes, key = { it.id }) { tribe ->
                Surface(
                    onClick = { onOpen(tribe.id) },
                    color = CardBg,
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(0.5.dp, CardBorder),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(tribe.name, color = Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                        val meta = listOf(tribe.typeName, tribe.college, tribe.activeNum.takeIf { it.isNotBlank() }?.let { "活跃 $it" })
                            .filter { !it.isNullOrBlank() }
                            .joinToString(" · ")
                        if (meta.isNotBlank()) Text(meta, color = InkMid, fontSize = 12.sp)
                    }
                }
            }
            if (state.tribesMore) {
                item(key = "more") {
                    TextButton(onClick = { model.loadTribes(reset = false) }, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { Text("加载更多") }
                }
            }
        }
    }
}

@Composable
fun TribeDetailPage(state: PocketUiState, model: PocketViewModel, tribeId: Long) {
    val tribe = state.tribe
    if (tribe == null) {
        Box(Modifier.fillMaxSize().navigationBarsPadding(), contentAlignment = Alignment.Center) {
            if (state.busy || state.message == null) {
                CircularProgressIndicator()
            } else {
                PocketEmptyBlock(
                    title = "部落没有打开",
                    hint = state.message,
                    retryLabel = "重试",
                    onRetry = { if (tribeId > 0L) model.openTribe(tribeId) },
                )
            }
        }
        return
    }
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .navigationBarsPadding()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(tribe.name, color = Ink, fontSize = 22.sp, fontWeight = FontWeight.Bold)
        Text(listOf(tribe.typeName, tribe.college).filter { it.isNotBlank() }.joinToString(" · "), color = InkMid, fontSize = 13.sp)
        if (tribe.intro.isNotBlank()) Text(tribe.intro, color = Ink, fontSize = 14.sp, lineHeight = 22.sp)
        state.message?.let { PocketNote(it, state.error, model::dismissMessage) }
        when {
            "tribe:${tribe.id}" in state.pendingWrites -> OutlinedButton(
                onClick = { model.openTribe(tribe.id) }, enabled = !state.busy, modifier = Modifier.fillMaxWidth(),
            ) { Text("刷新部落详情") }
            tribe.member -> OutlinedButton(onClick = { model.exitTribe(tribe.id) }, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { Text("退出部落") }
            tribe.pending -> OutlinedButton(onClick = { model.cancelTribe(tribe.id) }, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { Text("取消申请") }
            else -> Button(onClick = { model.joinTribe(tribe.id) }, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { Text("申请加入") }
        }
    }
}

@Composable
fun MessagePage(state: PocketUiState, model: PocketViewModel) {
    var openKey by rememberSaveable { mutableStateOf<String?>(null) }
    LazyColumn(
        Modifier.fillMaxSize().navigationBarsPadding(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        state.message?.let { note ->
            item(key = "note") { PocketNote(note, state.error, model::dismissMessage) }
        }
        if (state.messages.isEmpty() && !state.busy) {
            item(key = "empty") {
                PocketEmptyBlock(
                    title = "暂无消息",
                    hint = "系统通知和校内通知会显示在这里",
                    retryLabel = "刷新",
                    onRetry = { model.loadMessages(reset = true) },
                )
            }
        }
        items(state.messages, key = { it.key }) { message ->
            val open = openKey == message.key
            Surface(
                onClick = { openKey = if (open) null else message.key },
                color = CardBg,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(0.5.dp, CardBorder),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(message.title, color = Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        if (!message.serverRead && message.kind == "sys") {
                            PocketPill("未读", tint = DotAccent, bg = DotAccent.copy(alpha = 0.14f))
                        }
                    }
                    Text(
                        listOf(if (message.kind == "sys") "系统通知" else "校内通知", message.time).filter { it.isNotBlank() }.joinToString(" · "),
                        color = InkGray,
                        fontSize = 12.sp,
                    )
                    if (open && message.content.isNotBlank()) Text(message.content, color = Ink, fontSize = 14.sp, lineHeight = 20.sp)
                }
            }
        }
        if (state.messagesMore) {
            item(key = "more") {
                TextButton(onClick = { model.loadMessages(reset = false) }, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { Text("加载更多") }
            }
        }
    }
}
