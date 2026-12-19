package com.fengkao.timetable.ui.pickup

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.fengkao.timetable.ui.pickup.PickupBrand
import com.fengkao.timetable.ui.theme.bottomBarClearance
import com.fengkao.timetable.data.pickup.model.ExpressDetail
import com.fengkao.timetable.data.pickup.model.ExpressItem
import com.fengkao.timetable.data.pickup.sms.SmsCodeExtractor
import com.fengkao.timetable.data.pickup.model.ExpressStatus
import com.fengkao.timetable.data.pickup.model.TrackPoint
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * 快递页：顶部渐变头部 + 运单号查询卡 + 三分段列表（待取件/运输中/已签收）+ 详情弹窗。
 * v1.0.10：分段控件与身份码页同风格（浅灰轨道 + 选中白底浮起 + 数量角标）；
 * 待取件卡片带「已取出」按钮移入已签收；点卡片弹 ModalBottomSheet 懒加载物流详情。
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
fun ExpressScreen(
    viewModel: ExpressViewModel = viewModel(factory = PickupVmFactories.express()),
    embedded: Boolean = false,
    onOpenAccounts: (() -> Unit)? = null,
    pasteOnly: Boolean = false,
    onEndPaste: () -> Unit = {},
) {
    val ui by viewModel.ui.collectAsState()
    val compact = LocalConfiguration.current.screenWidthDp < 360 || LocalDensity.current.fontScale > 1.15f
    var waybillInput by remember(pasteOnly) { mutableStateOf("") }
    val pickupFocus = remember { FocusRequester() }
    androidx.compose.runtime.LaunchedEffect(viewModel, pasteOnly) {
        if (pasteOnly) viewModel.clearSearch()
    }
    val pastedPickup = remember(waybillInput) { SmsCodeExtractor.extract(waybillInput, System.currentTimeMillis()) }
    var confirmPickup by remember { mutableStateOf<SmsCodeExtractor.SmsPickup?>(null) }
    var suffixInput by remember(ui.needSuffixFor) { mutableStateOf("") }
    var deleteTargetItem by remember { mutableStateOf<ExpressItem?>(null) }
    var deleteTargetSms by remember { mutableStateOf<com.fengkao.timetable.data.pickup.sms.SmsCodeExtractor.SmsPickup?>(null) }
    val toast = rememberToast()
    val focusManager = androidx.compose.ui.platform.LocalFocusManager.current

    fun submitSearch() {
        val raw = waybillInput
        if (raw.isBlank() || ui.searching) return
        focusManager.clearFocus()
        if (pastedPickup != null) {
            confirmPickup = pastedPickup
            return
        }
        if (pasteOnly) {
            toast("未识别出完整取件码，请粘贴包含取件码的通知")
            return
        }
        val extracted = viewModel.extractTrackingNo(raw)
        if (extracted.isNotEmpty() && extracted != raw.trim().uppercase()) {
            waybillInput = extracted
        }
        viewModel.lookupByTrackingNo(raw) { cleanNo, found ->
            if (found) {
                waybillInput = ""
            } else if (cleanNo.isNotEmpty()) {
                waybillInput = cleanNo
            }
        }
    }

    // 只在可见时刷新。系统权限由「识别设置」中的明确操作触发。
    val ctx = androidx.compose.ui.platform.LocalContext.current
    var showOptions by remember { mutableStateOf(false) }
    val active = com.fengkao.timetable.ui.navigation.LocalPageActive.current
    var hasSmsPerm by remember {
        mutableStateOf(
            androidx.core.content.ContextCompat.checkSelfPermission(
                ctx, android.Manifest.permission.READ_SMS,
            ) == android.content.pm.PackageManager.PERMISSION_GRANTED,
        )
    }
    var hasNotifListener by remember {
        mutableStateOf(com.fengkao.timetable.data.pickup.sms.CainiaoNotificationListenerService.isEnabled(ctx))
    }
    val lifecycleOwner = androidx.lifecycle.compose.LocalLifecycleOwner.current
    androidx.compose.runtime.DisposableEffect(lifecycleOwner, active) {
        val observer = androidx.lifecycle.LifecycleEventObserver { _, event ->
            if (active && event == androidx.lifecycle.Lifecycle.Event.ON_RESUME) {
                hasSmsPerm = com.fengkao.timetable.data.pickup.sms.SmsCodeExtractor.hasReadSmsPermission(ctx)
                hasNotifListener = com.fengkao.timetable.data.pickup.sms.CainiaoNotificationListenerService.isEnabled(ctx)
                viewModel.loadSmsPickups()
                viewModel.refresh()
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }
    val permLauncher = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.RequestPermission(),
    ) { granted ->
        hasSmsPerm = granted
        if (granted) {
            viewModel.scanSms()
        }
    }
    confirmPickup?.let { pickup ->
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { confirmPickup = null },
            title = { Text("加入本机待取件？") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(pickup.code, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
                    val location = listOf(pickup.carrier, pickup.station).filter { it.isNotBlank() }.distinct()
                    if (location.isNotEmpty()) Text(location.joinToString(" · "))
                    pickup.trackingNo?.let { Text("运单号 $it") }
                    Text("仅在本机保留识别结果，最多 7 天。不会保存原文或联网查询。")
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    toast(viewModel.addLocalPickup(pickup))
                    onEndPaste()
                    waybillInput = ""
                    confirmPickup = null
                }) { Text("确认添加") }
            },
            dismissButton = { TextButton(onClick = { confirmPickup = null }) { Text("取消") } },
        )
    }
    if (showOptions) {
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { showOptions = false },
            title = { Text("取件码识别") },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("开启后，在本机提取近 3 天的短信取件码。识别结果最多保存 7 天，不保存短信原文。")
                    OutlinedButton(onClick = {
                        if (hasSmsPerm) {
                            viewModel.scanSms()
                            showOptions = false
                        } else {
                            permLauncher.launch(android.Manifest.permission.READ_SMS)
                        }
                    }) { Text(if (hasSmsPerm) "重新扫描短信" else "开启短信识别") }
                    Text("系统通知权限允许读取所有通知。泥石仅识别菜鸟、淘宝、拼多多和顺丰的快递通知。")
                    OutlinedButton(onClick = {
                        com.fengkao.timetable.data.pickup.sms.CainiaoNotificationListenerService.openSettings(ctx)
                    }) { Text(if (hasNotifListener) "管理通知读取权限" else "开启通知识别") }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("跨平台补查", Modifier.weight(1f), fontWeight = FontWeight.Bold)
                        androidx.compose.material3.Switch(checked = ui.crossLookup, onCheckedChange = viewModel::setCrossLookup)
                    }
                    Text("开启后，待取件包裹缺少取件码时，会将运单号发给其他已登录的快递平台查询。")
                }
            },
            confirmButton = { TextButton(onClick = { showOptions = false }) { Text("完成") } },
        )
    }

    Column(
        Modifier
            .fillMaxSize()
            .then(if (embedded) Modifier else Modifier.background(MaterialTheme.colorScheme.background)),
    ) {
        if (!embedded) {
            // ===== 简洁头部（独立展示时使用）=====
            Box(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface)) {
                Row(
                    Modifier.statusBarsPadding().padding(horizontal = 20.dp, vertical = 14.dp).fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            "快递",
                            color = MaterialTheme.colorScheme.onSurface,
                            fontSize = 22.sp,
                            fontWeight = FontWeight.Bold,
                        )
                        Spacer(Modifier.height(2.dp))
                        Text(
                            "包裹动态与取件码查询",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            fontSize = 13.sp,
                        )
                    }
                    TextButton(onClick = { showOptions = true }) { Text("识别设置") }
                    IconButton(onClick = { viewModel.refresh(force = true) }, enabled = !ui.loading) {
                        if (ui.loading) {
                            CircularProgressIndicator(
                                Modifier.size(20.dp),
                                color = MaterialTheme.colorScheme.primary,
                                strokeWidth = 2.dp,
                            )
                        } else {
                            Icon(
                                Icons.Filled.Refresh, "刷新",
                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
        }

        Column(
            Modifier
                .fillMaxSize()
                .padding(horizontal = if (embedded) 16.dp else 20.dp),
        ) {
            if (embedded) {
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        when {
                            ui.loggedInPlatforms.isEmpty() -> if (compact) "本机" else "本机取件码"
                            compact -> "已连 ${ui.loggedInPlatforms.size} 个"
                            else -> "已连接 ${ui.loggedInPlatforms.size} 个平台"
                        },
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        fontSize = 13.sp,
                    )
                    TextButton(onClick = { showOptions = true }) { Text("识别设置") }
                    if (onOpenAccounts != null) {
                        TextButton(
                            onClick = onOpenAccounts,
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                        ) {
                            Text("账号", fontWeight = FontWeight.SemiBold)
                        }
                    }
                    IconButton(
                        onClick = { viewModel.refresh(force = true) },
                        enabled = !ui.loading,
                    ) {
                        if (ui.loading) {
                            CircularProgressIndicator(
                                Modifier.size(18.dp),
                                strokeWidth = 2.dp,
                            )
                        } else {
                            Icon(
                                Icons.Filled.Refresh,
                                "刷新快递",
                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            } else {
                Spacer(Modifier.height(16.dp))
            }

            val localItems = when (ui.tab) {
                ExpressTab.WAIT -> ui.smsPickups.filterNot { it.id in ui.smsPickedIds }
                ExpressTab.PICKED -> ui.smsPickups.filter { it.id in ui.smsPickedIds }
                ExpressTab.TRANSIT -> emptyList()
            }
            val groups = when (ui.tab) {
                ExpressTab.WAIT -> ui.stations
                ExpressTab.TRANSIT -> ui.inTransit
                ExpressTab.PICKED -> ui.picked
            }
            LazyColumn(
                modifier = Modifier.weight(1f),
                contentPadding = PaddingValues(bottom = if (embedded) bottomBarClearance() else 24.dp),
            ) {
                item(key = "controls") {
                    Column {
                        // ============ 运单号查询卡 ============
                        Card(
                            Modifier.fillMaxWidth(),
                            shape = MaterialTheme.shapes.medium,
                            elevation = CardDefaults.cardElevation(defaultElevation = 3.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                        ) {
                            Column(Modifier.padding(14.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    OutlinedTextField(
                                        value = waybillInput,
                                        onValueChange = { waybillInput = it },
                                        modifier = Modifier.weight(1f).focusRequester(pickupFocus),
                                        label = { Text(if (pasteOnly) "取件通知" else if (compact) "单号或短信" else "运单号或取件短信", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                                        singleLine = true,
                                        shape = RoundedCornerShape(12.dp),
                                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                                        keyboardActions = KeyboardActions(onSearch = { submitSearch() }),
                                        trailingIcon = if (waybillInput.isNotEmpty()) {
                                            {
                                                IconButton(onClick = { waybillInput = "" }) {
                                                    Icon(Icons.Filled.Close, "清空", Modifier.size(18.dp))
                                                }
                                            }
                                        } else null,
                                    )
                                    Spacer(Modifier.width(10.dp))
                                    Button(
                                        onClick = { submitSearch() },
                                        enabled = waybillInput.isNotBlank() && !ui.searching,
                                        shape = RoundedCornerShape(12.dp),
                                        contentPadding = PaddingValues(horizontal = if (compact) 12.dp else 18.dp, vertical = 10.dp),
                                    ) {
                                        if (ui.searching) {
                                            CircularProgressIndicator(
                                                Modifier.size(18.dp),
                                                color = Color.White,
                                                strokeWidth = 2.dp,
                                            )
                                        } else {
                                            if (pastedPickup == null && !pasteOnly) Icon(Icons.Filled.Search, null, Modifier.size(18.dp))
                                        }
                                        Spacer(Modifier.width(4.dp))
                                        Text(if (pastedPickup != null || pasteOnly) "添加" else "查询")
                                    }
                                }

                                androidx.compose.runtime.LaunchedEffect(pasteOnly) {
                                    if (pasteOnly) pickupFocus.requestFocus()
                                }
                                Text(
                                    if (pastedPickup != null) "已识别取件码，确认后仅保存在本机"
                                    else if (pasteOnly) "长按粘贴含取件码的通知。仅在本机识别，无需短信权限。"
                                    else "粘贴短信可在本机识别取件码。查件仅发送运单号给已登录的平台。",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.padding(top = 8.dp),
                                )
                                if (pasteOnly) TextButton(onClick = onEndPaste) { Text("返回单号查询") }
                                val hasSearchFeedback = !pasteOnly && (ui.searchResult != null || ui.searchNotice != null)
                                if (hasSearchFeedback) {
                                    Spacer(Modifier.height(10.dp))
                                    Row(
                                        Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                    ) {
                                        Text(
                                            "查询结果",
                                            style = MaterialTheme.typography.labelMedium,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                        IconButton(
                                            onClick = { viewModel.clearSearch() },
                                            modifier = Modifier.size(28.dp),
                                        ) {
                                            Icon(
                                                Icons.Filled.Close,
                                                "关闭查询结果",
                                                Modifier.size(16.dp),
                                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                        }
                                    }
                                }

                                ui.searchResult?.let { code ->
                                    val copy = rememberCopy()
                                    Spacer(Modifier.height(6.dp))
                                    Box(
                                        Modifier
                                            .fillMaxWidth()
                                            .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f), RoundedCornerShape(12.dp))
                                            .clickable { copy(code.code) }
                                            .padding(12.dp),
                                    ) {
                                        Column {
                                            Text(
                                                "取件码（${code.expressId}）· 点击复制",
                                                style = MaterialTheme.typography.labelMedium,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                            Text(
                                                code.code,
                                                fontSize = 30.sp,
                                                fontWeight = FontWeight.Bold,
                                                fontFamily = FontFamily.Monospace,
                                                color = PickupBrand.Indigo,
                                            )
                                        }
                                    }
                                }
                                ui.searchNotice?.let { notice ->
                                    Spacer(Modifier.height(8.dp))
                                    Text(
                                        notice,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                if (ui.searchResult == null && !ui.lastSearchedNo.isNullOrBlank()) {
                                    val copy = rememberCopy()
                                    val searchNo = ui.lastSearchedNo!!
                                    Spacer(Modifier.height(6.dp))
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                        OutlinedButton(
                                            onClick = {
                                                copy(searchNo)
                                                if (!ctx.openPickupApp(StationPage.CAINIAO.appPackage)) {
                                                    toast("已复制单号，未能打开菜鸟 App")
                                                }
                                            },
                                            shape = RoundedCornerShape(10.dp),
                                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
                                        ) {
                                            Text("复制单号并打开菜鸟查件", fontSize = 12.sp)
                                        }
                                        if (ui.searchSuggestLogin && onOpenAccounts != null) {
                                            TextButton(
                                                onClick = onOpenAccounts,
                                                contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp),
                                            ) {
                                                Text("登录更多平台", fontSize = 12.sp)
                                            }
                                        }
                                    }
                                } else if (ui.searchSuggestLogin && onOpenAccounts != null) {
                                    Spacer(Modifier.height(4.dp))
                                    TextButton(
                                        onClick = onOpenAccounts,
                                        contentPadding = PaddingValues(horizontal = 4.dp, vertical = 0.dp),
                                    ) {
                                        Text("登录更多平台")
                                    }
                                }
                            }
                        }

                        // 手机后 4 位验证（顺丰不在列表时弹出）
                        ui.needSuffixFor?.let { no ->
                            val platLabel = "顺丰"
                            Spacer(Modifier.height(10.dp))
                            Card(
                                Modifier.fillMaxWidth(),
                                shape = MaterialTheme.shapes.medium,
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.tertiaryContainer),
                            ) {
                                Column(Modifier.padding(start = 14.dp, top = 4.dp, end = 4.dp, bottom = 14.dp)) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(
                                            "验证${platLabel}收件手机后 4 位查询 $no",
                                            style = MaterialTheme.typography.bodyMedium,
                                            color = MaterialTheme.colorScheme.onTertiaryContainer,
                                            modifier = Modifier.weight(1f),
                                        )
                                        IconButton(onClick = viewModel::dismissSuffix) {
                                            Icon(Icons.Filled.Close, "收回", Modifier.size(18.dp))
                                        }
                                    }
                                    Spacer(Modifier.height(8.dp))
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        OutlinedTextField(
                                            value = suffixInput,
                                            onValueChange = { if (it.length <= 4 && it.all { c -> c.isDigit() }) suffixInput = it },
                                            modifier = Modifier.weight(1f),
                                            label = { Text("手机后4位") },
                                            singleLine = true,
                                            shape = RoundedCornerShape(12.dp),
                                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                                            keyboardActions = KeyboardActions(
                                                onSearch = {
                                                    if (suffixInput.length == 4 && !ui.searching) {
                                                        focusManager.clearFocus()
                                                        viewModel.lookupWithSuffix(suffixInput)
                                                    }
                                                },
                                            ),
                                        )
                                        Spacer(Modifier.width(10.dp))
                                        Button(
                                            onClick = {
                                                focusManager.clearFocus()
                                                viewModel.lookupWithSuffix(suffixInput)
                                            },
                                            enabled = suffixInput.length == 4 && !ui.searching,
                                            shape = RoundedCornerShape(12.dp),
                                        ) { Text("验证查询") }
                                    }
                                }
                            }
                        }

                        if (!ui.partialError.isNullOrBlank()) {
                            Spacer(Modifier.height(8.dp))
                            Row(
                                Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(MaterialTheme.colorScheme.errorContainer.copy(alpha = 0.7f))
                                    .padding(horizontal = 12.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    ui.partialError.orEmpty(),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onErrorContainer,
                                    modifier = Modifier.weight(1f),
                                )
                                if (onOpenAccounts != null && ui.partialError.orEmpty().contains("重新登录")) {
                                    TextButton(
                                        onClick = onOpenAccounts,
                                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                                    ) {
                                        Text("去登录", fontWeight = FontWeight.Medium)
                                    }
                                }
                            }
                        }

                        Spacer(Modifier.height(10.dp))

                        // ============ 三分段控件（与身份码页同风格：浅灰轨道 + 选中白底浮起 + 数量角标）============
                        SegmentTabs(
                            current = ui.tab,
                            counts = mapOf(
                                ExpressTab.WAIT to ui.stations.sumOf { it.items.size } + ui.smsPickups.count { it.id !in ui.smsPickedIds },
                                ExpressTab.TRANSIT to ui.inTransit.sumOf { it.items.size },
                                ExpressTab.PICKED to ui.picked.sumOf { it.items.size } + ui.smsPickups.count { it.id in ui.smsPickedIds },
                            ),
                            onSelect = viewModel::setTab,
                        )

                        Spacer(Modifier.height(4.dp))
                    }
                }
                item(key = "status") {
                    when {
                        ui.loading && groups.isEmpty() && localItems.isEmpty() -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(color = PickupBrand.Indigo)
                        }

                        ui.error != null && groups.isEmpty() && localItems.isEmpty() -> Column(
                            Modifier.fillMaxWidth().padding(top = 32.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            Text(ui.error ?: "未知错误", color = MaterialTheme.colorScheme.error)
                            Spacer(Modifier.height(8.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (onOpenAccounts != null) {
                                    Button(onClick = onOpenAccounts, shape = RoundedCornerShape(12.dp)) { Text("登录快递账号") }
                                }
                                OutlinedButton(onClick = { viewModel.refresh(force = true) }, shape = RoundedCornerShape(12.dp)) { Text("重试") }
                            }
                        }

                        groups.isEmpty() && localItems.isEmpty() -> Column(
                            Modifier.fillMaxWidth().padding(top = 36.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            Icon(Icons.Outlined.Inventory2, null, Modifier.size(44.dp), MaterialTheme.colorScheme.primary)
                            Spacer(Modifier.height(14.dp))
                            Text(
                                when (ui.tab) {
                                    ExpressTab.WAIT -> "暂无待取件包裹"
                                    ExpressTab.TRANSIT -> "暂无运输中包裹"
                                    ExpressTab.PICKED -> "暂无已签收包裹"
                                },
                                style = MaterialTheme.typography.titleMedium,
                                color = MaterialTheme.colorScheme.onSurface,
                            )
                            if (ui.loggedInPlatforms.isEmpty() && onOpenAccounts != null) {
                                Spacer(Modifier.height(6.dp))
                                Text(
                                    if (ui.tab == ExpressTab.WAIT) "登录快递账号同步包裹，或粘贴取件短信直接添加。"
                                    else "登录快递账号后可查看包裹进度。",
                                    textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                Spacer(Modifier.height(16.dp))
                                Button(onClick = onOpenAccounts, shape = RoundedCornerShape(14.dp)) { Text("登录快递账号") }
                            }
                        }
                        else -> Unit
                    }
                }
                if (localItems.isNotEmpty()) {
                    item(key = "local_${ui.tab.name}_sms") {
                        Row(
                            Modifier.padding(top = 16.dp, bottom = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(
                                Icons.Filled.LocationOn, null, Modifier.size(18.dp), tint = PickupBrand.Indigo,
                            )
                            Spacer(Modifier.width(4.dp))
                            Text(
                                "本机取件码",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.onBackground,
                            )
                            Spacer(Modifier.width(6.dp))
                            Text(
                                "最多保留 7 天",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                    items(localItems, key = { "sms_${it.id}" }) { p ->
                        SmsPickupRow(
                            p = p,
                            picked = ui.tab == ExpressTab.PICKED,
                            onPicked = {
                                viewModel.markSmsPicked(p.id)
                                toast("已标记已取")
                            },
                            onDelete = {
                                deleteTargetSms = p
                            },
                        )
                    }
                }
                groups.forEach { group ->
                    item(key = "header_${ui.tab.name}_${group.stationName}") {
                        Row(
                            Modifier.padding(top = 16.dp, bottom = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(
                                Icons.Filled.LocationOn,
                                null,
                                Modifier.size(18.dp),
                                tint = PickupBrand.Indigo,
                            )
                            Spacer(Modifier.width(4.dp))
                            Text(
                                group.stationName,
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.onBackground,
                            )
                        }
                    }
                    items(group.items, key = { "pkg_${ui.tab.name}_${it.platform}_${it.trackingNo ?: it.id}" }) { item ->
                        ExpressItemRow(
                            item = item,
                            showPickedAction = ui.tab != ExpressTab.PICKED, // 待取件/运输中均可手动标记已取出
                            onPicked = {
                                viewModel.markPicked(item)
                                toast("已移入已签收")
                            },
                            onClick = { viewModel.loadDetail(item) },
                            onLongClick = { deleteTargetItem = item },
                        )
                    }
                }
                item { Spacer(Modifier.height(24.dp)) }
            }
        }
    }

    // ============ 长按卡片删除确认弹窗 ============
    deleteTargetItem?.let { target ->
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { deleteTargetItem = null },
            title = { Text("删除包裹") },
            text = {
                val no = target.trackingNo
                Text(if (no.isNullOrBlank()) "确认从列表中删除此包裹？" else "确认删除运单 $no？重新查询该单号可恢复。")
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        viewModel.deleteExpressItem(target)
                        deleteTargetItem = null
                        toast("已删除")
                    },
                ) { Text("删除", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = {
                TextButton(onClick = { deleteTargetItem = null }) { Text("取消") }
            },
        )
    }
    deleteTargetSms?.let { target ->
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { deleteTargetSms = null },
            title = { Text("删除本机取件码") },
            text = { Text("确认删除取件码 ${target.code}？") },
            confirmButton = {
                TextButton(
                    onClick = {
                        viewModel.deleteSmsPickup(target.id)
                        deleteTargetSms = null
                        toast("已删除")
                    },
                ) { Text("删除", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = {
                TextButton(onClick = { deleteTargetSms = null }) { Text("取消") }
            },
        )
    }

    // ============ 详情弹窗（点击卡片懒加载） ============
    val detailItem = ui.detailFor
    if (detailItem != null) {
        ModalBottomSheet(onDismissRequest = viewModel::dismissDetail) {
            ExpressDetailSheet(
                item = detailItem,
                detail = ui.detail,
                loading = ui.detailLoading,
                error = ui.detailError,
                onRetry = { viewModel.loadDetail(detailItem) },
                toast = toast,
            )
        }
    }
}

/** 分段控件（待取件/运输中/已签收）：与身份码页平台切换同风格，右侧带数量角标 */
@Composable
private fun SegmentTabs(current: ExpressTab, counts: Map<ExpressTab, Int>, onSelect: (ExpressTab) -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f))
            .padding(3.dp),
        horizontalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        for (tab in ExpressTab.entries) {
            val selected = tab == current
            val count = counts[tab] ?: 0
            Row(
                Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(9.dp))
                    .background(if (selected) MaterialTheme.colorScheme.surface else Color.Transparent)
                    .clickable { onSelect(tab) }
                    .padding(vertical = 8.dp),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    tab.label,
                    fontSize = 13.sp,
                    maxLines = 1,
                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal,
                    color = if (selected) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (count > 0) {
                    Spacer(Modifier.width(4.dp))
                    Text(
                        "$count",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (selected) PickupBrand.Indigo else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

/** 复制文本到剪贴板并 Toast 提示 */
@Composable
private fun rememberCopy(): (String) -> Unit {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    return { text ->
        val cm = ctx.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
        val clip = android.content.ClipData.newPlainText("取件信息", text)
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            clip.description.extras = android.os.PersistableBundle().apply {
                putBoolean(android.content.ClipDescription.EXTRA_IS_SENSITIVE, true)
            }
        }
        cm.setPrimaryClip(clip)
        if (android.os.Build.VERSION.SDK_INT < 33) {
            android.widget.Toast.makeText(ctx, "已复制", android.widget.Toast.LENGTH_SHORT).show()
        }
    }
}

/** 短信识别取件码卡片（样式对齐 ExpressItemRow）：快递首字图标 + 取件码大字 + 快递公司/站点/时间/运单号 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun SmsPickupRow(
    p: com.fengkao.timetable.data.pickup.sms.SmsCodeExtractor.SmsPickup,
    picked: Boolean,
    onPicked: () -> Unit,
    onDelete: () -> Unit,
) {
    val copy = rememberCopy()
    Card(
        Modifier
            .fillMaxWidth()
            .padding(vertical = 5.dp)
            .combinedClickable(
                onClick = { if (!picked) copy(p.code) },
                onLongClick = onDelete,
            ),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
    ) {
        Column(Modifier.padding(14.dp)) {
            // ===== 头部行：快递公司首字图标 + 状态标签 =====
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier
                        .size(48.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(PickupBrand.Indigo.copy(alpha = 0.12f)),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        (p.carrier.ifBlank { "短信" }).first().toString(),
                        fontSize = 20.sp,
                        fontWeight = FontWeight.Bold,
                        color = PickupBrand.Indigo,
                    )
                }
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            p.carrier.ifBlank { "未知快递" },
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.onSurface,
                            modifier = Modifier.weight(1f, fill = false),
                        )
                        Spacer(Modifier.width(6.dp))
                        Box(
                            Modifier
                                .background(PickupBrand.Indigo.copy(alpha = 0.12f), RoundedCornerShape(50))
                                .padding(horizontal = 10.dp, vertical = 3.dp),
                        ) {
                            Text(if (picked) "已取出" else "待取件", style = MaterialTheme.typography.labelSmall, color = PickupBrand.Indigo)
                        }
                    }
                    p.station.takeIf { it.isNotBlank() }?.let {
                        Spacer(Modifier.height(3.dp))
                        Text(
                            it,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
            Spacer(Modifier.height(6.dp))
            p.trackingNo?.let { no ->
                Text("运单号 $no", style = MaterialTheme.typography.bodySmall, modifier = Modifier.clickable { copy(no) })
                Spacer(Modifier.height(6.dp))
            }
            PickupFooter(
                code = p.code.takeUnless { picked },
                info = fmtTime(p.receivedAt),
                onPicked = onPicked.takeUnless { picked },
                onDelete = onDelete,
            )
        }
    }
}

/** 长码、窄屏和大字号下将码值与操作分行，给每个按钮保留完整触控区域。 */
@Composable
private fun PickupFooter(
    code: String?,
    info: String?,
    onPicked: (() -> Unit)?,
    onDelete: (() -> Unit)? = null,
) {
    if (code == null && info.isNullOrBlank() && onPicked == null && onDelete == null) return
    val copy = rememberCopy()
    val scale = LocalDensity.current.fontScale
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val stacked = code != null && (maxWidth < 305.dp || scale > 1.15f || code.length > 11)
        Column {
            if (stacked) {
                Text(
                    code, modifier = Modifier.fillMaxWidth().clickable { copy(code) }.padding(vertical = 4.dp),
                    color = PickupBrand.Indigo, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace,
                    fontSize = 23.sp, lineHeight = 30.sp,
                )
            }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    if (!stacked && code != null) Text(
                        code, modifier = Modifier.clickable { copy(code) }.padding(vertical = 3.dp),
                        fontSize = 23.sp, lineHeight = 29.sp, fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace, color = PickupBrand.Indigo,
                    )
                    if (!info.isNullOrBlank()) Text(
                        info, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (onPicked != null) TextButton(
                    onClick = onPicked,
                    colors = ButtonDefaults.textButtonColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
                    shape = RoundedCornerShape(12.dp),
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                ) {
                    Icon(Icons.Outlined.CheckCircle, null, Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("已取出", style = MaterialTheme.typography.labelMedium)
                }
                if (onDelete != null) IconButton(onClick = onDelete) {
                    Icon(Icons.Filled.Close, "删除", Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

/** Toast 提示 */
@Composable
private fun rememberToast(): (String) -> Unit {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    return { msg -> android.widget.Toast.makeText(ctx, msg, android.widget.Toast.LENGTH_SHORT).show() }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun ExpressItemRow(
    item: ExpressItem,
    showPickedAction: Boolean,
    onPicked: () -> Unit,
    onClick: () -> Unit,
    onLongClick: () -> Unit,
) {
    Card(
        Modifier
            .fillMaxWidth()
            .padding(vertical = 5.dp)
            .combinedClickable(
                onClick = onClick,
                onLongClick = onLongClick,
            ),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
    ) {
        Column(Modifier.padding(14.dp)) {
            // ===== 头部行：商品图（无则平台色首字降级）+ 单号/状态 + 商品名 =====
            Row(verticalAlignment = Alignment.CenterVertically) {
                val accent = PickupBrand.PlatformColor[item.platform] ?: PickupBrand.Indigo
                val img = item.imageUrl
                if (img != null) {
                    AsyncImage(
                        model = img,
                        contentDescription = null,
                        modifier = Modifier.size(48.dp).clip(RoundedCornerShape(10.dp)),
                        contentScale = ContentScale.Crop,
                    )
                } else {
                    Box(
                        Modifier
                            .size(48.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(accent.copy(alpha = 0.12f)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            item.platform.label.first().toString(),
                            fontSize = 20.sp,
                            fontWeight = FontWeight.Bold,
                            color = accent,
                        )
                    }
                }
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(
                            item.trackingNo?.takeIf(String::isNotBlank) ?: "${item.platform.label}包裹",
                            fontFamily = FontFamily.Monospace,
                            fontSize = 14.sp,
                            color = MaterialTheme.colorScheme.onSurface,
                            // 复制运单号仅在详情弹窗内可点，列表卡片纯展示
                            modifier = Modifier.weight(1f, fill = false),
                        )
                        Spacer(Modifier.width(6.dp))
                        val picked = item.status == ExpressStatus.WAIT_PICKUP
                        val transit = item.status == ExpressStatus.IN_TRANSIT
                        Box(
                            Modifier
                                .background(
                                    when {
                                        picked -> PickupBrand.Indigo.copy(alpha = 0.12f)
                                        transit -> PickupBrand.Blue.copy(alpha = 0.12f)
                                        else -> MaterialTheme.colorScheme.surfaceVariant
                                    },
                                    RoundedCornerShape(50),
                                )
                                .padding(horizontal = 10.dp, vertical = 3.dp),
                        ) {
                            Text(
                                when (item.status) {
                                    ExpressStatus.WAIT_PICKUP -> "待取件"
                                    ExpressStatus.IN_TRANSIT -> "运输中"
                                    ExpressStatus.PICKED -> "已取出"
                                    ExpressStatus.TIMEOUT -> "超时"
                                    ExpressStatus.UNKNOWN -> "未知"
                                },
                                style = MaterialTheme.typography.labelSmall,
                                color = when {
                                    picked -> PickupBrand.Indigo
                                    transit -> PickupBrand.Blue
                                    else -> MaterialTheme.colorScheme.onSurfaceVariant
                                },
                            )
                        }
                    }
                    // 商品名单行小字
                    item.summary?.takeIf { it.isNotBlank() }?.let {
                        Spacer(Modifier.height(3.dp))
                        Text(
                            it,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
            Spacer(Modifier.height(6.dp))
            val info = listOfNotNull(
                item.arrivedAt?.let { "入仓 " + fmtTime(it) },
                item.pickupCodeSource?.let { "来自${it.label}" },
            ).joinToString(" · ")
            PickupFooter(
                code = item.pickupCode?.takeIf { item.status == ExpressStatus.WAIT_PICKUP },
                info = info,
                onPicked = onPicked.takeIf { showPickedAction },
            )
        }
    }
}

private val timeFmt = SimpleDateFormat("MM-dd HH:mm", Locale.CHINA)
private fun fmtTime(ms: Long): String = timeFmt.format(Date(ms))
/**
 * 详情弹窗内容：商品图/平台色图标 + 商品名 + 单号（点击复制）+ 状态 +
 * 收寄信息 + 轨迹时间线；加载中骨架屏，结果 120ms 淡入。
 */
@Composable
private fun ExpressDetailSheet(
    item: ExpressItem,
    detail: ExpressDetail?,
    loading: Boolean,
    error: String?,
    onRetry: () -> Unit,
    toast: (String) -> Unit,
) {
    val copy = rememberCopy()
    val accent = PickupBrand.PlatformColor[item.platform] ?: PickupBrand.Indigo
    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 20.dp)
            .padding(bottom = 28.dp),
    ) {
        // ===== 头部：商品图（无则平台色图标降级）+ 商品名 + 单号 + 状态 =====
        Row(verticalAlignment = Alignment.CenterVertically) {
            val img = detail?.goodsImage
            if (img != null) {
                AsyncImage(
                    model = img,
                    contentDescription = null,
                    modifier = Modifier.size(48.dp).clip(RoundedCornerShape(10.dp)),
                    contentScale = ContentScale.Crop,
                )
            } else {
                Box(
                    Modifier
                        .size(48.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(accent.copy(alpha = 0.12f)),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        item.platform.label.first().toString(),
                        fontSize = 20.sp,
                        fontWeight = FontWeight.Bold,
                        color = accent,
                    )
                }
            }
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    detail?.goodsName ?: item.summary ?: item.station,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                item.trackingNo?.takeIf { it.isNotBlank() }?.let {
                    Text(
                        it,
                        fontFamily = FontFamily.Monospace,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.clickable { copy(it) },
                    )
                }
            }
            detail?.statusDesc?.takeIf { it.isNotBlank() }?.let {
                Box(
                    Modifier
                        .background(accent.copy(alpha = 0.12f), RoundedCornerShape(50))
                        .padding(horizontal = 10.dp, vertical = 3.dp),
                ) {
                    Text(it, style = MaterialTheme.typography.labelSmall, color = accent)
                }
            }
        }
        // ===== 收寄信息行（含快递公司） =====
        val extra = listOfNotNull(
            detail?.courier?.takeIf { it.isNotBlank() }?.let { "快递 $it" },
            detail?.fromTo,
            detail?.sender?.let { "寄 $it" },
            detail?.receiver?.let { "收 $it" },
        ).joinToString("  ·  ")
        if (extra.isNotBlank()) {
            Spacer(Modifier.height(6.dp))
            Text(
                extra,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Spacer(Modifier.height(12.dp))
        HorizontalDivider()
        Spacer(Modifier.height(12.dp))
        when {
            loading -> DetailSkeleton()
            detail != null -> {
                // 结果 120ms 淡入（弹窗内轻动效，不引入重组风暴）
                val alpha = remember(detail) { Animatable(0f) }
                LaunchedEffect(detail) { alpha.animateTo(1f, tween(120)) }
                Column(Modifier.graphicsLayer { this.alpha = alpha.value }) {
                    TrackTimeline(detail.tracks)
                }
            }
            else -> Column(
                Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    error ?: "暂无物流详情",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(8.dp))
                OutlinedButton(onClick = onRetry, shape = RoundedCornerShape(12.dp)) { Text("重试") }
            }
        }
    }
}

/** 加载中骨架屏（轨迹区占位） */
@Composable
private fun DetailSkeleton() {
    Column {
        repeat(4) {
            Box(
                Modifier
                    .fillMaxWidth()
                    .height(16.dp)
                    .clip(RoundedCornerShape(4.dp))
                    .background(MaterialTheme.colorScheme.surfaceVariant),
            )
            Spacer(Modifier.height(14.dp))
        }
    }
}

/** 物流轨迹时间线：首节点高亮，圆点 + 竖线连接，右侧节点名 + 时间 + 描述 */
@Composable
private fun TrackTimeline(tracks: List<TrackPoint>) {
    if (tracks.isEmpty()) {
        Text(
            "暂无物流轨迹",
            Modifier.fillMaxWidth().padding(vertical = 12.dp),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        return
    }
    Column {
        tracks.forEachIndexed { index, t ->
            Row(Modifier.height(IntrinsicSize.Min)) {
                Column(Modifier.fillMaxHeight(), horizontalAlignment = Alignment.CenterHorizontally) {
                    Box(
                        Modifier
                            .size(9.dp)
                            .clip(CircleShape)
                            .background(if (index == 0) PickupBrand.Indigo else MaterialTheme.colorScheme.surfaceVariant),
                    )
                    if (index != tracks.lastIndex) {
                        Box(
                            Modifier
                                .width(2.dp)
                                .fillMaxHeight()
                                .background(MaterialTheme.colorScheme.surfaceVariant),
                        )
                    }
                }
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f).padding(bottom = if (index == tracks.lastIndex) 0.dp else 12.dp)) {
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            t.opName?.takeIf { it.isNotBlank() } ?: "物流更新",
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = if (index == 0) FontWeight.Bold else FontWeight.Normal,
                            color = if (index == 0) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false),
                        )
                        t.opTime?.takeIf { it.isNotBlank() }?.let {
                            Spacer(Modifier.width(8.dp))
                            Text(
                                it,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                    t.description?.takeIf { it.isNotBlank() }?.let {
                        Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }
}
