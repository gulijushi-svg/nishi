package com.fengkao.timetable.ui.pickup

import android.widget.Toast
import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ButtonDefaults
import com.fengkao.timetable.data.pickup.platform.api.PickupLog
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fengkao.timetable.data.pickup.model.Platform

/**
 * 「我的」页（2026-09-29 布局重构）：
 * - 顶部一行 4 个平台登录态卡片（点击切换下方展开对应渠道的登录表单）；
 * - 登录表单区：手机号+验证码协议登录为主，兜底粘贴入口折叠；
 * - 平台登录态总览卡片（各平台协议直连登录/兜底粘贴）。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PickupAccountScreen(vm: PickupAccountViewModel = viewModel(factory = PickupVmFactories.mine())) {
    val state by vm.state.collectAsState()
    val context = LocalContext.current

    var phone by remember { mutableStateOf("") }
    var smsCode by remember { mutableStateOf("") }
    var jdPtKey by remember { mutableStateOf("") }
    var jdPin by remember { mutableStateOf("") }
    var sfToken by remember { mutableStateOf("") }

    // 当前展开登录表单的平台（默认淘宝）
    var expanded by remember { mutableStateOf(Platform.TAOBAO) }

    LaunchedEffect(state.message) {
        state.message?.let {
            Toast.makeText(context, it, Toast.LENGTH_SHORT).show()
            vm.consumeMessage()
        }
    }

    LaunchedEffect(expanded, state.sfSavedMobile) {
        if (expanded == Platform.SF && phone.isBlank() && state.sfSavedMobile.isNotBlank()) {
            phone = state.sfSavedMobile
        }
    }

    // 嵌入在主 App 的「校园服务账户 → 快递账号」（SettingsPage 已自带滚动与顶栏），此处直接输出内容列
    Column(
        Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
            // ===== 顶部：5 平台登录态总览（点击展开对应登录表单）=====
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Platform.entries.forEach { p ->
                    val ls = state.loginStates[p]
                    val selected = expanded == p
                    val accent = com.fengkao.timetable.ui.pickup.PickupBrand.PlatformColor[p]
                        ?: MaterialTheme.colorScheme.primary
                    val greenGlow = Color(0xFF34C759)
                    val cardShape = androidx.compose.foundation.shape.RoundedCornerShape(14.dp)
                    Card(
                        onClick = {
                            if (expanded != p) {
                                expanded = p
                                smsCode = ""
                            }
                        },
                        modifier = Modifier
                            .weight(1f)
                            .then(
                                if (ls?.loggedIn == true) {
                                    // 已登录：绿色描边 + 绿色光晕
                                    Modifier
                                        .shadow(
                                            6.dp, cardShape, clip = false,
                                            ambientColor = greenGlow, spotColor = greenGlow,
                                        )
                                } else Modifier
                            ),
                        shape = cardShape,
                        colors = CardDefaults.cardColors(
                            containerColor = when {
                                selected -> MaterialTheme.colorScheme.primaryContainer
                                ls?.loggedIn == true -> MaterialTheme.colorScheme.surface
                                ls?.needRelogin == true -> MaterialTheme.colorScheme.errorContainer
                                else -> MaterialTheme.colorScheme.surface
                            },
                        ),
                        border = when {
                            ls?.loggedIn == true ->
                                androidx.compose.foundation.BorderStroke(1.5.dp, greenGlow)
                            else -> null
                        },
                        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
                    ) {
                        Column(
                            Modifier.fillMaxWidth().padding(vertical = 10.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            // 平台品牌色圆点
                            Box(
                                Modifier
                                    .width(8.dp)
                                    .height(8.dp)
                                    .background(accent, androidx.compose.foundation.shape.CircleShape),
                            )
                            Spacer(Modifier.height(4.dp))
                            Text(p.label, style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Spacer(Modifier.height(2.dp))
                            Text(
                                when {
                                    ls == null -> "未检查"
                                    ls.loggedIn -> "已登录"
                                    ls.needRelogin -> "需重登"
                                    else -> "未登录"
                                },
                                style = MaterialTheme.typography.labelSmall,
                                color = when {
                                    ls?.loggedIn == true -> MaterialTheme.colorScheme.primary
                                    ls?.needRelogin == true -> MaterialTheme.colorScheme.error
                                    else -> MaterialTheme.colorScheme.onSurfaceVariant
                                },
                            )
                        }
                    }
                }
            }
            OutlinedButton(
                onClick = { vm.refreshLoginStates(force = true) },
                modifier = Modifier.fillMaxWidth(),
            ) { Text("重新检查所有登录态") }

            // ===== 展开的平台登录表单 =====
            when (expanded) {
                Platform.TAOBAO -> {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp)) {
                            Text("淘宝（菜鸟驿站）· 短信登录", style = MaterialTheme.typography.titleMedium)
                            Text(
                                "输入手机号获取短信验证码，协议直连登录",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Spacer(Modifier.height(8.dp))
                            OutlinedTextField(
                                value = phone,
                                onValueChange = { phone = it },
                                label = { Text("手机号") },
                                modifier = Modifier.fillMaxWidth(),
                                singleLine = true,
                            )
                            Spacer(Modifier.height(8.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(
                                    value = smsCode,
                                    onValueChange = { smsCode = it },
                                    label = { Text("验证码") },
                                    modifier = Modifier.weight(1f),
                                    singleLine = true,
                                )
                                Button(
                                    onClick = { vm.sendTaobaoSms(phone) },
                                    enabled = !state.busy,
                                ) { Text("获取验证码") }
                            }
                            Spacer(Modifier.height(8.dp))
                            Button(
                                onClick = { vm.loginTaobao(smsCode) },
                                enabled = !state.busy && state.smsSent && smsCode.isNotBlank(),
                                modifier = Modifier.fillMaxWidth(),
                            ) { Text("登录") }
                            Spacer(Modifier.height(6.dp))
                            OutlinedButton(
                                onClick = { vm.openTaobaoWebLogin() },
                                enabled = !state.busy,
                                modifier = Modifier.fillMaxWidth(),
                            ) { Text("网页版登录（安全验证异常时推荐）") }
                            LogoutRow(state.loginStates[Platform.TAOBAO]) { vm.logout(Platform.TAOBAO) }
                        }
                    }
                }

                Platform.JD -> {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp)) {
                            Text("京东 · 短信验证码登录", style = MaterialTheme.typography.titleMedium)
                            Text(
                                "手机号 + 短信验证码协议直连登录（滑块验证后发码）；pt_key 有效期约 1 年",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Spacer(Modifier.height(8.dp))
                            OutlinedTextField(
                                value = phone,
                                onValueChange = { phone = it },
                                label = { Text("手机号") },
                                modifier = Modifier.fillMaxWidth(),
                                singleLine = true,
                            )
                            Spacer(Modifier.height(8.dp))
                            Button(
                                onClick = { vm.jdPrepareSms(phone) },
                                enabled = !state.busy && phone.length == 11,
                                modifier = Modifier.fillMaxWidth(),
                            ) { Text("获取验证码") }
                            if (state.jdSmsSent) {
                                Spacer(Modifier.height(8.dp))
                                OutlinedTextField(
                                    value = smsCode,
                                    onValueChange = { smsCode = it },
                                    label = { Text("短信验证码") },
                                    modifier = Modifier.fillMaxWidth(),
                                    singleLine = true,
                                )
                                Spacer(Modifier.height(8.dp))
                                Button(
                                    onClick = { vm.jdVerifySms(smsCode) },
                                    enabled = !state.busy && smsCode.isNotBlank(),
                                    modifier = Modifier.fillMaxWidth(),
                                ) { Text("登录") }
                            }
                            state.jdCaptchaUrl?.let { url ->
                                // 2026-10-21：本设备 Compose 容器内 WebView 不出帧，改用
                                // 纯 View 原生 Activity 承载滑块，结果经静态回调回传 VM
                                val ctx = androidx.compose.ui.platform.LocalContext.current
                                LaunchedEffect(url) {
                                    CaptchaActivity.onResult = { json ->
                                        if (json == null) vm.jdDismissCaptcha() else vm.jdOnCaptchaResult(json)
                                    }
                                    ctx.startActivity(android.content.Intent(ctx, CaptchaActivity::class.java).putExtra(CaptchaActivity.EXTRA_URL, url))
                                }
                            }
                            Spacer(Modifier.height(4.dp))
                            var showJdPaste by remember { mutableStateOf(false) }
                            TextButton(onClick = { showJdPaste = !showJdPaste }) {
                                Text(if (showJdPaste) "收起粘贴登录" else "粘贴 pt_key/pin 兜底")
                            }
                            if (showJdPaste) {
                                OutlinedTextField(
                                    value = jdPtKey,
                                    onValueChange = { jdPtKey = it },
                                    label = { Text("pt_key") },
                                    modifier = Modifier.fillMaxWidth(),
                                    singleLine = true,
                                )
                                Spacer(Modifier.height(8.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedTextField(
                                        value = jdPin,
                                        onValueChange = { jdPin = it },
                                        label = { Text("pin") },
                                        modifier = Modifier.weight(1f),
                                        singleLine = true,
                                    )
                                    Button(
                                        onClick = { vm.loginJd(jdPtKey, jdPin) },
                                        enabled = !state.busy,
                                    ) { Text("保存") }
                                }
                            }
                            LogoutRow(state.loginStates[Platform.JD]) { vm.logout(Platform.JD) }
                        }
                    }
                }

                Platform.SF -> {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp)) {
                            Text("顺丰 · 短信验证码登录", style = MaterialTheme.typography.titleMedium)
                            Text(
                                "发码前需过极验滑块，用于读取顺丰快递与取件码",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Spacer(Modifier.height(8.dp))
                            OutlinedTextField(
                                value = phone,
                                onValueChange = { phone = it },
                                label = { Text("手机号") },
                                modifier = Modifier.fillMaxWidth(),
                                singleLine = true,
                            )
                            Spacer(Modifier.height(8.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(
                                    value = smsCode,
                                    onValueChange = { smsCode = it },
                                    label = { Text("验证码") },
                                    modifier = Modifier.weight(1f),
                                    singleLine = true,
                                )
                                Button(
                                    onClick = { vm.sfStartCaptcha(phone) },
                                    enabled = !state.busy,
                                ) { Text("获取验证码") }
                            }
                            Spacer(Modifier.height(8.dp))
                            Button(
                                onClick = { vm.loginSfSms(smsCode) },
                                enabled = !state.busy && state.sfSmsSent && smsCode.isNotBlank(),
                                modifier = Modifier.fillMaxWidth(),
                            ) { Text("登录") }
                            Spacer(Modifier.height(4.dp))
                            var showSfPaste by remember { mutableStateOf(false) }
                            TextButton(onClick = { showSfPaste = !showSfPaste }) {
                                Text(if (showSfPaste) "收起粘贴登录" else "粘贴 YJY-Auth 兜底（旧驿收发链路）")
                            }
                            if (showSfPaste) {
                                OutlinedTextField(
                                    value = sfToken,
                                    onValueChange = { sfToken = it },
                                    label = { Text("YJY-Auth") },
                                    modifier = Modifier.fillMaxWidth(),
                                )
                                Spacer(Modifier.height(8.dp))
                                Button(
                                    onClick = { vm.loginSf(sfToken) },
                                    enabled = !state.busy,
                                    modifier = Modifier.fillMaxWidth(),
                                ) { Text("保存") }
                            }
                            LogoutRow(state.loginStates[Platform.SF]) { vm.logout(Platform.SF) }
                        }
                    }
                    // 顺丰极验滑块：改用原生 Activity（Compose 容器内 WebView 不出帧），成功后自动发码
                    val sfCtx = androidx.compose.ui.platform.LocalContext.current
                    LaunchedEffect(state.sfGeetestOpen) {
                        if (state.sfGeetestOpen) {
                            CaptchaActivity.onResult = { json ->
                                if (json == null) vm.sfDismissCaptcha() else vm.sfOnCaptchaResult(json)
                            }
                            sfCtx.startActivity(
                                android.content.Intent(sfCtx, CaptchaActivity::class.java)
                                    .putExtra(CaptchaActivity.EXTRA_URL, "")
                                    .putExtra(CaptchaActivity.EXTRA_ASSET, true),
                            )
                        }
                    }
                }

                Platform.PDD -> {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp)) {
                            Text("拼多多（多多驿站）· 扫码登录", style = MaterialTheme.typography.titleMedium)
                            Text(
                                "生成登录二维码保存到相册，拼多多 App 扫一扫相册识别（不踢 App 下线，token 约 1 年）",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Spacer(Modifier.height(8.dp))
                            Button(
                                onClick = { vm.startPddQrLogin() },
                                enabled = !state.busy,
                                modifier = Modifier.fillMaxWidth(),
                            ) { Text("扫码登录") }
                            LogoutRow(state.loginStates[Platform.PDD]) { vm.logout(Platform.PDD) }
                        }
                    }
                }

                Platform.RYLL -> {
                    var ryllCaptcha by remember { mutableStateOf("") }
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp)) {
                            Text("如意邻里（圆通）· 短信验证码登录", style = MaterialTheme.typography.titleMedium)
                            Text(
                                "发短信需先输图形验证码，用于读取如意邻里驿站快递",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Spacer(Modifier.height(8.dp))
                            OutlinedTextField(
                                value = phone,
                                onValueChange = { phone = it },
                                label = { Text("手机号") },
                                modifier = Modifier.fillMaxWidth(),
                                singleLine = true,
                            )
                            Spacer(Modifier.height(8.dp))
                            // 图形验证码：点图换一张（发短信前置，README §3.2）
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                state.ryllVcodeBase64?.let { dataUrl ->
                                    val bmp = remember(dataUrl) { decodeDataUrlBitmap(dataUrl) }
                                    if (bmp != null) {
                                        Image(
                                            bitmap = bmp.asImageBitmap(),
                                            contentDescription = "图形验证码",
                                            modifier = Modifier
                                                .width(132.dp)
                                                .height(44.dp)
                                                .androidClickable { vm.ryllFetchVcode() },
                                        )
                                    } else {
                                        Text("图形码解码失败", style = MaterialTheme.typography.bodySmall)
                                    }
                                } ?: run {
                                    OutlinedButton(
                                        onClick = { vm.ryllFetchVcode() },
                                        enabled = !state.busy,
                                    ) { Text("获取图形码") }
                                }
                                Spacer(Modifier.width(8.dp))
                                OutlinedTextField(
                                    value = ryllCaptcha,
                                    onValueChange = { ryllCaptcha = it },
                                    label = { Text("图形验证码") },
                                    modifier = Modifier.weight(1f),
                                    singleLine = true,
                                )
                            }
                            Spacer(Modifier.height(8.dp))
                            Button(
                                onClick = { vm.ryllSendSms(phone, ryllCaptcha) },
                                enabled = !state.busy && phone.length == 11 && ryllCaptcha.isNotBlank(),
                                modifier = Modifier.fillMaxWidth(),
                            ) { Text("发送短信验证码") }
                            if (state.ryllSmsSent) {
                                Spacer(Modifier.height(8.dp))
                                OutlinedTextField(
                                    value = smsCode,
                                    onValueChange = { smsCode = it },
                                    label = { Text("短信验证码") },
                                    modifier = Modifier.fillMaxWidth(),
                                    singleLine = true,
                                )
                                Spacer(Modifier.height(8.dp))
                                Button(
                                    onClick = { vm.ryllLogin(smsCode) },
                                    enabled = !state.busy && smsCode.isNotBlank(),
                                    modifier = Modifier.fillMaxWidth(),
                                ) { Text("登录") }
                            }
                            LogoutRow(state.loginStates[Platform.RYLL]) { vm.logout(Platform.RYLL) }
                        }
                    }
                }
            }

            // 淘宝多账号选择弹窗（手机号绑定多个淘宝账号，登录前需选择）
            if (state.tbAccounts.isNotEmpty()) {
                androidx.compose.material3.AlertDialog(
                    onDismissRequest = { vm.tbDismissAccountSelect() },
                    confirmButton = {
                        TextButton(onClick = { vm.tbDismissAccountSelect() }) { Text("取消") }
                    },
                    title = { Text("选择淘宝账号", Modifier.fillMaxWidth(), textAlign = androidx.compose.ui.text.style.TextAlign.Center) },
                    text = {
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                "该手机号绑定了多个账号，请选择要登录的账号",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            state.tbAccounts.forEach { acc ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clickable { vm.tbSelectAccount(acc.uniqId) }
                                        .padding(vertical = 10.dp, horizontal = 4.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                                ) {
                                    Text(
                                        acc.nick.ifEmpty { "淘宝账号" },
                                        style = MaterialTheme.typography.bodyLarge,
                                        fontWeight = FontWeight.Medium,
                                        modifier = Modifier.weight(1f),
                                    )
                                    if (acc.mostFrequent) {
                                        Text(
                                            "登录次数最多",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.primary,
                                        )
                                    } else if (acc.lastActiveTime.isNotEmpty()) {
                                        Text(
                                            "最近活跃 ${acc.lastActiveTime}",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                }
                            }
                        }
                    },
                )
            }

            // 淘宝 iv 风控 WebView 弹窗（多账号收尾命中风控：用户手动过风控，
            // 检测到登录态 Cookie（cookie2/unb）出现后自动重试协议收尾并关闭）
            state.tbRiskUrl?.let { riskUrl ->
                val fullLogin = state.tbRiskIsFullLogin
                androidx.compose.runtime.key(riskUrl, fullLogin) {
                val riskWebViewRef = remember { java.util.concurrent.atomic.AtomicReference<android.webkit.WebView?>(null) }
                val disposedRef = remember { java.util.concurrent.atomic.AtomicBoolean(false) }
                val handler = remember { android.os.Handler(android.os.Looper.getMainLooper()) }
                DisposableEffect(Unit) {
                    onDispose {
                        disposedRef.set(true)
                        handler.removeCallbacksAndMessages(null)
                        riskWebViewRef.getAndSet(null)?.let { wv ->
                            runCatching {
                                wv.stopLoading()
                                wv.loadUrl("about:blank")
                                wv.destroy()
                            }
                        }
                    }
                }
                Dialog(
                    onDismissRequest = { vm.tbDismissRiskCheck() },
                    properties = DialogProperties(usePlatformDefaultWidth = false),
                ) {
                    Surface(
                        modifier = Modifier
                            .fillMaxWidth(0.95f)
                            .fillMaxHeight(0.84f),
                        shape = RoundedCornerShape(20.dp),
                        color = MaterialTheme.colorScheme.surface,
                        tonalElevation = 6.dp,
                    ) {
                        Column(Modifier.fillMaxSize()) {
                            Row(
                                Modifier
                                    .fillMaxWidth()
                                    .padding(start = 18.dp, end = 8.dp, top = 12.dp, bottom = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(Modifier.weight(1f)) {
                                    Text(
                                        if (fullLogin) "淘宝网页登录" else "安全验证",
                                        style = MaterialTheme.typography.titleMedium,
                                        fontWeight = FontWeight.SemiBold,
                                    )
                                    Text(
                                        if (fullLogin) "在网页内完成淘宝登录（短信/密码/扫码），成功后将自动返回"
                                        else "完成验证后自动返回；若页面空白或无选项，可点右上角「网页登录」",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                if (!fullLogin) {
                                    TextButton(onClick = { vm.openTaobaoWebLogin() }) { Text("网页登录") }
                                }
                                TextButton(onClick = { riskWebViewRef.get()?.reload() }) { Text("刷新") }
                                TextButton(onClick = { vm.tbDismissRiskCheck() }) { Text("关闭") }
                            }
                            HorizontalDivider()
                            androidx.compose.ui.viewinterop.AndroidView(
                                modifier = Modifier.fillMaxWidth().weight(1f),
                                factory = { ctx ->
                                    @android.annotation.SuppressLint("SetJavaScriptEnabled")
                                    val wv = android.webkit.WebView(ctx).apply {
                                        settings.javaScriptEnabled = true
                                        settings.domStorageEnabled = true
                                        settings.databaseEnabled = true
                                        settings.useWideViewPort = true
                                        settings.loadWithOverviewMode = true
                                        settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
                                        settings.javaScriptCanOpenWindowsAutomatically = true
                                        settings.mediaPlaybackRequiresUserGesture = false
                                        // 保留真实 Chromium 大版本与 Sec-CH-UA 一致，只移除 WebView 标记避免被风控脚本拦截
                                        settings.userAgentString = settings.userAgentString.replace("; wv", "")
                                        isFocusable = true
                                        isFocusableInTouchMode = true
                                        requestFocus()

                                        val cm = android.webkit.CookieManager.getInstance()
                                        cm.setAcceptCookie(true)
                                        cm.setAcceptThirdPartyCookies(this, true)
                                        if (fullLogin) {
                                            // 完整网页登录前先清理残留 Cookie，避免基线 unb 干扰完成检测
                                            cm.removeAllCookies(null)
                                            cm.flush()
                                        } else {
                                            // 预置会话 Cookie（保持服务端上下文，覆盖 www 与 login.m 域）
                                            state.tbWebviewCookies.forEach { (u, c) -> cm.setCookie(u, c) }
                                            cm.flush()
                                        }

                                        fun unbOf(ck: String): String? = Regex("(?:^|; )unb=([^;]*)").find(ck)?.groupValues?.get(1)
                                        val baseline = if (fullLogin) "" else (cm.getCookie("https://www.taobao.com/") ?: "")
                                        val baselineUnb = unbOf(baseline)
                                        PickupLog.d("TB", "riskcheck webview open: fullLogin=$fullLogin riskUrl=$riskUrl")
                                        PickupLog.d("TB", "riskcheck baseline cookie: unb=${baselineUnb ?: "-"} present=${baselineUnb != null}")
                                        var checkRuns = 0
                                        var pageLeftRisk = false
                                        var passed = false
                                        fun pass(why: String) {
                                            if (disposedRef.get() || passed) return
                                            passed = true
                                            handler.removeCallbacksAndMessages(null)
                                            val ck = cm.getCookie("https://www.taobao.com/") ?: ""
                                            PickupLog.d("TB", "riskcheck PASSED ($why) after $checkRuns polls: unb=${unbOf(ck) ?: "-"}")
                                            vm.tbRiskCheckPassed(ck)
                                        }
                                        val check = object : Runnable {
                                            override fun run() {
                                                if (disposedRef.get() || passed) return
                                                checkRuns++
                                                val ck = cm.getCookie("https://www.taobao.com/") ?: ""
                                                val unb = unbOf(ck)
                                                val hasCookie2 = Regex("(?:^|; )cookie2=").containsMatchIn(ck)
                                                if (hasCookie2 && !unb.isNullOrBlank() && unb != baselineUnb) {
                                                    pass("unb changed ${baselineUnb ?: "-"} -> $unb")
                                                    return
                                                }
                                                if (!fullLogin && pageLeftRisk) {
                                                    pass("page left risk domain")
                                                    return
                                                }
                                                if (checkRuns % 10 == 1) {
                                                    PickupLog.d("TB", "riskcheck waiting: poll#$checkRuns hasCookie2=$hasCookie2 unb=${unb ?: "-"} (baseline=${baselineUnb ?: "-"})")
                                                }
                                                handler.postDelayed(this, 1500)
                                            }
                                        }
                                        webChromeClient = object : android.webkit.WebChromeClient() {
                                            override fun onConsoleMessage(msg: android.webkit.ConsoleMessage): Boolean {
                                                val text = msg.message()
                                                if (msg.messageLevel() == android.webkit.ConsoleMessage.MessageLevel.ERROR ||
                                                    msg.messageLevel() == android.webkit.ConsoleMessage.MessageLevel.WARNING ||
                                                    text.contains("baxia", ignoreCase = true) ||
                                                    text.contains("[iv]", ignoreCase = true)
                                                ) {
                                                    PickupLog.w("TB", "riskcheck console[${msg.messageLevel()}] $text @${msg.sourceId()}:${msg.lineNumber()}")
                                                }
                                                return true
                                            }
                                        }
                                        webViewClient = object : android.webkit.WebViewClient() {
                                            override fun shouldOverrideUrlLoading(
                                                view: android.webkit.WebView,
                                                request: android.webkit.WebResourceRequest,
                                            ): Boolean {
                                                val scheme = request.url.scheme?.lowercase()
                                                if (scheme != "http" && scheme != "https") {
                                                    PickupLog.w("TB", "riskcheck block non-http scheme: ${request.url}")
                                                    return true
                                                }
                                                return false
                                            }

                                            override fun onReceivedError(
                                                view: android.webkit.WebView,
                                                request: android.webkit.WebResourceRequest,
                                                error: android.webkit.WebResourceError,
                                            ) {
                                                PickupLog.w("TB", "riskcheck error code=${error.errorCode} desc=${error.description} url=${request.url}")
                                            }

                                            override fun onReceivedHttpError(
                                                view: android.webkit.WebView,
                                                request: android.webkit.WebResourceRequest,
                                                errorResponse: android.webkit.WebResourceResponse,
                                            ) {
                                                PickupLog.w("TB", "riskcheck http=${errorResponse.statusCode} url=${request.url}")
                                            }

                                            override fun onPageFinished(view: android.webkit.WebView, url: String) {
                                                if (disposedRef.get() || passed) return
                                                PickupLog.d("TB", "riskcheck page finished: $url")
                                                // 防止每次重定向或子页面加载都额外派生新轮询链
                                                handler.removeCallbacks(check)
                                                if (fullLogin) {
                                                    val ck = cm.getCookie("https://www.taobao.com/") ?: ""
                                                    val unb = unbOf(ck)
                                                    val hasCookie2 = Regex("(?:^|; )cookie2=").containsMatchIn(ck)
                                                    if (hasCookie2 && !unb.isNullOrBlank()) {
                                                        pass("fullLogin page finished with cookie2/unb")
                                                    } else {
                                                        handler.postDelayed(check, 1200)
                                                    }
                                                } else if (url.contains("login.m.taobao.com") || url.contains("/iv/")) {
                                                    handler.postDelayed(check, 1500)
                                                } else {
                                                    pageLeftRisk = true
                                                    handler.postDelayed(check, 500)
                                                }
                                            }
                                        }
                                        loadUrl(riskUrl)
                                        handler.postDelayed(check, 3000)
                                    }
                                    riskWebViewRef.set(wv)
                                    wv
                                },
                                update = { riskWebViewRef.set(it) },
                            )
                        }
                    }
                }
                }
            }

            // 拼多多扫码登录弹窗（二维码展示 + 保存相册 + Text 二次验证原生输码）
            if (state.pddQrOpen) {
                PddQrLoginDialog(
                    state = state,
                    onVerifySms = vm::pddVerifySms,
                    onAnswerQuiz = vm::pddAnswerQuiz,
                    onDismiss = vm::dismissPddQr,
                )
            }

            // 拼多多二次验证：回到 App 内 WebView，但用 PC 桌面 Chrome UA（desktopUa）——
            // 老版本扫码登录页即此配置且正常渲染；移动 UA 下 PDD 风控做渲染层隐藏（白屏）。
            // Cookie 出现 PDDAccessToken 即自动落库；「收尾登录」按钮兜底。
            state.pddVerifyUrl?.let { url ->
                WebViewLoginDialog(
                    title = "拼多多 · 安全验证",
                    loginUrl = url,
                    checkSuccess = vm::pddDetectLogin,
                    onCredential = vm::onPddWebViewCredential,
                    onDismiss = vm::pddDismissVerifyUrl,
                    tip = null, // 动态显示页面提取的题目文字
                    desktopUa = true,
                    clearCookies = true,
                    actionLabel = "页面已提示通过？点此收尾登录",
                    onAction = vm::pddManualFinishVerify,
                )
            }
    }
}

/** 已登录平台在表单底部展示「登出该账号」 */
@Composable
private fun LogoutRow(ls: com.fengkao.timetable.data.pickup.model.PlatformLoginState?, onLogout: () -> Unit) {
    if (ls != null && (ls.loggedIn || ls.needRelogin)) {
        TextButton(onClick = onLogout) { Text("登出该账号") }
    }
}

/** data:image/png;base64 → Bitmap（如意邻里图形验证码显示用） */
private fun decodeDataUrlBitmap(dataUrl: String): android.graphics.Bitmap? = try {
    val bytes = Base64.decode(dataUrl.substringAfter("base64,", ""), Base64.DEFAULT)
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
} catch (_: Exception) {
    null
}

/** clickable 的简易别名（避免与 material3 语义冲突的私有扩展） */
private fun Modifier.androidClickable(onClick: () -> Unit): Modifier =
    this.clickable(onClick = onClick)
