package com.fengkao.timetable.ui.wash

import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.outlined.ListAlt
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.fengkao.timetable.data.wash.WashDevice
import com.fengkao.timetable.data.wash.WashOrderItem
import com.fengkao.timetable.data.wash.WashSku
import com.fengkao.timetable.data.wash.enabledWashTier
import com.fengkao.timetable.data.wash.washCategoryKind
import com.fengkao.timetable.data.wash.washDeviceIsTimed
import com.fengkao.timetable.data.wash.washMoney
import com.fengkao.timetable.data.wash.washPortSummary
import com.fengkao.timetable.data.wash.supportsWashAddons
import com.fengkao.timetable.ui.navigation.LocalPageActive
import com.fengkao.timetable.ui.service.rememberDeviceQrScanner
import com.fengkao.timetable.ui.theme.*
import com.fengkao.timetable.ui.water.*
import kotlinx.coroutines.delay

@Composable
fun WashScreen(model: WashViewModel, embedded: Boolean = false) {
    val state by model.state.collectAsStateWithLifecycle()
    val active = LocalPageActive.current
    LifecycleResumeEffect(active) {
        if (active) model.enter()
        onPauseOrDispose { }
    }
    LifeTheme(ServiceKind.Laundry) {
        if (state.detailLoading || state.detail != null) {
            WashDetailPage(model, state, embedded)
        } else {
            WashMainPage(model, state, embedded)
        }
    }
}

@Composable
private fun WashMainPage(model: WashViewModel, state: WashUiState, embedded: Boolean) {
    LifePage(embedded = embedded) {
        if (!embedded) LifeHeader("洗衣", "扫码使用校园自助洗衣机", Icons.Outlined.LocalLaundryService, ServiceKind.Laundry)
        if (!state.loggedIn) {
            WashLogin(state, model, showHeading = true)
        } else {
            WashServiceSwitch(state, model)
            if (state.paymentBlocked) PendingOrderCard(state, model)
            if (!state.showOrders) WashHome(state, model)
        }
        ServiceMessage(
            message = state.message,
            error = state.error,
            retry = state.loggedIn && !state.showOrders && state.error,
            busy = state.busy,
            onRetry = { model.refreshDevices() },
        )
        if (state.loggedIn && state.showOrders) WashOrders(state, model)
    }
}

@Composable
private fun PendingOrderCard(state: WashUiState, model: WashViewModel) {
    var confirm by remember { mutableStateOf(false) }
    val canConfirmJournal = state.journalUnavailable && state.orders.all { it.orderStatus in 1..4 }
    LifeCard {
        Text(state.pendingOrder ?: "暂时无法核对订单", color = InkDark, fontWeight = FontWeight.Bold)
        Text("下单已暂停。请先刷新历史订单，核对支付记录，避免重复付款。", color = InkMid)
        if ((state.allowOrderConfirmation || canConfirmJournal) && !state.ordersLoading && !state.ordersOutdated) {
            TextButton(onClick = { confirm = true }) {
                Text(
                    when {
                        state.journalUnavailable -> "读取记录异常，已在官方渠道核对"
                        state.pendingHasReference -> "已在官方渠道核对"
                        else -> "未返回编号，已在官方渠道核对"
                    }
                )
            }
        }
    }
    if (confirm) AlertDialog(
        onDismissRequest = { confirm = false },
        title = { Text("确认原订单未创建或已结束？") },
        text = { Text("请核对官方洗衣订单与支付记录。解除提醒不会撤销订单或退款。") },
        confirmButton = { TextButton(onClick = { confirm = false; model.confirmNoOrder() }) { Text("已核对，解除提醒") } },
        dismissButton = { TextButton(onClick = { confirm = false }) { Text("继续核对") } },
    )
}

@Composable
private fun WashServiceSwitch(state: WashUiState, model: WashViewModel) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(CardWhite)
            .padding(4.dp),
    ) {
        listOf(false to "附近设备", true to "历史订单").forEach { (orders, label) ->
            val selected = state.showOrders == orders
            Row(
                Modifier
                    .weight(1f)
                    .height(44.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(if (selected) ServiceKind.Laundry.soft else Color.Transparent)
                    .clickable { model.selectService(orders) },
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    if (orders) Icons.AutoMirrored.Outlined.ListAlt else Icons.Outlined.LocalLaundryService,
                    null,
                    Modifier.size(18.dp),
                    tint = if (selected) ServiceKind.Laundry.ink else InkGray,
                )
                Spacer(Modifier.width(6.dp))
                Text(
                    label,
                    color = if (selected) ServiceKind.Laundry.ink else InkMid,
                    fontSize = 14.sp,
                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                )
            }
        }
    }
}

@Composable
private fun WashHome(state: WashUiState, model: WashViewModel) {
    val requestScan = rememberDeviceQrScanner(
        onCode = model::scanResult,
        onError = model::message,
        onPermissionDenied = { model.message("未开启相机权限，可手动输入设备编号") },
    )
    var showManual by remember { mutableStateOf(false) }
    var manualCode by remember { mutableStateOf("") }

    LifeCard {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            Box(
                Modifier.size(64.dp).clip(RoundedCornerShape(20.dp)).background(ServiceKind.Laundry.soft),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Outlined.LocalLaundryService, null, Modifier.size(34.dp), tint = ServiceKind.Laundry.ink)
            }
            Column(Modifier.weight(1f)) {
                Text("自助洗衣", color = InkMid, fontSize = 14.sp)
                Spacer(Modifier.height(6.dp))
                Text(
                    state.devices.firstOrNull()?.orgName?.takeIf { it.isNotBlank() } ?: "扫码或选择常用洗衣机",
                    color = InkDark, fontSize = 19.sp, fontWeight = FontWeight.Bold,
                )
            }
        }
        Spacer(Modifier.height(20.dp))
        Button(
            onClick = { requestScan() },
            enabled = !state.busy && !state.paymentBlocked,
            modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp),
            shape = RoundedCornerShape(16.dp),
            colors = ButtonDefaults.buttonColors(
                containerColor = ServiceKind.Laundry.action,
                contentColor = Color.White,
            ),
        ) {
            if (state.busy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = Color.White)
            else Icon(Icons.Outlined.QrCodeScanner, null, Modifier.size(22.dp))
            Spacer(Modifier.width(8.dp))
            Text(
                when {
                    state.paymentBlocked -> "请先核对历史订单"
                    state.busy -> "正在识别设备…"
                    else -> "扫码使用洗衣机"
                },
                fontWeight = FontWeight.SemiBold,
            )
        }
        TextButton(
            onClick = { showManual = true },
            enabled = !state.busy && !state.paymentBlocked,
            modifier = Modifier.align(Alignment.CenterHorizontally),
        ) {
            Text("手动输入设备编号或二维码", color = InkMid, fontSize = 12.sp)
        }
        Spacer(Modifier.height(4.dp))
        Text("扫码后在设备详情里选择洗衣模式并支付；洗衣机由校园洗衣平台控制。", color = InkMid, fontSize = 12.sp)
    }

    if (showManual) {
        AlertDialog(
            onDismissRequest = { showManual = false },
            title = { Text("手动输入设备编号") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("纯数字按设备编号查询。也可粘贴二维码链接或 NQT，纯数字令牌请加 NQT=。", color = InkGray, fontSize = 12.sp)
                    OutlinedTextField(
                        value = manualCode,
                        onValueChange = { manualCode = it },
                        singleLine = true,
                        label = { Text("设备编号 / NQT") },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        showManual = false
                        model.openInput(manualCode, manual = true)
                        manualCode = ""
                    },
                    enabled = manualCode.isNotBlank() && !state.paymentBlocked,
                ) { Text("确定") }
            },
            dismissButton = {
                TextButton(onClick = { showManual = false }) { Text("取消") }
            },
        )
    }

    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text("最近使用", color = InkDark, fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
        TextButton(onClick = { model.refreshDevices() }, enabled = !state.loadingDevices && !state.busy) {
            if (state.loadingDevices) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
            else Text("刷新", fontSize = 13.sp)
        }
    }
    if (state.loadingDevices && state.devices.isEmpty()) {
        Box(Modifier.fillMaxWidth().height(120.dp), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(color = ServiceKind.Laundry.action)
        }
    } else if (state.devices.isEmpty()) {
        LifeCard {
            Text("还没有最近使用的洗衣机", color = InkDark, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.height(6.dp))
            Text("扫描机身二维码即可查看设备并开始洗衣。", color = InkMid, fontSize = 13.sp)
        }
    } else {
        val active = LocalPageActive.current
        state.devices.forEach { device ->
            WashDeviceCard(device, state.running[device.goodsId], active, state.busy || state.paymentBlocked) {
                model.openDevice(device.goodsId)
            }
        }
    }
}

@Composable
private fun WashDeviceCard(
    device: WashDevice,
    running: WashRunningTime?,
    pageActive: Boolean,
    disabled: Boolean,
    onClick: () -> Unit,
) {
    val activeRunning = running?.takeIf { it.finishAtMillis > System.currentTimeMillis() }
    val free = device.workStatus == 10 && activeRunning == null
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(enabled = !disabled, onClick = onClick),
        colors = CardDefaults.cardColors(containerColor = CardWhite),
        shape = RoundedCornerShape(20.dp),
    ) {
        Row(
            Modifier.fillMaxWidth().padding(18.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Box(
                Modifier.size(50.dp).clip(RoundedCornerShape(16.dp)).background(ServiceKind.Laundry.soft),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Outlined.LocalLaundryService, null, Modifier.size(28.dp), tint = ServiceKind.Laundry.ink)
            }
            Column(Modifier.weight(1f)) {
                Text(
                    device.goodsName?.takeIf { it.isNotBlank() } ?: "洗衣机 ${device.goodsId}",
                    color = InkDark, fontSize = 16.sp, fontWeight = FontWeight.SemiBold,
                    maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
                Text(
                    device.orgName?.takeIf { it.isNotBlank() } ?: "校园洗衣房",
                    color = InkGray, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 3.dp),
                )
                if (activeRunning != null) {
                    Spacer(Modifier.height(8.dp))
                    WashRunningProgress(activeRunning, pageActive)
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                if (activeRunning != null) {
                    WashRunningCountdown(activeRunning, pageActive)
                } else {
                    Text(
                        if (free) "空闲" else "使用中",
                        color = if (free) BrandInk else InkGray,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
                Icon(
                    Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp),
                    tint = InkGray,
                )
            }
        }
    }
}

@Composable
private fun WashRunningProgress(running: WashRunningTime, pageActive: Boolean) {
    val now = rememberClock(pageActive, running.finishAtMillis)
    LinearProgressIndicator(
        progress = {
            ((running.finishAtMillis - now).coerceAtLeast(0L).toFloat() /
                (running.totalSeconds * 1000f).coerceAtLeast(1f)).coerceIn(0f, 1f)
        },
        modifier = Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(3.dp)),
        color = ServiceKind.Laundry.action,
        trackColor = ServiceKind.Laundry.soft,
    )
}

@Composable
private fun WashRunningCountdown(running: WashRunningTime, pageActive: Boolean) {
    val now = rememberClock(pageActive, running.finishAtMillis)
    Text(
        formatRemaining(running.finishAtMillis - now),
        color = ServiceKind.Laundry.ink,
        fontSize = 14.sp,
        fontWeight = FontWeight.SemiBold,
    )
}

@Composable
private fun WashOrders(state: WashUiState, model: WashViewModel) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text("历史订单", color = InkDark, fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
        TextButton(onClick = { model.refreshOrders() }, enabled = !state.ordersLoading) {
            Text(if (state.ordersLoading) "刷新中…" else "刷新订单")
        }
    }
    if (state.ordersLoading && (state.ordersOutdated || state.orders.isEmpty())) {
        Box(Modifier.fillMaxWidth().height(160.dp), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(color = ServiceKind.Laundry.action)
        }
    } else if (state.ordersOutdated) {
        LifeCard {
            Text("暂时无法核对最新订单。请刷新订单，勿重复下单。", color = InkMid, fontSize = 14.sp)
        }
    } else if (state.orders.isEmpty()) {
        LifeCard {
            Text("暂未查到洗衣订单", color = InkDark, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.height(6.dp))
            Text("订单可能延迟显示。刚提交过订单时，请先刷新核对，勿重复下单。", color = InkMid, fontSize = 13.sp)
        }
    } else {
        state.orders.forEach { WashOrderCard(it) }
        if (state.orderHasMore) {
            TextButton(
                onClick = model::loadMoreOrders,
                enabled = !state.ordersLoading,
                modifier = Modifier.fillMaxWidth(),
            ) {
                if (state.ordersLoading) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                else Text("加载更多")
            }
        }
    }
}

@Composable
private fun WashOrderCard(item: WashOrderItem) {
    Card(
        Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = CardWhite),
        shape = RoundedCornerShape(20.dp),
    ) {
        Column(Modifier.fillMaxWidth().padding(18.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(item.createTime.orEmpty(), color = InkGray, fontSize = 12.sp)
                Text(orderStatus(item.orderStatus), color = orderStatusColor(item.orderStatus), fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            }
            Text(
                item.machineName?.takeIf { it.isNotBlank() } ?: item.shopName.orEmpty().ifBlank { "校园洗衣机" },
                color = InkDark, fontSize = 16.sp, fontWeight = FontWeight.SemiBold,
            )
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(item.machineFunctionName.orEmpty().ifBlank { "自助洗衣" }, color = InkMid, fontSize = 13.sp)
                Text("￥${item.payPrice.orEmpty().ifBlank { item.markPrice.orEmpty() }}", color = InkDark, fontSize = 14.sp)
            }
        }
    }
}

@Composable
private fun WashDetailPage(model: WashViewModel, state: WashUiState, embedded: Boolean) {
    val activity = LocalActivity.current
    var review by remember(state.detail?.goodsId) { mutableStateOf<Pair<WashSku, Int?>?>(null) }
    val timed = washDeviceIsTimed(state.detail?.categoryCode, state.skus)
    val kind = if (timed) washCategoryKind(state.detail?.categoryCode).let { if (it == "设备") "计时设备" else it } else "洗衣机"
    LifePage(embedded = embedded) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = model::closeDetail, enabled = state.payingSkuId == null) {
                Icon(Icons.AutoMirrored.Outlined.ArrowBack, "返回设备列表", tint = InkDark)
            }
            Text("${kind}详情", color = InkDark, fontSize = 24.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            val detailId = state.detail?.goodsId
            if (detailId != null && detailId > 0) {
                IconButton(
                    onClick = { model.openDevice(detailId) },
                    enabled = !state.detailLoading && !state.busy && state.payingSkuId == null,
                ) {
                    Icon(Icons.Outlined.Refresh, "刷新设备状态", tint = InkDark)
                }
            }
        }
        if (state.detailLoading) {
            Box(Modifier.fillMaxWidth().height(220.dp), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = ServiceKind.Laundry.action)
            }
        } else {
            val detail = state.detail
            if (detail != null) {
                LifeCard {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        Box(
                            Modifier.size(56.dp).clip(RoundedCornerShape(18.dp)).background(ServiceKind.Laundry.soft),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(Icons.Outlined.LocalLaundryService, null, Modifier.size(30.dp), tint = ServiceKind.Laundry.ink)
                        }
                        Column(Modifier.weight(1f)) {
                            Text(detail.name.orEmpty().ifBlank { "$kind ${detail.goodsId}" }, color = InkDark, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                            Text(detail.orgName.orEmpty().ifBlank { "校园洗衣房" }, color = InkGray, fontSize = 13.sp, modifier = Modifier.padding(top = 4.dp))
                        }
                    }
                }
                val skuAddons = state.skus.filter { it.isAddon }
                val modes = state.skus.filterNot { it.isAddon }
                if (timed) {
                    WashTimedOptions(model, state, kind) { sku, minutes -> review = sku to minutes }
                } else if (state.addons.isNotEmpty()) {
                    Text("选配洗涤用品", color = InkDark, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                    state.addons.groupBy { it.name }
                        .toList()
                        .sortedBy { it.first }
                        .forEach { (group, variants) ->
                            val sorted = variants.sortedBy { it.copyCount }
                            val index = (state.addonQuantities[group] ?: 0)
                                .coerceIn(0, (sorted.size - 1).coerceAtLeast(0))
                            val current = sorted[index]
                            WashOfficialAddonCard(
                                addon = current,
                                checked = group in state.selectedAddonKeys,
                                quantity = index + 1,
                                maxQuantity = sorted.size,
                                enabled = state.payingSkuId == null && !state.busy,
                                onToggle = { model.toggleAddonKey(group) },
                                onMinus = { model.setAddonQuantity(group, index - 1) },
                                onPlus = { model.setAddonQuantity(group, index + 1) },
                            )
                        }
                } else if (skuAddons.isNotEmpty()) {
                    Text("选配洗涤用品", color = InkDark, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                    skuAddons.forEach { sku ->
                        WashAddonCard(
                            sku = sku,
                            checked = sku.skuId in state.selectedAddonIds,
                            enabled = state.payingSkuId == null && !state.busy,
                            onToggle = { model.toggleAddon(sku.skuId) },
                        )
                    }
                } else {
                    Text(
                        "当前洗衣房接口未返回消毒液 / 洗衣液加购项",
                        color = InkGray,
                        fontSize = 11.sp,
                    )
                }
                if (!timed) {
                    Text("选择洗衣模式", color = InkDark, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                    if (modes.isEmpty()) {
                        LifeCard { Text("该设备暂未配置可用的洗衣模式", color = InkMid, fontSize = 14.sp) }
                    } else {
                        modes.forEach { sku ->
                            WashSkuCard(sku, state.payingSkuId, state.busy) { review = sku to null }
                        }
                    }
                    Text("支付完成后，请按洗衣机面板提示放置衣物并启动。", color = InkGray, fontSize = 12.sp)
                }
                ServiceMessage(state.message, state.error)
            } else {
                LifeCard { Text("设备信息加载失败，请返回重试", color = InkMid, fontSize = 14.sp) }
            }
        }
    }
    val detail = state.detail
    val selection = review
    if (selection != null && detail != null) {
        val (sku, minutes) = selection
        val price = if (minutes == null) sku.price else enabledWashTier(sku, minutes)?.price
        val summary = buildString {
            appendLine("${detail.name ?: kind} · ID ${detail.goodsId}")
            detail.orgName?.takeIf { it.isNotBlank() }?.let { appendLine(it) }
            append(sku.name ?: "套餐 ${sku.skuId}")
            if (minutes != null) append(" · $minutes 分钟")
            appendLine(" · ¥${washMoney(price)}")
            if (minutes == null && sku.supportsWashAddons()) {
                state.skus.filter { it.isAddon && it.skuId in state.selectedAddonIds }.forEach {
                    appendLine("+ ${it.name ?: "洗护用品"} · ¥${washMoney(it.price)}")
                }
                state.selectedAddonKeys.forEach { name ->
                    val variants = state.addons.filter { it.name == name && it.isConfigured }.sortedBy { it.copyCount }
                    variants.getOrNull(state.addonQuantities[name] ?: 0)?.let {
                        appendLine("+ $name × ${it.copyCount} · ¥${washMoney(it.price)}")
                    }
                }
            } else if (minutes == null && (state.selectedAddonIds.isNotEmpty() || state.selectedAddonKeys.isNotEmpty())) {
                appendLine("此模式不含已选洗护用品")
            }
            append("\n以上为标价，实付以支付宝为准。")
        }
        AlertDialog(
            onDismissRequest = { review = null },
            title = { Text("核对设备与订单") },
            text = { Text(summary) },
            confirmButton = {
                TextButton(
                    enabled = !state.paymentBlocked && !state.busy && !state.detailLoading && state.payingSkuId == null,
                    onClick = {
                        review = null
                        model.pay(activity, detail.goodsId, sku, minutes)
                    },
                ) { Text("确认下单并去支付") }
            },
            dismissButton = { TextButton(onClick = { review = null }) { Text("返回修改") } },
        )
    }
}

@Composable
private fun WashTimedOptions(
    model: WashViewModel,
    state: WashUiState,
    kind: String,
    onReview: (WashSku, Int) -> Unit,
) {
    val ports = state.skus.filter { it.timeTiers.isNotEmpty() }
    val freeCount = ports.count { it.portAvailable }
    val selected = ports.firstOrNull { it.skuId == state.selectedPortSkuId && it.portAvailable }
    val tier = selected?.let { sku -> state.selectedMinutes?.let { enabledWashTier(sku, it) } }
    val paying = state.payingSkuId != null || state.busy
    if (ports.isEmpty()) {
        LifeCard {
            Text(
                "这台${kind}没有返回可用时长。页面上的单价不能直接付款，否则设备不会启动。",
                color = InkMid,
                fontSize = 14.sp,
            )
        }
        return
    }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text("选择出风口", color = InkDark, fontSize = 18.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
        val summary = washPortSummary(ports)
        if (summary.isNotEmpty()) {
            Text(
                summary,
                color = if (freeCount > 0) BrandInk else InkGray,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
            )
        }
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        ports.forEach { port ->
            val chosen = port.portAvailable && port.skuId == selected?.skuId
            val enabled = port.portAvailable && !paying
            Card(
                modifier = Modifier
                    .weight(1f)
                    .border(
                        width = if (chosen) 1.5.dp else 0.dp,
                        color = if (chosen) ServiceKind.Laundry.action else Color.Transparent,
                        shape = RoundedCornerShape(16.dp),
                    )
                    .clickable(enabled = enabled) { model.selectPort(port.skuId) },
                colors = CardDefaults.cardColors(
                    containerColor = if (chosen) ServiceKind.Laundry.soft else CardWhite,
                ),
                shape = RoundedCornerShape(16.dp),
            ) {
                Column(Modifier.fillMaxWidth().padding(vertical = 14.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        port.name.orEmpty().ifBlank { "出风口" },
                        color = if (port.portAvailable) InkDark else InkGray,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        if (port.portAvailable) "空闲" else "使用中",
                        color = if (port.portAvailable) {
                            if (chosen) ServiceKind.Laundry.ink else BrandInk
                        } else {
                            InkGray
                        },
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.padding(top = 2.dp),
                    )
                }
            }
        }
    }
    Text("选择${kind}时间", color = InkDark, fontSize = 18.sp, fontWeight = FontWeight.Bold)
    val tiers = selected?.timeTiers.orEmpty()
    if (freeCount == 0) {
        LifeCard { Text("这台${kind}的出风口目前都在使用中，请稍后点右上角刷新查看", color = InkMid, fontSize = 14.sp) }
    } else if (selected == null) {
        LifeCard { Text("请选择一个空闲的出风口", color = InkMid, fontSize = 14.sp) }
    } else if (tiers.none { it.enabled }) {
        LifeCard { Text("这个出风口暂时没有可买的时长", color = InkMid, fontSize = 14.sp) }
    } else {
        tiers.filter { it.enabled }.forEach { option ->
            val chosen = option.minutes == tier?.minutes
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(
                        width = if (chosen) 1.5.dp else 0.dp,
                        color = if (chosen) ServiceKind.Laundry.action else Color.Transparent,
                        shape = RoundedCornerShape(16.dp),
                    )
                    .clickable(enabled = option.enabled && !paying) { model.selectMinutes(option.minutes) },
                colors = CardDefaults.cardColors(containerColor = if (chosen) ServiceKind.Laundry.soft else CardWhite),
                shape = RoundedCornerShape(16.dp),
            ) {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        "${option.minutes}分钟",
                        color = if (option.enabled) InkDark else InkGray,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.weight(1f),
                    )
                    Text(
                        if (option.enabled) "¥${washMoney(option.price)}" else "暂不可用",
                        color = if (option.enabled) InkDark else InkGray,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }
            }
        }
    }
    val price = tier?.let { washMoney(it.price) }
    Button(
        onClick = { if (selected != null && tier != null) onReview(selected, tier.minutes) },
        enabled = price != null && !paying,
        modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
        shape = RoundedCornerShape(16.dp),
        colors = ButtonDefaults.buttonColors(
            containerColor = ServiceKind.Laundry.action,
            contentColor = Color.White,
        ),
    ) {
        if (state.payingSkuId != null) {
            CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = Color.White)
        } else {
            Text(
                when {
                    freeCount == 0 -> "暂无可用出风口"
                    price == null -> "请选择时长"
                    else -> "核对订单 · ¥$price"
                },
                fontSize = 16.sp,
                fontWeight = FontWeight.SemiBold,
            )
        }
    }
    Text("付款成功后由胖乖自动启动所选出风口，不需要在机器上再点开始。", color = InkGray, fontSize = 12.sp)
}

@Composable
private fun WashAddonCard(
    sku: WashSku,
    checked: Boolean,
    enabled: Boolean,
    onToggle: () -> Unit,
) {
    Card(
        modifier = Modifier.fillMaxWidth().clickable(enabled = enabled, onClick = onToggle),
        colors = CardDefaults.cardColors(
            containerColor = if (checked) ServiceKind.Laundry.soft else CardWhite,
        ),
        shape = RoundedCornerShape(16.dp),
    ) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Checkbox(
                checked = checked,
                onCheckedChange = { if (enabled) onToggle() },
                enabled = enabled,
                colors = CheckboxDefaults.colors(checkedColor = ServiceKind.Laundry.action),
            )
            Column(Modifier.weight(1f)) {
                Text(sku.name.orEmpty().ifBlank { "洗涤用品" }, color = InkDark, fontSize = 14.sp, fontWeight = FontWeight.Medium)
                Text(sku.feature.orEmpty().ifBlank { "可选加购" }, color = InkGray, fontSize = 11.sp)
            }
            Text("￥${sku.price.orEmpty()}", color = InkDark, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun WashOfficialAddonCard(
    addon: com.fengkao.timetable.data.wash.WashAddon,
    checked: Boolean,
    quantity: Int,
    maxQuantity: Int,
    enabled: Boolean,
    onToggle: () -> Unit,
    onMinus: () -> Unit,
    onPlus: () -> Unit,
) {
    Card(
        modifier = Modifier.fillMaxWidth().clickable(enabled = enabled, onClick = onToggle),
        colors = CardDefaults.cardColors(
            containerColor = if (checked) ServiceKind.Laundry.soft else CardWhite,
        ),
        shape = RoundedCornerShape(16.dp),
    ) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Checkbox(
                checked = checked,
                onCheckedChange = { if (enabled) onToggle() },
                enabled = enabled,
                colors = CheckboxDefaults.colors(checkedColor = ServiceKind.Laundry.action),
            )
            Column(Modifier.weight(1f)) {
                Text(addon.name.ifBlank { "洗护用品" }, color = InkDark, fontSize = 14.sp, fontWeight = FontWeight.Medium)
                Text(
                    addon.description.ifBlank { addon.feature }.ifBlank { "官方洗护用品" },
                    color = InkGray,
                    fontSize = 11.sp,
                )
                Row(
                    Modifier.fillMaxWidth().padding(top = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        "￥${addon.price.ifBlank { "--" }}",
                        color = InkDark,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    Spacer(Modifier.weight(1f))
                    AddonQuantityButton(
                        icon = Icons.Outlined.Remove,
                        enabled = enabled && checked && quantity > 1,
                        onClick = onMinus,
                    )
                    Text(
                        "$quantity",
                        color = InkDark,
                        fontSize = 14.sp,
                        modifier = Modifier.width(26.dp),
                        textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                    )
                    AddonQuantityButton(
                        icon = Icons.Outlined.Add,
                        enabled = enabled && checked && quantity < maxQuantity,
                        onClick = onPlus,
                    )
                }
            }
        }
    }
}

@Composable
private fun AddonQuantityButton(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    // 不用 IconButton：Material3 默认 48dp 最小触控区会把卡片撑成大块空白。
    Box(
        modifier = Modifier
            .size(28.dp)
            .clip(RoundedCornerShape(8.dp))
            .background(if (enabled) CardWhite else Color.Transparent)
            .clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, null, Modifier.size(15.dp), tint = if (enabled) InkDark else InkGray)
    }
}

@Composable
private fun WashSkuCard(sku: WashSku, payingSkuId: Int?, busy: Boolean, onClick: () -> Unit) {
    val paying = payingSkuId == sku.skuId
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(enabled = payingSkuId == null && !busy, onClick = onClick),
        colors = CardDefaults.cardColors(containerColor = CardWhite),
        shape = RoundedCornerShape(20.dp),
    ) {
        Row(
            Modifier.fillMaxWidth().padding(18.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(Modifier.weight(1f)) {
                Text(sku.name.orEmpty().ifBlank { "洗衣模式" }, color = InkDark, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                Text(sku.feature.orEmpty().ifBlank { sku.unit.orEmpty() }, color = InkGray, fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp))
            }
            Text("￥${sku.price.orEmpty()}", color = InkDark, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            if (paying) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = ServiceKind.Laundry.action)
        }
    }
}

@Composable
fun WashLogin(
    state: WashUiState,
    model: WashViewModel,
    showHeading: Boolean = true,
    submitLabel: String = "登录洗衣账户",
) {
    LifeCard {
        if (showHeading) {
            Text("登录洗衣账户", color = InkDark, fontSize = 21.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(6.dp))
            Text("使用手机号与短信验证码登录，首次登录会自动注册。", color = InkGray, fontSize = 12.sp)
            Spacer(Modifier.height(22.dp))
        }
        OutlinedTextField(
            value = state.phone,
            onValueChange = model::phone,
            label = { Text("手机号") },
            singleLine = true,
            enabled = !state.busy,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = state.code,
                onValueChange = model::code,
                label = { Text("短信验证码") },
                singleLine = true,
                enabled = !state.busy,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                modifier = Modifier.weight(1f),
            )
            TextButton(
                onClick = model::sendSms,
                enabled = !state.busy && state.validPhone && state.smsSeconds == 0,
                modifier = Modifier.width(112.dp),
            ) {
                Text(if (state.smsSeconds > 0) "${state.smsSeconds}s 后重发" else "获取验证码", fontSize = 12.sp)
            }
        }
        Spacer(Modifier.height(22.dp))
        Button(
            onClick = model::login,
            enabled = state.canSubmitCode,
            modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
            shape = RoundedCornerShape(16.dp),
            colors = ButtonDefaults.buttonColors(containerColor = ServiceKind.Laundry.action, contentColor = Color.White),
        ) {
            if (state.busy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = Color.White)
            else Text(submitLabel, fontWeight = FontWeight.SemiBold)
        }
        Spacer(Modifier.height(12.dp))
        Text("登录凭据使用 Android Keystore 加密保存在本机", color = InkGray, fontSize = 12.sp)
    }
}

@Composable
private fun rememberClock(active: Boolean, stopAtMillis: Long): Long {
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(active, stopAtMillis) {
        if (!active) return@LaunchedEffect
        now = System.currentTimeMillis()
        while (now < stopAtMillis) {
            delay(1_000)
            now = System.currentTimeMillis()
        }
    }
    return now
}

private fun formatRemaining(millis: Long): String {
    val seconds = ((millis.coerceAtLeast(0L) + 999L) / 1000L).toInt()
    return "%d:%02d".format(seconds / 60, seconds % 60)
}

private fun orderStatus(value: Int): String = when (value) {
    0 -> "待支付"
    1 -> "已超时"
    2 -> "已支付"
    3 -> "已完成"
    4 -> "已取消"
    else -> "订单 $value"
}

@Composable
private fun orderStatusColor(value: Int): Color = when (value) {
    3 -> BrandGreen
    2 -> Color(0xFF2F6F9F)
    0 -> Color(0xFFB26A00)
    else -> InkGray
}
