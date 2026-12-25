package com.fengkao.timetable.ui.pickup

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.window.DialogWindowProvider
import androidx.compose.ui.window.SecureFlagPolicy
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.compose.material.icons.outlined.QrCode2
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.VerifiedUser
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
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
import androidx.compose.ui.graphics.luminance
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
    val initialState = remember(vm) { vm.snapshotWithoutSeconds() }
    val state by remember(vm) {
        kotlinx.coroutines.flow.flow {
            var prev: IdCodeUiState? = null
            vm.state.collect { raw ->
                val stripped = raw.copy(seconds = null)
                if (stripped != prev) {
                    prev = stripped
                    emit(stripped)
                }
            }
        }
    }.collectAsState(initial = initialState)
    val context = LocalContext.current
    val accounts by vm.loginStates.collectAsState()
    var showChoice by remember { mutableStateOf(false) }
    var fullscreen by remember(state.entry, state.code != null) { mutableStateOf(false) }
    var showWeb by remember(state.entry) { mutableStateOf(false) }
    var preferredBarcode by remember(state.entry) { mutableStateOf<Boolean?>(null) }
    val displayCode = state.code
    val type = displayCode?.let { resolveDisplayCodeType(it, preferredBarcode) } ?: CodeType.BARCODE
    val canToggleFormat = displayCode?.let { canToggleBarcodeFormat(it) } == true
    val isDemo = BuildConfig.BUILD_TYPE == "demo"
    val lifecycleOwner = LocalLifecycleOwner.current
    val active = com.fengkao.timetable.ui.navigation.LocalPageActive.current
    val supportsProfiles = remember { StationWebSession.supportsProfiles() }
    val useInlineCainiao = supportsProfiles && !isDemo
    val dark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val cardInk = if (dark) Color(0xFFF2F5FA) else Color(0xFF1A1B23)
    val inlineOwner = state.inlineCainiaoOwner?.takeIf {
        active && useInlineCainiao && it == vm.stationAccount &&
            accounts[Platform.TAOBAO]?.needRelogin != true && IdentityEntry.CAINIAO in state.enabledEntries
    }
    val displayedOwner = inlineOwner.takeIf { state.entry == IdentityEntry.CAINIAO }
    var bright by remember(active, state.entry, state.code != null, displayedOwner) {
        mutableStateOf(false)
    }
    val showInlineCainiao = displayedOwner != null && state.loggedIn && state.code == null
    LaunchedEffect(inlineOwner, showInlineCainiao) {
        if (inlineOwner != null && !showInlineCainiao) {
            kotlinx.coroutines.delay(STATION_IDLE_LIMIT_MS)
            vm.releaseHiddenStation(inlineOwner)
        }
    }
    LaunchedEffect(active) {
        if (!active) fullscreen = false
    }
    LifecycleEventEffect(Lifecycle.Event.ON_PAUSE) {
        bright = false
        fullscreen = false
    }
    LaunchedEffect(active, state.refreshNoticeId) {
        val message = state.error
        if (active && state.refreshNoticeId > 0L && state.code != null && !message.isNullOrBlank()) {
            Toast.makeText(context, message, Toast.LENGTH_SHORT).show()
        }
    }
    // 在身份码页活跃期间持续防截屏（切平台或刷新不闪烁解除）。无网络的演示包只展示不可用的样例。
    if (active && !isDemo) {
        DisposableEffect(context) {
            val secure = android.view.WindowManager.LayoutParams.FLAG_SECURE
            val window = context.findActivity()?.window?.takeIf { (it.attributes.flags and secure) == 0 }
            window?.addFlags(secure)
            onDispose { window?.clearFlags(secure) }
        }
    }
    LaunchedEffect(lifecycleOwner, vm, active, useInlineCainiao) {
        if (active) lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            vm.showWhileVisible(useInlineCainiao)
        }
    }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val visibleEntries = state.enabledEntries.ifEmpty { IdentityEntry.entries.toList() }
        val fontScale = LocalDensity.current.fontScale
        val pickerHorizontalPadding = if (embedded) 32.dp else 40.dp
        val pickerWidth = (maxWidth - pickerHorizontalPadding).coerceAtLeast(0.dp)
        // 按当前字号给最长的「拼多多」留出一行，窄屏切为两列。
        val minTile = (45f * fontScale + 14f).dp
        val pickerColumns = if (visibleEntries.size <= 1) {
            1
        } else if (pickerWidth >= minTile * visibleEntries.size + 8.dp * (visibleEntries.size - 1)) {
            visibleEntries.size
        } else {
            minOf(2, visibleEntries.size)
        }
        val pickerRows = if (visibleEntries.size > 1) {
            (visibleEntries.size + pickerColumns - 1) / pickerColumns
        } else {
            0
        }
        val cardHeightDp = computeIdentityCardHeightDp(maxHeight.value, pickerRows, fontScale)
        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = if (embedded) 16.dp else 20.dp)
                .padding(bottom = if (embedded) bottomBarClearance() else 24.dp),
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    if (pickerWidth < (226 * fontScale).dp) "取件平台" else "选择取件平台",
                    modifier = Modifier.weight(1f),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    fontSize = 13.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                TextButton(onClick = { showChoice = true }) { Text("显示平台", fontWeight = FontWeight.SemiBold) }
                if (onOpenAccounts != null) {
                    TextButton(onClick = { onOpenAccounts(state.selected) }) { Text("管理账号", fontWeight = FontWeight.SemiBold) }
                }
            }
            if (visibleEntries.size > 1) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (row in visibleEntries.chunked(pickerColumns)) {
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
                                            entry == IdentityEntry.CAINIAO && inlineOwner != null -> "网页出码"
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
                Spacer(Modifier.height(16.dp))
            } else {
                Spacer(Modifier.height(8.dp))
            }
            val code = state.code
            val loggedIn = state.loggedIn
            val station = if (inlineOwner != null && !showWeb) rememberInlineCainiaoCard(inlineOwner) else null
            val visibleStation = station.takeIf { showInlineCainiao }
            station?.Content(
                visible = showInlineCainiao,
                modifier = Modifier.fillMaxWidth().height(cardHeightDp.dp),
            )
            if (!showInlineCainiao && code == null) {
                Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(20.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Column(
                        Modifier.fillMaxWidth().heightIn(min = cardHeightDp.dp).padding(horizontal = 22.dp, vertical = 32.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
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
            } else if (code != null) {
                Card(
                    Modifier
                        .fillMaxWidth()
                        .height(cardHeightDp.dp)
                        .clickable(enabled = active) { fullscreen = true },
                    shape = RoundedCornerShape(20.dp),
                    colors = CardDefaults.cardColors(containerColor = if (dark) Color(0xFF272931) else Color.White),
                    elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
                ) {
                    Column(
                        Modifier
                            .fillMaxSize()
                            .padding(horizontal = 16.dp, vertical = 18.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Row(
                            Modifier.fillMaxWidth().heightIn(min = 26.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                state.entry.title,
                                modifier = Modifier.weight(1f),
                                fontWeight = FontWeight.SemiBold,
                                color = cardInk,
                                fontSize = 17.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            IdentityCountdownBadge(vm.state, dark)
                        }
                        Box(
                            Modifier
                                .fillMaxWidth()
                                .weight(1f)
                                .padding(vertical = 8.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            if (type == CodeType.BARCODE) {
                                BarcodeImage(
                                    content = code.content,
                                    type = CodeType.BARCODE,
                                    modifier = Modifier.fillMaxWidth().height(104.dp)
                                        .clip(RoundedCornerShape(12.dp)).background(Color.White)
                                        .padding(vertical = if (dark) 8.dp else 0.dp),
                                    contentDescription = "${state.entry.title}条形码",
                                    contentScale = ContentScale.FillBounds,
                                )
                            } else {
                                BarcodeImage(
                                    content = code.content,
                                    type = CodeType.QR,
                                    modifier = Modifier.fillMaxSize(),
                                    contentDescription = "${state.entry.title}二维码",
                                    contentScale = ContentScale.Fit,
                                )
                            }
                        }
                        Text(
                            code.content,
                            modifier = Modifier.fillMaxWidth(),
                            style = MaterialTheme.typography.titleMedium.copy(
                                fontFeatureSettings = "tnum",
                                lineBreak = androidx.compose.ui.text.style.LineBreak.Heading,
                            ),
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 17.sp,
                            lineHeight = 22.sp,
                            letterSpacing = 0.4.sp,
                            color = cardInk,
                            textAlign = TextAlign.Center,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Spacer(Modifier.height(6.dp))
                        Box(Modifier.fillMaxWidth().heightIn(min = 18.dp), contentAlignment = Alignment.Center) {
                            if (isDemo) {
                                DemoIdentityNotice()
                            } else {
                                Text(
                                    if (type == CodeType.BARCODE) "点按条码放大" else "点按二维码放大",
                                    fontSize = 12.sp,
                                    color = if (dark) Color(0xFFA6B0C2) else Color(0xFF646B78),
                                )
                            }
                        }
                    }
                }
            }
            // Keep the same buttons, layout and ripple state across the native and web cards.
            if (code != null || visibleStation != null) {
                var moreExpanded by remember(visibleStation) { mutableStateOf(false) }
                IdentityActions(
                    compact = pickerWidth < (317 * fontScale).dp,
                    secondaryLabel = when {
                        canToggleFormat -> if (type == CodeType.BARCODE) "显示二维码" else "显示条形码"
                        bright -> "恢复亮度"
                        else -> "调亮屏幕"
                    },
                    onSecondary = {
                        if (canToggleFormat) preferredBarcode = type != CodeType.BARCODE else bright = !bright
                    },
                    refreshLabel = if (state.entry == IdentityEntry.CAINIAO) "刷新出库码" else "刷新身份码",
                    refreshing = visibleStation?.refreshing ?: state.loading,
                    onRefresh = { if (visibleStation != null) visibleStation.refresh() else vm.refresh() },
                    enabled = active,
                ) {
                    Box {
                        TextButton(
                            onClick = { if (visibleStation != null) moreExpanded = true else fullscreen = true },
                            enabled = active,
                        ) { Text(if (visibleStation != null) "更多" else "放大") }
                        visibleStation?.Menu(
                            expanded = moreExpanded,
                            onDismiss = { moreExpanded = false },
                            onRefreshNative = vm::refresh,
                            onOpenFullWeb = { showWeb = true },
                            onUseNotification = onUseNotification,
                        )
                    }
                }
            } else if (!showInlineCainiao && loggedIn && !state.loading) {
                Spacer(Modifier.height(16.dp))
                Button(
                    onClick = vm::refresh, enabled = active,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 46.dp),
                    shape = RoundedCornerShape(14.dp),
                ) {
                    Icon(Icons.Filled.Refresh, null, Modifier.size(18.dp))
                    Spacer(Modifier.width(4.dp))
                    Text(if (state.needsActivation) "重新查询" else "重新获取")
                }
            }
            if (code != null || showInlineCainiao) {
                val refreshWarning = state.error?.takeUnless { state.needsActivation }
                if (!refreshWarning.isNullOrBlank()) {
                    Spacer(Modifier.height(10.dp))
                    Text(
                        refreshWarning,
                        modifier = Modifier.fillMaxWidth(),
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodySmall,
                        textAlign = TextAlign.Center,
                    )
                }
                Spacer(Modifier.height(14.dp))
                Row(Modifier.align(Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Outlined.VerifiedUser, null, Modifier.size(16.dp), MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.width(5.dp))
                    Text("仅供本人取件，请勿转发", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                }
                if (state.entry == IdentityEntry.CAINIAO && !showInlineCainiao) {
                    TextButton(onClick = { showWeb = true }, Modifier.align(Alignment.CenterHorizontally)) {
                        Text("在泥石内打开菜鸟网页")
                    }
                }
            }
        }
    }
    if (showChoice) {
        val identityChoice by vm.identityChoice.collectAsState()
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
    val fullscreenCode = state.code
    if (active && !showWeb && (bright || fullscreen) && (fullscreenCode != null || showInlineCainiao)) {
        val activity = LocalContext.current.findActivity()
        DisposableEffect(activity) {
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
    }
    if (active && fullscreen && fullscreenCode != null) {
        val shown = fullscreenCode
        Dialog(
            onDismissRequest = { fullscreen = false },
            properties = DialogProperties(
                usePlatformDefaultWidth = false,
                securePolicy = if (isDemo) SecureFlagPolicy.Inherit else SecureFlagPolicy.SecureOn,
            ),
        ) {
            val dialogWindow = (LocalView.current.parent as? DialogWindowProvider)?.window
            DisposableEffect(dialogWindow) {
                val previousDialog = dialogWindow?.attributes?.screenBrightness
                dialogWindow?.let { window ->
                    val attrs = window.attributes
                    attrs.screenBrightness = 1f
                    window.attributes = attrs
                }
                onDispose {
                    if (dialogWindow != null && previousDialog != null) {
                        val attrs = dialogWindow.attributes
                        attrs.screenBrightness = previousDialog
                        dialogWindow.attributes = attrs
                    }
                }
            }
            BoxWithConstraints(
                Modifier
                    .fillMaxSize()
                    .background(Color.White)
                    .clickable { fullscreen = false },
            ) {
                val fsLayout = computeFullscreenCodeLayout(
                    widthDp = maxWidth.value,
                    heightDp = maxHeight.value,
                    type = type,
                    demo = isDemo,
                )
                Column(
                    Modifier
                        .fillMaxSize()
                        .padding(start = 24.dp, end = 24.dp, top = 40.dp, bottom = 28.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text(
                        state.entry.title,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 18.sp,
                        color = Color.Black,
                    )
                    Box(
                        Modifier.fillMaxWidth().weight(1f),
                        contentAlignment = Alignment.Center,
                    ) {
                        Column(
                            modifier = Modifier
                                .then(
                                    if (fsLayout.rotationDegrees != 0f) {
                                        Modifier.layout { measurable, constraints ->
                                            val placeable = measurable.measure(
                                                Constraints(
                                                    minWidth = 0,
                                                    maxWidth = constraints.maxHeight,
                                                    minHeight = 0,
                                                    maxHeight = constraints.maxWidth,
                                                ),
                                            )
                                            layout(placeable.height, placeable.width) {
                                                placeable.placeWithLayer(
                                                    x = (placeable.height - placeable.width) / 2,
                                                    y = (placeable.width - placeable.height) / 2,
                                                ) {
                                                    rotationZ = fsLayout.rotationDegrees
                                                }
                                            }
                                        }
                                    } else {
                                        Modifier
                                    },
                                )
                                .then(
                                    if (type == CodeType.BARCODE) Modifier.width(fsLayout.barcodeLengthDp.dp)
                                    else Modifier.fillMaxWidth(),
                                ),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            if (type == CodeType.BARCODE) {
                                BarcodeImage(
                                    content = shown.content,
                                    type = CodeType.BARCODE,
                                    modifier = Modifier
                                        .width(fsLayout.barcodeLengthDp.dp)
                                        .height(fsLayout.barcodeHeightDp.dp),
                                    contentDescription = "全屏${state.entry.title}条形码",
                                    contentScale = ContentScale.FillBounds,
                                )
                            } else {
                                BarcodeImage(
                                    content = shown.content,
                                    type = CodeType.QR,
                                    modifier = Modifier.size(fsLayout.qrSizeDp.dp),
                                    contentDescription = "全屏${state.entry.title}二维码",
                                    contentScale = ContentScale.Fit,
                                )
                            }
                            Text(
                                shown.content,
                                modifier = Modifier.fillMaxWidth(),
                                style = MaterialTheme.typography.titleLarge.copy(fontFeatureSettings = "tnum"),
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 20.sp,
                                letterSpacing = if (type == CodeType.BARCODE) 1.25.sp else 0.4.sp,
                                color = Color(0xFF1A1B23),
                                textAlign = TextAlign.Center,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                    if (isDemo) {
                        DemoIdentityNotice()
                    }
                    Text("点按任意处退出", color = Color(0xFF646B78), fontSize = 13.sp)
                }
            }
        }
    }
}

/** Keep the refresh and trailing actions in the same place when switching platforms. */
@Composable
private fun IdentityActions(
    compact: Boolean,
    secondaryLabel: String,
    onSecondary: () -> Unit,
    refreshLabel: String,
    refreshing: Boolean,
    onRefresh: () -> Unit,
    enabled: Boolean = true,
    trailing: @Composable () -> Unit,
) {
    Spacer(Modifier.height(16.dp))
    val shape = RoundedCornerShape(14.dp)
    val padding = PaddingValues(horizontal = 4.dp, vertical = 6.dp)
    Row(
        Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        OutlinedButton(
            onClick = onSecondary,
            enabled = enabled,
            modifier = Modifier.weight(1f).heightIn(min = 46.dp),
            shape = shape,
            contentPadding = padding,
        ) {
            Text(secondaryLabel, textAlign = TextAlign.Center)
        }
        Button(
            onClick = onRefresh,
            enabled = enabled && !refreshing,
            modifier = Modifier.weight(1f).heightIn(min = 46.dp),
            shape = shape,
            contentPadding = padding,
        ) {
            if (refreshing) {
                CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            } else {
                Icon(Icons.Filled.Refresh, null, Modifier.size(18.dp))
            }
            Spacer(Modifier.width(4.dp))
            Text(if (compact) "刷新" else refreshLabel, maxLines = 1)
        }
        trailing()
    }
}

@Composable
private fun DemoIdentityNotice() {
    Text(
        "离线演示样例，不能用于取件。",
        fontSize = 12.sp,
        fontWeight = FontWeight.Medium,
        color = Color(0xFF914500),
        textAlign = TextAlign.Center,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = Modifier
            .background(Color(0xFFFFF1DC), RoundedCornerShape(6.dp))
            .padding(horizontal = 8.dp, vertical = 2.dp),
    )
}

@Composable
private fun IdentityCountdownBadge(
    stateFlow: kotlinx.coroutines.flow.StateFlow<IdCodeUiState>,
    dark: Boolean,
) {
    val countdown by remember(stateFlow) {
        kotlinx.coroutines.flow.flow {
            var prev: Long? = Long.MIN_VALUE
            stateFlow.collect { raw ->
                if (raw.seconds != prev) {
                    prev = raw.seconds
                    emit(raw.seconds)
                }
            }
        }
    }.collectAsState(initial = null)
    val countdownLabel = formatIdentityCountdown(countdown)
    if (countdownLabel.isNotEmpty()) {
        Spacer(Modifier.width(8.dp))
        Text(
            countdownLabel,
            style = MaterialTheme.typography.labelMedium.copy(fontFeatureSettings = "tnum"),
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold,
            color = if (dark) Color(0xFFB8D2FB) else Color(0xFF005FB8),
            modifier = Modifier
                .background(if (dark) Color(0xFF393F4D) else Color(0xFFEAF3FF), RoundedCornerShape(13.dp))
                .padding(horizontal = 10.dp, vertical = 4.dp),
        )
    }
}

internal fun android.content.Context.findActivity(): android.app.Activity? {
    var current = this
    while (current is android.content.ContextWrapper) {
        if (current is android.app.Activity) return current
        current = current.baseContext
    }
    return null
}
