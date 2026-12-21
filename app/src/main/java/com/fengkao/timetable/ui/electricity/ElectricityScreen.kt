package com.fengkao.timetable.ui.electricity

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.BatteryAlert
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.fengkao.timetable.data.electricity.ElectricityRoom
import com.fengkao.timetable.ui.theme.BrandInk
import com.fengkao.timetable.ui.theme.CardWhite
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkGray
import com.fengkao.timetable.ui.theme.InkMid
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.outlined.Bolt
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import com.fengkao.timetable.ui.design.CardBorder
import com.fengkao.timetable.ui.design.IconBadge
import com.fengkao.timetable.ui.design.Pill
import com.fengkao.timetable.ui.design.PrimaryButton
import com.fengkao.timetable.ui.design.SoftButton
import com.fengkao.timetable.ui.theme.Accents
import com.fengkao.timetable.ui.theme.AppShape
import com.fengkao.timetable.ui.theme.AppType
import com.fengkao.timetable.ui.theme.SheetColor
import com.fengkao.timetable.ui.theme.SurfaceMuted

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ElectricityScreen(model: ElectricityViewModel, modifier: Modifier = Modifier) {
    val state by model.state.collectAsStateWithLifecycle()
    var thresholdDialog by rememberSaveable { mutableStateOf(false) }
    var accountDialogDismissed by rememberSaveable { mutableStateOf(false) }
    var showBindDialog by rememberSaveable { mutableStateOf(false) }
    var unbindTarget by remember { mutableStateOf<ElectricityRoom?>(null) }

    PullToRefreshBox(
        isRefreshing = state.busy && !state.recoveringAccount,
        onRefresh = model::refresh,
        modifier = modifier.fillMaxSize(),
    ) {
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(horizontal = 20.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            "宿舍剩余电量",
                            color = InkDark,
                            style = AppType.title2,
                            modifier = Modifier.semantics { heading() },
                        )
                        Text(
                            if (state.fetchedAt > 0L) "更新于 ${formatTime(state.fetchedAt)}" else "从完美校园读取",
                            color = InkGray,
                            style = AppType.footnote,
                        )
                    }
                    TextButton(onClick = { showBindDialog = true }, enabled = !state.busy) {
                        Text("绑定房间", style = AppType.callout, fontWeight = FontWeight.SemiBold)
                    }
                    IconButton(onClick = model::refresh, enabled = !state.busy) {
                        if (state.busy) {
                            CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = BrandInk)
                        } else {
                            Icon(Icons.Outlined.Refresh, "刷新电费", tint = BrandInk)
                        }
                    }
                }
            }
            if (state.recoveringAccount) {
                item {
                    Surface(color = CardWhite, shape = AppShape.tile, border = CardBorder) {
                        Row(
                            Modifier.fillMaxWidth().padding(18.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = BrandInk)
                            Text("正在从已登录的教务个人信息中恢复学号…", color = InkMid, style = AppType.footnote)
                        }
                    }
                }
            }
            state.message?.let { message ->
                item {
                    Surface(
                        color = if (state.error) Accents.Danger.soft else CardWhite,
                        shape = AppShape.tile,
                        border = if (state.error) null else CardBorder,
                    ) {
                        Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 6.dp)) {
                            Text(message, color = InkDark, style = AppType.footnote)
                            // 未登录教务时再刷也是同一条提示；重试入口只留给真正的网络/解析失败。
                            if (!state.busy && !state.needsAccount) {
                                TextButton(
                                    onClick = model::refresh,
                                    contentPadding = PaddingValues(horizontal = 0.dp),
                                ) { Text("重新查询", style = AppType.callout, fontWeight = FontWeight.SemiBold) }
                            } else {
                                Spacer(Modifier.height(8.dp))
                            }
                        }
                    }
                }
            }
            if (state.needsAccount && accountDialogDismissed) {
                item {
                    PrimaryButton("填写电费学号", onClick = { accountDialogDismissed = false }, modifier = Modifier.fillMaxWidth())
                }
            }
            items(state.rooms, key = { it.roomName }) { room ->
                ElectricityRoomCard(room, state.threshold) { unbindTarget = room }
            }
            item {
                ThresholdCard(state.threshold) { thresholdDialog = true }
            }
            item {
                Text(
                    if (state.offline) "当前网络读取失败，显示最近一次缓存。" else "每天最多发送一次低电量提醒，可在系统设置中关闭通知。",
                    color = InkGray,
                    style = AppType.caption,
                    modifier = Modifier.padding(horizontal = 6.dp),
                )
            }
        }
    }

    if (showBindDialog) {
        ElectricityBindDialog(
            account = state.account,
            onDismiss = { showBindDialog = false },
            onBound = {
                showBindDialog = false
                model.refresh()
            },
        )
    }

    unbindTarget?.let { room ->
        AlertDialog(
            onDismissRequest = { unbindTarget = null },
            title = { Text("解绑房间") },
            text = { Text("确定解绑「${room.roomName}」吗？") },
            confirmButton = {
                TextButton(onClick = {
                    unbindTarget = null
                    model.unbind(room)
                }) { Text("解绑") }
            },
            dismissButton = { TextButton(onClick = { unbindTarget = null }) { Text("取消") } },
            containerColor = SheetColor,
        )
    }

    if (thresholdDialog) {
        var draft by remember { mutableFloatStateOf(state.threshold.toFloat()) }
        AlertDialog(
            onDismissRequest = { thresholdDialog = false },
            title = { Text("低电量提醒阈值") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("剩余电量低于 ${draft.toInt()} 度时提醒", color = InkDark)
                    Slider(
                        value = draft,
                        onValueChange = { draft = it },
                        valueRange = 1f..100f,
                        steps = 98,
                    )
                    Text("默认 15 度，可设置为 1–100 度。", color = InkGray, fontSize = 12.sp)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    model.setThreshold(draft.toInt())
                    thresholdDialog = false
                }) { Text("保存") }
            },
            dismissButton = { TextButton(onClick = { thresholdDialog = false }) { Text("取消") } },
            containerColor = SheetColor,
        )
    }

    if (state.needsAccount && !accountDialogDismissed) {
        var account by rememberSaveable { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { accountDialogDismissed = true },
            title = { Text("填写电费学号") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("教务系统未登录时，电费查询需要单独填写学号。该学号只用于电费查询，不影响课表和成绩。", color = InkGray, fontSize = 12.sp, lineHeight = 18.sp)
                    OutlinedTextField(
                        value = account,
                        onValueChange = { account = it.filter(Char::isDigit).take(32) },
                        label = { Text("电费学号") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                    )
                }
            },
            confirmButton = {
                TextButton(
                    onClick = { model.saveAccount(account) },
                    enabled = account.length >= 4,
                ) { Text("保存并查询") }
            },
            dismissButton = { TextButton(onClick = { accountDialogDismissed = true }) { Text("稍后") } },
            containerColor = SheetColor,
        )
    }
}

@Composable
private fun ElectricityRoomCard(room: ElectricityRoom, threshold: Int, onUnbind: () -> Unit) {
    val low = room.remainingKwh < threshold
    val accent = if (low) Accents.Danger else Accents.Power
    Surface(color = CardWhite, shape = AppShape.card, border = CardBorder) {
        Column(Modifier.fillMaxWidth().padding(start = 18.dp, end = 8.dp, top = 10.dp, bottom = 18.dp)) {
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                IconBadge(if (low) Icons.Outlined.BatteryAlert else Icons.Outlined.Bolt, accent, size = 36.dp)
                Text(room.roomName, color = InkDark, style = AppType.headline, modifier = Modifier.weight(1f))
                if (low) Pill("低电量", accent)
                TextButton(onClick = onUnbind) {
                    Text("解绑", color = InkGray, style = AppType.footnote)
                }
            }
            Column(Modifier.padding(end = 10.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        formatNumber(room.remainingKwh),
                        color = if (low) accent.fg else InkDark,
                        style = AppType.display.copy(
                            fontSize = 44.sp,
                            lineHeight = 50.sp,
                            fontFeatureSettings = AppType.TabularNumbers,
                        ),
                    )
                    Text("度", color = InkGray, style = AppType.body, modifier = Modifier.padding(bottom = 9.dp))
                }
                // 进度条的满格是提醒阈值：低于阈值时它会缩短并变红，高于阈值时是满的。
                Box(Modifier.fillMaxWidth().height(8.dp).clip(CircleShape).background(SurfaceMuted)) {
                    Box(
                        Modifier.fillMaxWidth((room.remainingKwh / threshold).coerceIn(0.0, 1.0).toFloat())
                            .height(8.dp).clip(CircleShape).background(accent.fg),
                    )
                }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        "已用 ${formatNumber(room.usedKwh)} 度",
                        color = InkGray,
                        style = AppType.footnote,
                        modifier = Modifier.weight(1f),
                    )
                    val power = if (room.isPoweredOn) Accents.Success.fg else InkGray
                    Box(Modifier.size(7.dp).background(power, CircleShape))
                    Spacer(Modifier.width(6.dp))
                    Text(
                        if (room.isPoweredOn) "供电正常" else "当前未供电",
                        color = power,
                        style = AppType.footnote,
                        fontWeight = FontWeight.Medium,
                    )
                }
            }
        }
    }
}

@Composable
private fun ThresholdCard(threshold: Int, onClick: () -> Unit) {
    Surface(color = CardWhite, shape = AppShape.card, border = CardBorder) {
        Row(
            Modifier.fillMaxWidth().padding(16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            IconBadge(Icons.Outlined.Notifications, Accents.Brand, size = 36.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("低电量提醒", color = InkDark, style = AppType.body, fontWeight = FontWeight.Medium)
                Text("阈值 $threshold 度 · 每天最多一次", color = InkGray, style = AppType.caption)
            }
            SoftButton("设置", onClick = onClick, minHeight = 40.dp)
        }
    }
}

private fun formatNumber(value: Double): String =
    if (value == value.toLong().toDouble()) value.toLong().toString()
    else String.format(Locale.CHINA, "%.2f", value)

private fun formatTime(timestamp: Long): String = runCatching {
    DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")
        .withZone(ZoneId.systemDefault())
        .format(Instant.ofEpochMilli(timestamp))
}.getOrDefault("--")
