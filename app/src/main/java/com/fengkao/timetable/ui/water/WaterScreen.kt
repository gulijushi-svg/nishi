package com.fengkao.timetable.ui.water

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import com.fengkao.timetable.ui.service.rememberDeviceQrScanner
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.fengkao.timetable.ui.navigation.LocalPageActive
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fengkao.timetable.ui.theme.*
import androidx.compose.foundation.shape.CircleShape
import com.fengkao.timetable.ui.design.CardBorder
import com.fengkao.timetable.ui.design.HeroCard
import com.fengkao.timetable.ui.design.IconBadge
import com.fengkao.timetable.ui.design.SectionTitle
import com.fengkao.timetable.ui.design.cardSurface

@Composable
fun WaterScreen(model: WaterViewModel = viewModel(), embedded: Boolean = false) {
    LifeTheme { WaterScreenContent(model, embedded) }
}

@Composable
internal fun LifeTheme(kind: ServiceKind = ServiceKind.Drinking, content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = MaterialTheme.colorScheme.copy(
        primary = kind.ink, onPrimary = if (IsDark) Color(0xFF1C1C20) else Color.White,
        primaryContainer = kind.soft, onPrimaryContainer = kind.ink,
        surface = CardWhite, onSurface = InkDark, onSurfaceVariant = InkMid,
        background = SageBg, onBackground = InkDark,
    ), content = content)
}

@Composable
private fun WaterScreenContent(model: WaterViewModel, embedded: Boolean) {
    val state by model.state.collectAsStateWithLifecycle()
    val requestScan = rememberDeviceQrScanner(
        onCode = { model.bind(it, fromScan = true) },
        onError = model::message,
        onPermissionDenied = { model.message("未开启相机权限，可手动输入设备编号") },
    )
    val active = LocalPageActive.current
    LifecycleResumeEffect(active) {
        if (active) model.enter()
        onPauseOrDispose { }
    }
    if (state.loggedIn) {
        WaterControlScreen(
            state = state,
            embedded = embedded,
            onScan = requestScan,
            onBind = { raw, onBound -> model.bind(raw, onBound = onBound) },
            onSelect = model::select,
            onStart = model::start,
            onRefresh = model::refresh,
        )
    } else {
        LifePage(embedded = embedded, background = if (embedded) null else appBackground()) {
            if (!embedded) LifeHeader("喝水", "校园饮水", Icons.Outlined.WaterDrop)
            WaterLogin(state, model)
            ServiceMessage(state.message, state.error)
        }
    }
}

@Composable
internal fun WaterControlScreen(
    state: WaterUiState,
    embedded: Boolean,
    onScan: () -> Unit,
    onBind: (String, () -> Unit) -> Unit,
    onSelect: (String) -> Unit,
    onStart: () -> Unit,
    onRefresh: () -> Unit,
) {
    var manual by rememberSaveable { mutableStateOf(false) }
    var submitted by rememberSaveable { mutableStateOf(false) }
    val openManual = { submitted = false; manual = true }
    val device = state.device
    val started = state.startSeconds > 0
    val canBind = !state.busy && !started
    val status = when {
        started -> "已启动"
        state.busy -> "处理中"
        state.refreshFailed -> "更新失败"
        device == null -> "待绑定"
        else -> "已选设备"
    }
    LifePage(embedded = embedded, background = if (embedded) null else appBackground()) {
        if (!embedded) {
            Text("喝水", color = InkDark, style = AppType.title1,
                modifier = Modifier.semantics { heading() })
        }
        HeroCard(Modifier.fillMaxWidth(), contentPadding = PaddingValues(18.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Outlined.WaterDrop, null, Modifier.size(18.dp), tint = CampusHighlightInk)
                    Text("校园饮水", Modifier.weight(1f), color = CampusHighlightMuted, style = AppType.callout)
                    Text(
                        status,
                        modifier = Modifier.background(CampusHighlightInk.copy(alpha = 0.16f), CircleShape)
                            .padding(horizontal = 10.dp, vertical = 4.dp),
                        color = CampusHighlightInk,
                        style = AppType.caption,
                        fontWeight = FontWeight.Medium,
                    )
                }
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Text(
                        device?.name ?: "添加饮水设备",
                        color = CampusHighlightInk,
                        style = AppType.title1.copy(fontSize = 26.sp),
                    )
                    if (started) {
                        Text(
                            "00:${state.startSeconds.toString().padStart(2, '0')}",
                            color = CampusHighlightInk,
                            style = AppType.display.copy(
                                fontSize = 40.sp,
                                lineHeight = 46.sp,
                                fontFeatureSettings = AppType.TabularNumbers,
                            ),
                        )
                    }
                    Text(
                        when {
                            started -> "请在饮水机上选择水温并接水"
                            device == null -> "扫描机身二维码，或输入设备编号"
                            else -> "启动后，在饮水机上选择水温并接水"
                        },
                        color = CampusHighlightMuted,
                        style = AppType.callout,
                    )
                }
                if (device == null) {
                    WaterBindingButtons(enabled = canBind, onScan = onScan, onManual = openManual, featured = true)
                } else {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Button(
                            onClick = onStart,
                            enabled = !started && !state.busy,
                            modifier = Modifier.weight(1f).heightIn(min = 52.dp),
                            shape = AppShape.control,
                            colors = ButtonDefaults.buttonColors(
                                containerColor = CampusHighlightInk,
                                contentColor = CampusHighlightOnInk,
                                disabledContainerColor = CampusHighlightInk.copy(alpha = 0.18f),
                                disabledContentColor = CampusHighlightInk,
                            ),
                        ) {
                            when {
                                started -> Icon(Icons.Outlined.CheckCircle, null, Modifier.size(19.dp))
                                state.busy -> CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = LocalContentColor.current)
                                else -> Icon(Icons.Outlined.PowerSettingsNew, null, Modifier.size(19.dp))
                            }
                            Spacer(Modifier.width(8.dp))
                            Text(if (started) "已发送启动指令" else "启动饮水设备", style = AppType.headline)
                        }
                        FilledTonalIconButton(
                            onClick = onRefresh,
                            enabled = !state.busy && !started,
                            modifier = Modifier.size(52.dp),
                            shape = AppShape.control,
                            colors = IconButtonDefaults.filledTonalIconButtonColors(
                                containerColor = CampusHighlightInk.copy(alpha = 0.16f),
                                contentColor = CampusHighlightInk,
                                disabledContainerColor = CampusHighlightInk.copy(alpha = 0.08f),
                                disabledContentColor = CampusHighlightInk.copy(alpha = 0.5f),
                            ),
                        ) {
                            Icon(Icons.Outlined.Refresh, "刷新饮水设备")
                        }
                    }
                }
            }
        }
        if ((!started || state.error) && (state.message != null || state.refreshFailed)) {
            ServiceMessage(
                state.message ?: "设备更新失败，请重试",
                state.error || state.refreshFailed,
                state.error || state.refreshFailed,
                state.busy,
                onRefresh,
            )
        }
        if (state.devices.isNotEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                SectionTitle("我的设备")
                Surface(
                    shape = AppShape.card,
                    color = CardWhite,
                    border = CardBorder,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(Modifier.selectableGroup()) {
                        state.devices.forEachIndexed { index, item ->
                            if (index > 0) HorizontalDivider(Modifier.padding(start = 66.dp), color = Hairline)
                            val selected = item.id == state.selectedId
                            Row(
                                Modifier.fillMaxWidth()
                                    .selectable(selected, enabled = canBind, role = Role.RadioButton, onClick = { onSelect(item.id) })
                                    .padding(start = 16.dp, end = 14.dp, top = 12.dp, bottom = 12.dp),
                                horizontalArrangement = Arrangement.spacedBy(14.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                IconBadge(Icons.Outlined.LocalDrink, Accents.Water, size = 36.dp, shape = RoundedCornerShape(11.dp))
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(item.name, color = InkDark, style = AppType.body, fontWeight = FontWeight.Medium)
                                    Text("设备编号 ${item.id}", color = InkGray, style = AppType.caption)
                                }
                                RadioButton(
                                    selected = selected,
                                    onClick = null,
                                    enabled = canBind,
                                    colors = RadioButtonDefaults.colors(selectedColor = BrandInk, unselectedColor = InkFaint),
                                )
                            }
                        }
                    }
                }
                if (device != null) WaterBindingButtons(canBind, onScan, openManual)
            }
        }
    }
    if (manual) {
        var raw by rememberSaveable { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { manual = false },
            title = { Text("输入设备编号") },
            text = {
                val bindError = state.message?.takeIf { submitted && state.error }
                OutlinedTextField(raw, { raw = it; submitted = false }, label = { Text("设备编号或二维码内容") },
                    enabled = !state.busy, isError = bindError != null,
                    supportingText = bindError?.let { message -> { Text(message) } },
                    singleLine = true, modifier = Modifier.fillMaxWidth())
            },
            confirmButton = {
                TextButton(
                    onClick = { submitted = true; onBind(raw) { manual = false } },
                    enabled = raw.isNotBlank() && canBind,
                ) { Text("绑定设备") }
            },
            dismissButton = { TextButton(onClick = { manual = false }) { Text("取消") } },
            containerColor = SheetColor,
        )
    }
}

@Composable
private fun WaterBindingButtons(
    enabled: Boolean,
    onScan: () -> Unit,
    onManual: () -> Unit,
    featured: Boolean = false,
) {
    // featured：按钮坐在蓝色主视觉卡上，用白底蓝字；否则坐在画布上，用品牌蓝实心。
    val accent = if (featured) CampusHighlightInk else BrandInk
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Button(
            onClick = onScan,
            enabled = enabled,
            modifier = Modifier.weight(1f).heightIn(min = 50.dp),
            shape = AppShape.control,
            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp),
            colors = if (featured) {
                ButtonDefaults.buttonColors(
                    containerColor = CampusHighlightInk,
                    contentColor = CampusHighlightOnInk,
                    disabledContainerColor = CampusHighlightInk.copy(alpha = 0.18f),
                    disabledContentColor = CampusHighlightInk,
                )
            } else {
                ButtonDefaults.buttonColors(containerColor = BrandGreen, contentColor = Color.White)
            },
        ) {
            Icon(Icons.Outlined.QrCodeScanner, null, Modifier.size(18.dp))
            Spacer(Modifier.width(6.dp))
            Text("扫码绑定", style = AppType.callout, fontWeight = FontWeight.SemiBold)
        }
        OutlinedButton(
            onClick = onManual,
            enabled = enabled,
            modifier = Modifier.weight(1f).heightIn(min = 50.dp),
            shape = AppShape.control,
            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp),
            border = BorderStroke(1.dp, if (featured) CampusHighlightInk.copy(alpha = 0.4f) else HairlineStrong),
            colors = ButtonDefaults.outlinedButtonColors(contentColor = accent),
        ) {
            Text("输入编号", style = AppType.callout, fontWeight = FontWeight.SemiBold)
        }
    }
}

@Composable
internal fun WaterLogin(s: WaterUiState, model: WaterViewModel, showHeading: Boolean = true,
    submitLabel: String = "登录喝水账户") {
    LifeCard {
        if (showHeading) {
            Text("登录喝水账户", style = AppType.title2, color = InkDark)
            Spacer(Modifier.height(4.dp))
            Text("首次使用完成登录，之后即可直接接水", color = InkGray, style = AppType.footnote)
            Spacer(Modifier.height(22.dp))
        }
        OutlinedTextField(s.phone, model::phone, label = { Text("手机号") }, singleLine = true, enabled = !s.busy,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(s.graphCode, model::graph, label = { Text("图形验证码") }, singleLine = true,
                enabled = !s.busy, modifier = Modifier.weight(1f))
            TextButton(onClick = model::loadCaptcha, enabled = !s.busy && s.validPhone && s.configured,
                modifier = Modifier.width(112.dp).height(56.dp)) {
                if (s.captcha != null) Image(s.captcha.asImageBitmap(), "点击刷新图形验证码", Modifier.fillMaxSize())
                else Text("获取图形码", fontSize = 12.sp)
            }
        }
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(s.smsCode, model::sms, label = { Text("短信验证码") }, singleLine = true, enabled = !s.busy,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
            TextButton(onClick = model::sendSms,
                enabled = !s.busy && s.validPhone && s.captcha != null && s.graphCode.isNotBlank() && s.smsSeconds == 0,
                modifier = Modifier.width(112.dp)) { Text(if (s.smsSeconds > 0) "${s.smsSeconds}s 后重发" else "发送验证码", fontSize = 12.sp) }
        }
        Spacer(Modifier.height(22.dp))
        Button(onClick = model::login, enabled = !s.busy && s.validPhone && s.smsCode.isNotBlank() && s.configured,
            modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp), shape = AppShape.control,
            colors = ButtonDefaults.buttonColors(containerColor = ServiceKind.Drinking.action, contentColor = Color.White,
                disabledContainerColor = ServiceKind.Drinking.action.copy(alpha = if (IsDark) 0.45f else 0.38f),
                disabledContentColor = Color.White.copy(alpha = 0.85f))) {
            if (s.busy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = Color.White)
            else Text(submitLabel, style = AppType.headline)
        }
        Spacer(Modifier.height(12.dp))
        Text(if (s.configured) "登录信息加密保存在本机" else "喝水服务暂未开放，配置完成后即可登录", color = InkGray, fontSize = 12.sp)
    }
}

@Composable
internal fun LifePage(
    embedded: Boolean = false,
    background: Brush? = appBackground(),
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(
        Modifier.fillMaxSize().then(if (background != null) Modifier.background(background) else Modifier)
            .then(if (embedded) Modifier else Modifier.statusBarsPadding())
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp)
            .padding(top = if (embedded) 10.dp else 12.dp, bottom = bottomBarClearance() + 4.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp), content = content)
}

@Composable
internal fun LifeHeader(title: String, subtitle: String, icon: androidx.compose.ui.graphics.vector.ImageVector,
    kind: ServiceKind = ServiceKind.Drinking) {
    Row(Modifier.fillMaxWidth().clip(AppShape.card).background(kind.soft).padding(20.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Box(Modifier.size(56.dp).background(kind.ink.copy(alpha = 0.14f), AppShape.tile), contentAlignment = Alignment.Center) {
            Icon(icon, null, Modifier.size(30.dp), tint = kind.ink)
        }
        Column(Modifier.weight(1f)) {
            Text(title, style = AppType.title1, color = InkDark)
            Text(subtitle, style = AppType.callout, color = InkMid)
        }
    }
}

@Composable
internal fun LifeCard(content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth().cardSurface(AppShape.card).padding(20.dp), content = content)
}
