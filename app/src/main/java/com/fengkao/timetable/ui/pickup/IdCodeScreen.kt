package com.fengkao.timetable.ui.pickup

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.ui.semantics.Role
import androidx.compose.material.icons.outlined.QrCode2
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.Fullscreen
import androidx.compose.material.icons.outlined.VerifiedUser
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import com.fengkao.timetable.BuildConfig
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.LaunchedEffect
import com.fengkao.timetable.data.pickup.model.CodeType
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.ui.theme.bottomBarClearance

@Composable
fun ExpressHub(
    embedded: Boolean = false,
    onOpenAccounts: ((Platform) -> Unit)? = null,
    showIdentity: Boolean,
    onShowIdentity: (Boolean) -> Unit,
) {
    val page = if (showIdentity) 1 else 0
    var pasteOnly by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = if (embedded) 16.dp else 20.dp, vertical = 8.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f))
                .padding(3.dp),
        ) {
            listOf("包裹", "身份码").forEachIndexed { index, label ->
                val selected = page == index
                Row(
                    modifier = Modifier.weight(1f).clip(RoundedCornerShape(10.dp))
                        .background(if (selected) MaterialTheme.colorScheme.surface else Color.Transparent)
                        .selectable(selected, role = Role.Tab, onClick = { onShowIdentity(index == 1); pasteOnly = false })
                        .heightIn(min = 43.dp).padding(vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.Center,
                ) {
                    val tint = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant
                    Icon(if (index == 0) Icons.Outlined.Inventory2 else Icons.Outlined.QrCode2, null, Modifier.size(19.dp), tint)
                    Spacer(Modifier.width(6.dp))
                    Text(label, fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium, color = tint, fontSize = 15.sp)
                }
            }
        }
        Box(Modifier.weight(1f)) {
            if (page == 0) ExpressScreen(
                embedded = embedded,
                onOpenAccounts = onOpenAccounts?.let { open -> { open(Platform.TAOBAO) } },
                pasteOnly = pasteOnly,
                onEndPaste = { pasteOnly = false },
            )
            else IdCodeScreen(
                embedded = embedded, onOpenAccounts = onOpenAccounts,
                onUseNotification = { pasteOnly = true; onShowIdentity(false) },
            )
        }
    }
}

@Composable
fun IdCodeScreen(
    vm: IdCodeViewModel = viewModel(factory = PickupVmFactories.identity()),
    embedded: Boolean = false,
    onOpenAccounts: ((Platform) -> Unit)? = null,
    onUseNotification: (() -> Unit)? = null,
) {
    val state by vm.state.collectAsState()
    val context = LocalContext.current
    val countdown = state.seconds
    val accounts by vm.loginStates.collectAsState()
    val identityChoice by vm.identityChoice.collectAsState()
    var showChoice by remember { mutableStateOf(false) }
    var fullscreen by remember(state.entry, state.code != null) { mutableStateOf(false) }
    var showWeb by remember(state.entry) { mutableStateOf(false) }
    var useBarcode by remember(state.entry) { mutableStateOf(false) }
    val type = if (useBarcode) CodeType.BARCODE else state.code?.type ?: CodeType.BARCODE
    val lifecycleOwner = LocalLifecycleOwner.current
    val active = com.fengkao.timetable.ui.navigation.LocalPageActive.current
    val supportsProfiles = remember { StationWebSession.supportsProfiles() }
    val inlineCainiaoEligible = supportsProfiles &&
        BuildConfig.BUILD_TYPE != "demo" &&
        state.entry == IdentityEntry.CAINIAO &&
        state.code == null &&
        state.loggedIn &&
        state.requirement != null
    var keepInlineCainiao by remember { mutableStateOf(false) }
    LaunchedEffect(state.entry, state.code, state.loggedIn, inlineCainiaoEligible) {
        if (inlineCainiaoEligible) keepInlineCainiao = true
        if (state.entry != IdentityEntry.CAINIAO || state.code != null || !state.loggedIn) {
            keepInlineCainiao = false
        }
    }
    val showInlineCainiao = inlineCainiaoEligible || (
        keepInlineCainiao &&
            supportsProfiles &&
            BuildConfig.BUILD_TYPE != "demo" &&
            state.entry == IdentityEntry.CAINIAO &&
            state.code == null &&
            state.loggedIn
        )
    // 保护普通卡片及最近任务预览。无网络的演示包只展示不可用的样例，用于界面测试。
    if (active && (state.code != null || showInlineCainiao) && BuildConfig.BUILD_TYPE != "demo") {
        DisposableEffect(context) {
            val secure = android.view.WindowManager.LayoutParams.FLAG_SECURE
            val window = context.findActivity()?.window?.takeIf { (it.attributes.flags and secure) == 0 }
            window?.addFlags(secure)
            onDispose { window?.clearFlags(secure) }
        }
    }
    LaunchedEffect(lifecycleOwner, vm, active) {
        if (active) lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) { vm.showWhileVisible() }
    }
    Column(
        Modifier
            .fillMaxSize()
            .then(if (showInlineCainiao) Modifier else Modifier.verticalScroll(rememberScrollState()))
            .padding(horizontal = if (embedded) 16.dp else 20.dp)
            .padding(bottom = if (embedded) bottomBarClearance() else 24.dp),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                "选择取件平台",
                modifier = Modifier.weight(1f),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                fontSize = 13.sp,
            )
            TextButton(onClick = { showChoice = true }) { Text("显示平台", fontWeight = FontWeight.SemiBold) }
            if (onOpenAccounts != null) {
                TextButton(onClick = { onOpenAccounts(state.selected) }) { Text("管理账号", fontWeight = FontWeight.SemiBold) }
            }
        }
        val visibleEntries = state.enabledEntries.ifEmpty { IdentityEntry.entries.toList() }
        if (visibleEntries.size > 1) {
            BoxWithConstraints(Modifier.fillMaxWidth()) {
                // 按当前字号给最长的「拼多多」留出一行，窄屏切为两列。
                val minTile = (45f * LocalDensity.current.fontScale + 14f).dp
                val columns = if (maxWidth >= minTile * visibleEntries.size + 8.dp * (visibleEntries.size - 1)) {
                    visibleEntries.size
                } else {
                    minOf(2, visibleEntries.size)
                }
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (row in visibleEntries.chunked(columns)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            for (entry in row) {
                                val platform = entry.platform
                                val selected = entry == state.entry
                                val account = accounts[platform]
                                val scheme = MaterialTheme.colorScheme
                                val shape = RoundedCornerShape(14.dp)
                                Column(
                                    modifier = Modifier.weight(1f).clip(shape)
                                        .background(if (selected) scheme.primaryContainer else scheme.surface)
                                        .border(1.dp, if (selected) scheme.primary else scheme.outlineVariant, shape)
                                        .selectable(selected, role = Role.Tab, onClick = { vm.select(entry) })
                                        .padding(vertical = 10.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                ) {
                                    Text(entry.label, fontWeight = FontWeight.SemiBold, color = if (selected) scheme.primary else scheme.onSurface, fontSize = 15.sp)
                                    Spacer(Modifier.height(3.dp))
                                    Text(
                                        when {
                                            account?.needRelogin == true -> "需重登"
                                            selected && entry == IdentityEntry.CAINIAO && showInlineCainiao -> "页内出码"
                                            selected && state.stationLabel != null -> state.stationLabel.orEmpty()
                                            entry == IdentityEntry.CAINIAO && selected && state.code != null -> "可出示"
                                            entry == IdentityEntry.CAINIAO && account?.loggedIn == true -> "查出库码"
                                            entry == IdentityEntry.CAINIAO -> "可用网页"
                                            account?.loggedIn == true -> "已登录"
                                            else -> "未登录"
                                        },
                                        color = when {
                                            account?.needRelogin == true -> scheme.error
                                            account?.loggedIn == true -> scheme.primary
                                            else -> scheme.onSurfaceVariant
                                        },
                                        style = MaterialTheme.typography.labelSmall,
                                    )
                                }
                            }
                        }
                    }
                }
            }
            Spacer(Modifier.height(16.dp))
        } else {
            Spacer(Modifier.height(8.dp))
        }
        val code = state.code
        val loggedIn = state.loggedIn
        if (showInlineCainiao) {
            InlineCainiaoCard(
                account = vm.stationAccount.takeIf { accounts[Platform.TAOBAO]?.needRelogin != true },
                modifier = Modifier.fillMaxWidth().weight(1f),
                onRefreshNative = vm::refresh,
                onOpenFullWeb = { showWeb = true },
                onUseNotification = onUseNotification,
            )
        } else if (code == null) {
            Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                Column(
                    Modifier.fillMaxWidth().padding(horizontal = 22.dp, vertical = 32.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    val failed = state.error != null && !state.needsActivation
                    if (state.loading) CircularProgressIndicator(Modifier.size(36.dp), strokeWidth = 3.dp)
                    else Box(
                        Modifier.size(60.dp).background(MaterialTheme.colorScheme.primaryContainer, RoundedCornerShape(18.dp)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            if (failed) Icons.Outlined.WarningAmber else if (state.needsActivation) Icons.Outlined.VerifiedUser
                            else Icons.Outlined.QrCode2,
                            null, Modifier.size(34.dp), MaterialTheme.colorScheme.primary,
                        )
                    }
                    Spacer(Modifier.height(16.dp))
                    Text(
                        state.title,
                        fontWeight = FontWeight.Bold, fontSize = 19.sp, textAlign = TextAlign.Center,
                    )
                    if (!state.loading) {
                        Spacer(Modifier.height(8.dp))
                        Text(
                            state.error ?: if (state.entry == IdentityEntry.CAINIAO) {
                                "登录淘宝可直接查码。也可以在泥石内打开菜鸟官方网页，按提示登录、绑定或出示出库码。"
                            } else "登录后可在这里出示身份码，到站时点按放大。",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center,
                        )
                        if (state.selected == Platform.TAOBAO && (loggedIn || state.entry == IdentityEntry.CAINIAO)) {
                            Spacer(Modifier.height(16.dp))
                            if (state.entry == IdentityEntry.TAOBAO) {
                                Button(
                                    onClick = vm::openCainiao,
                                    modifier = Modifier.fillMaxWidth().heightIn(min = 46.dp), shape = RoundedCornerShape(14.dp),
                                ) { Text("查看菜鸟出库码") }
                                Spacer(Modifier.height(6.dp))
                                OutlinedButton(
                                    onClick = { showWeb = true },
                                    modifier = Modifier.fillMaxWidth().heightIn(min = 46.dp), shape = RoundedCornerShape(14.dp),
                                ) { Text("在泥石内打开菜鸟网页") }
                            } else {
                                Button(
                                    onClick = { showWeb = true },
                                    modifier = Modifier.fillMaxWidth().heightIn(min = 46.dp), shape = RoundedCornerShape(14.dp),
                                ) { Text("在泥石内打开菜鸟网页") }
                            }
                            Spacer(Modifier.height(8.dp))
                            Text(
                                "网页可能需要单独登录，请核对收件账号。",
                                style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            if (loggedIn && onUseNotification != null) {
                                Spacer(Modifier.height(6.dp))
                                TextButton(onClick = onUseNotification) { Text("粘贴取件通知") }
                            }
                        }
                        if (!loggedIn && onOpenAccounts != null) {
                            Spacer(Modifier.height(22.dp))
                            Button(onClick = { onOpenAccounts(state.selected) },
                                modifier = Modifier.fillMaxWidth().heightIn(min = 46.dp), shape = RoundedCornerShape(14.dp)) {
                                Text("登录${state.selected.label}", fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }
            }
        } else {
            Card(
                Modifier.fillMaxWidth().clickable { fullscreen = true },
                colors = CardDefaults.cardColors(containerColor = Color.White),
                elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
            ) {
                Column(
                    Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text(state.entry.title, modifier = Modifier.weight(1f), fontWeight = FontWeight.Bold, color = Color(0xFF1A1B23), fontSize = 16.sp)
                        if (countdown != null) {
                            Text(formatRemain(countdown), fontSize = 12.sp, color = Color(0xFF174B8E),
                                modifier = Modifier.background(Color(0xFFEDF3FC), RoundedCornerShape(20.dp))
                                    .padding(horizontal = 10.dp, vertical = 4.dp))
                        }
                    }
                    Spacer(Modifier.height(12.dp))
                    BarcodeImage(
                        content = code.content,
                        type = type,
                        modifier = Modifier.fillMaxWidth(if (type == CodeType.QR) 0.75f else 1f).aspectRatio(if (type == CodeType.QR) 1f else 10f / 3f),
                        contentDescription = state.entry.title,
                    )
                    Spacer(Modifier.height(12.dp))
                    Text(
                        code.content,
                        modifier = Modifier.fillMaxWidth(),
                        style = MaterialTheme.typography.titleMedium.copy(
                            lineBreak = androidx.compose.ui.text.style.LineBreak.Heading,
                        ),
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        fontSize = 18.sp,
                        lineHeight = 24.sp,
                        letterSpacing = 0.5.sp,
                        color = Color(0xFF1A1B23),
                        textAlign = TextAlign.Center,
                    )
                    Spacer(Modifier.height(8.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Outlined.Fullscreen, null, Modifier.size(18.dp), Color(0xFF46464F))
                        Text("点按全屏出示", fontSize = 12.sp, color = Color(0xFF46464F))
                    }
                }
            }
        }
        if (!showInlineCainiao && !state.loading && loggedIn) {
            Spacer(Modifier.height(16.dp))
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if (code?.type == CodeType.QR) {
                    androidx.compose.material3.OutlinedButton(
                        onClick = { useBarcode = !useBarcode }, modifier = Modifier.weight(1f).heightIn(min = 46.dp),
                        shape = RoundedCornerShape(14.dp),
                    ) { Text(if (useBarcode) "显示二维码" else "显示条形码") }
                }
                if (state.selected == Platform.TAOBAO && code == null) {
                    TextButton(onClick = vm::refresh, modifier = Modifier.weight(1f).heightIn(min = 46.dp)) {
                        Icon(Icons.Filled.Refresh, null, Modifier.size(18.dp))
                        Spacer(Modifier.width(4.dp))
                        Text(if (state.needsActivation) "重新查询" else "重新获取")
                    }
                } else {
                    Button(onClick = vm::refresh, modifier = Modifier.weight(1f).heightIn(min = 46.dp), shape = RoundedCornerShape(14.dp)) {
                        Icon(Icons.Filled.Refresh, null, Modifier.size(18.dp))
                        Spacer(Modifier.width(4.dp))
                        Text(when {
                            code == null -> "重新获取"
                            state.entry == IdentityEntry.CAINIAO -> "刷新出库码"
                            else -> "刷新身份码"
                        })
                    }
                }
            }
        }
        if (code != null) {
            Spacer(Modifier.height(16.dp))
            Row(Modifier.align(Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Outlined.VerifiedUser, null, Modifier.size(16.dp), MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.width(5.dp))
                Text("仅供本人取件，请勿转发", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
            }
            if (state.entry == IdentityEntry.CAINIAO) {
                TextButton(onClick = { showWeb = true }, Modifier.align(Alignment.CenterHorizontally)) {
                    Text("在泥石内打开菜鸟网页")
                }
            }
        }
    }
    if (showChoice) {
        IdentityChoiceDialog(
            choice = identityChoice,
            loginStates = accounts,
            onDismiss = { showChoice = false },
            onToggle = vm::setEntryEnabled,
        )
    }
    LaunchedEffect(active, state.offerStationWeb, showInlineCainiao) {
        if (active && state.offerStationWeb && vm.consumeStationWeb() && !showInlineCainiao) {
            showWeb = true
        }
    }
    if (active && showWeb) {
        StationWebDialog(
            account = vm.stationAccount.takeIf { accounts[Platform.TAOBAO]?.needRelogin != true },
            onClose = { showWeb = false },
            onCheck = if (accounts[Platform.TAOBAO]?.let { it.loggedIn && !it.needRelogin } != true) null else ({
                showWeb = false
                vm.returnFromStationWeb()
            }),
        )
    }
    if (active && fullscreen && state.code != null) {
        val shown = state.code
        val activity = LocalContext.current.findActivity()
        DisposableEffect(Unit) {
            val previous = activity?.window?.attributes?.screenBrightness
            activity?.window?.let { window ->
                val attrs = window.attributes
                attrs.screenBrightness = 1f
                window.attributes = attrs
            }
            onDispose {
                if (activity != null && previous != null) {
                    val attrs = activity.window.attributes
                    attrs.screenBrightness = previous
                    activity.window.attributes = attrs
                }
            }
        }
        Dialog(onDismissRequest = { fullscreen = false }, properties = DialogProperties(usePlatformDefaultWidth = false, securePolicy = androidx.compose.ui.window.SecureFlagPolicy.SecureOn)) {
            Column(
                Modifier.fillMaxSize().background(Color.White).clickable { fullscreen = false }.padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Text(state.entry.title, fontWeight = FontWeight.Bold, fontSize = 18.sp, color = Color.Black)
                if (shown != null) {
                    Spacer(Modifier.height(16.dp))
                    BarcodeImage(
                        content = shown.content,
                        type = type,
                        modifier = Modifier.fillMaxWidth(if (type == CodeType.QR) 0.75f else 1f).aspectRatio(if (type == CodeType.QR) 1f else 10f / 3f),
                        contentDescription = "全屏身份码",
                    )
                    Spacer(Modifier.height(16.dp))
                    Text(shown.content, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, color = Color.Black)
                }
                Spacer(Modifier.height(12.dp))
                Text("点按任意处退出", color = Color.Gray, fontSize = 13.sp)
            }
        }
    }
}

private fun formatRemain(seconds: Long?): String {
    if (seconds == null) return ""
    val m = seconds / 60
    val s = seconds % 60
    return "%d:%02d 后刷新".format(m, s)
}

internal fun android.content.Context.findActivity(): android.app.Activity? {
    var current = this
    while (current is android.content.ContextWrapper) {
        if (current is android.app.Activity) return current
        current = current.baseContext
    }
    return null
}
