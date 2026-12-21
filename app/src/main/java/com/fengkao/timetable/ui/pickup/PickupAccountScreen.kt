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

/** 按入口预选当前快递平台。手机号和验证码仅在当前表单中保留。 */
@Composable
fun PickupAccountScreen(
    vm: PickupAccountViewModel = viewModel(factory = PickupVmFactories.mine()),
    initialPlatform: Platform = Platform.TAOBAO,
    onShowCainiao: (() -> Unit)? = null,
) {
    val state by vm.state.collectAsState()
    val context = LocalContext.current

    var expanded by androidx.compose.runtime.saveable.rememberSaveable(initialPlatform) { mutableStateOf(initialPlatform) }
    var sfPhone by remember(state.sfSavedMobile) { mutableStateOf(state.sfSmsSentTo.ifBlank { state.sfSavedMobile }) }
    var smsCode by remember(expanded, state.smsSentTo, state.sfSmsSentTo) { mutableStateOf("") }
    var sfToken by remember(expanded) { mutableStateOf("") }

    val captcha = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        val json = result.data?.getStringExtra(CaptchaActivity.RESULT_DATA)
        if (result.resultCode == android.app.Activity.RESULT_OK && json != null) {
            vm.sfOnCaptchaResult(json)
        } else {
            vm.sfDismissCaptcha()
        }
    }
    LaunchedEffect(state.message) {
        state.message?.let {
            Toast.makeText(context, it, Toast.LENGTH_SHORT).show()
            vm.consumeMessage()
        }
    }

    // 嵌入在主 App 的「校园服务账户 → 快递账号」（SettingsPage 已自带滚动与顶栏），此处直接输出内容列
    Column(
        Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
            val identityChoices = remember {
                com.fengkao.timetable.data.pickup.PickupGraph.appContextOrNull()?.let {
                    com.fengkao.timetable.data.pickup.PickupGraph.identityChoices
                }
            }
            var showIdentityChoice by remember { mutableStateOf(false) }
            if (identityChoices != null) {
                val identityChoice by identityChoices.choice.collectAsState()
                Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("身份码显示平台", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        Text(
                            "选择身份码页要显示的取件平台。至少保留 1 个，选择会保存在本机。",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            style = MaterialTheme.typography.bodyMedium,
                        )
                        TextButton(onClick = { showIdentityChoice = true }) {
                            val shown = identityChoice.normalized().orderedEnabled().joinToString("、") { it.label }
                            Text("当前显示：$shown", fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
                if (showIdentityChoice) {
                    IdentityChoiceDialog(
                        choice = identityChoice,
                        loginStates = state.loginStates,
                        onDismiss = { showIdentityChoice = false },
                        onToggle = { entry, enabled ->
                            val current = identityChoices.current()
                            if (!enabled && current.enabled.size <= 1) return@IdentityChoiceDialog
                            val nextEnabled = if (enabled) current.enabled + entry else current.enabled - entry
                            val nextDefault = current.defaultEntry?.takeIf { it in nextEnabled }
                                ?: IdentityEntry.entries.first { it in nextEnabled }
                            identityChoices.save(IdentityChoice(nextEnabled, nextDefault))
                        },
                    )
                }
            }
            // ===== 顶部：3 平台登录态总览（点击展开对应登录表单）=====
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                ID_CODE_PLATFORMS.forEach { p ->
                    val ls = state.loginStates[p]
                    val selected = expanded == p
                    val accent = PickupBrand.color(p)
                    val greenGlow = Color(0xFF34C759)
                    val cardShape = androidx.compose.foundation.shape.RoundedCornerShape(14.dp)
                    Card(
                        onClick = {
                            if (expanded != p && !state.busy) {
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
            // ===== 展开的平台登录表单 =====
            when (expanded) {
                Platform.TAOBAO -> TaobaoAccountPanel(state, vm, onShowCainiao)

                Platform.SF -> {
                    Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                        Column(Modifier.padding(16.dp)) {
                            Text("顺丰 · 短信验证码登录", style = MaterialTheme.typography.titleMedium)
                            Text(
                                "完成滑块验证后接收短信，可查看校园待取件和身份码。",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Spacer(Modifier.height(8.dp))
                            OutlinedTextField(
                                value = sfPhone,
                                enabled = !state.busy,
                                onValueChange = {
                                    sfPhone = it.filter { ch -> ch in '0'..'9' }
                                    smsCode = ""
                                },
                                keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
                                    keyboardType = androidx.compose.ui.text.input.KeyboardType.Phone,
                                ),
                                label = { Text("手机号") },
                                modifier = Modifier.fillMaxWidth(),
                                singleLine = true,
                            )
                            Spacer(Modifier.height(8.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                OutlinedTextField(
                                    value = smsCode,
                                    enabled = !state.busy,
                                    onValueChange = { smsCode = it.trim() },
                                    keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
                                        keyboardType = androidx.compose.ui.text.input.KeyboardType.NumberPassword,
                                    ),
                                    label = { Text("验证码") },
                                    modifier = Modifier.weight(1f),
                                    singleLine = true,
                                )
                                Button(
                                    onClick = { smsCode = ""; vm.sfStartCaptcha(sfPhone) },
                                    enabled = !state.busy,
                                ) { Text("获取验证码") }
                            }
                            Spacer(Modifier.height(8.dp))
                            Button(
                                onClick = { vm.loginSfSms(sfPhone, smsCode) },
                                enabled = state.canSubmitSms(expanded, sfPhone, smsCode),
                                modifier = Modifier.fillMaxWidth(),
                            ) { Text(if (state.busy) "处理中…" else "登录") }
                            Spacer(Modifier.height(4.dp))
                            var showSfPaste by remember { mutableStateOf(false) }
                            TextButton(onClick = { showSfPaste = !showSfPaste }) {
                                Text(if (showSfPaste) "收起粘贴登录" else "其他登录方式")
                            }
                            if (showSfPaste) {
                                OutlinedTextField(
                                    value = sfToken,
                                    onValueChange = { sfToken = it },
                                    label = { Text("YJY-Auth") },
                                    visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(),
                                    modifier = Modifier.fillMaxWidth(),
                                )
                                Spacer(Modifier.height(8.dp))
                                Button(
                                    onClick = { vm.loginSf(sfToken); sfToken = "" },
                                    enabled = !state.busy,
                                    modifier = Modifier.fillMaxWidth(),
                                ) { Text("保存") }
                            }
                            LogoutRow(state.loginStates[Platform.SF]) { vm.logout(Platform.SF); sfPhone = ""; smsCode = ""; sfToken = "" }
                        }
                    }
                    LaunchedEffect(state.sfGeetestOpen) {
                        if (state.sfGeetestOpen) {
                            vm.sfCaptchaLaunched()
                            captcha.launch(android.content.Intent(context, CaptchaActivity::class.java))
                        }
                    }
                }

                Platform.PDD -> {
                    Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                        Column(Modifier.padding(16.dp)) {
                            Text("拼多多（多多驿站）· 扫码登录", style = MaterialTheme.typography.titleMedium)
                            Text(
                                "在自己的另一台设备上展示二维码，用拼多多 App 扫码确认。请勿向他人发送登录二维码。",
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
            }

            if (state.loginStates.values.any { it.loggedIn || it.needRelogin }) OutlinedButton(
                onClick = { vm.refreshLoginStates(force = true) },
                modifier = Modifier.fillMaxWidth(),
            ) { Text("刷新登录状态") }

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
                                        .clickable(enabled = !state.busy) { vm.tbSelectAccount(acc.uniqId) }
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

            state.tbRiskUrl?.let { url ->
                WebViewLoginDialog(
                    platform = Platform.TAOBAO,
                    loginUrl = url,
                    state = state,
                    vm = vm,
                    onDismiss = vm::tbDismissRiskCheck,
                )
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

            state.pddVerifyUrl?.let { url ->
                WebViewLoginDialog(
                    platform = Platform.PDD,
                    loginUrl = url,
                    state = state,
                    vm = vm,
                    onDismiss = vm::pddDismissVerifyUrl,
                )
            }
    }
}

/** 已登录平台在表单底部展示「退出当前账号」 */
@Composable
private fun LogoutRow(ls: com.fengkao.timetable.data.pickup.model.PlatformLoginState?, onLogout: () -> Unit) {
    if (ls != null && (ls.loggedIn || ls.needRelogin)) {
        TextButton(onClick = onLogout) { Text("退出当前账号") }
    }
}

@Composable
private fun TaobaoAccountPanel(
    state: MineUiState,
    vm: PickupAccountViewModel,
    onShowCainiao: (() -> Unit)?,
) {
    var showStationWeb by remember { mutableStateOf(false) }
    val colors = MaterialTheme.colorScheme
    val account = state.loginStates[Platform.TAOBAO]
    val connected = account?.loggedIn == true && !account.needRelogin
    var useSms by remember(connected) { mutableStateOf(!connected && state.smsSentTo.isNotEmpty()) }
    var confirmLogout by remember(connected) { mutableStateOf(false) }
    val identity: IdCodeViewModel? = if (onShowCainiao != null && connected)
        viewModel<IdCodeViewModel>(factory = PickupVmFactories.identity()) else null
    val checkCode: (() -> Unit)? = if (identity != null && onShowCainiao != null) ({
        identity.openCainiao()
        onShowCainiao()
    }) else null
    if (showStationWeb) {
        StationWebDialog(
            account = vm.stationAccount.takeIf { connected },
            onClose = { showStationWeb = false },
            onCheck = if (identity != null && onShowCainiao != null) ({
                showStationWeb = false
                identity.returnFromStationWeb()
                onShowCainiao()
            }) else null,
        )
    }
    Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = colors.surface)) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("淘宝与菜鸟驿站", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            if (connected) {
                val suffix = state.tbMobileSuffix?.let { " · 登录手机尾号 $it" }.orEmpty()
                Text("淘宝已登录$suffix", color = colors.primary, style = MaterialTheme.typography.bodyMedium)
                Text(
                    "先查菜鸟出库码。需要开通或确认收件手机号时，可在泥石内使用官方网页。",
                    style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant,
                )
                if (checkCode != null) {
                    Button(
                        onClick = checkCode,
                        enabled = !state.busy, modifier = Modifier.fillMaxWidth(),
                    ) { Text("查看菜鸟出库码") }
                } else {
                    Text("返回「快递 → 身份码 → 菜鸟」即可查看出库码。", style = MaterialTheme.typography.bodySmall)
                }
                OutlinedButton(
                    onClick = { showStationWeb = true },
                    enabled = !state.busy, modifier = Modifier.fillMaxWidth(),
                ) { Text("在泥石内打开菜鸟网页") }
                if (onShowCainiao != null) {
                    Text(
                        "网页可能需要单独登录。请核对收件账号，已有出库码可直接出示。",
                        style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant,
                    )
                }
                HorizontalDivider()
                TextButton(onClick = vm::openTaobaoWebLogin, enabled = !state.busy) { Text("切换淘宝账号") }
            } else {
                Text(
                    if (account?.needRelogin == true) "淘宝登录已失效，请重新登录收件账号。"
                    else "先登录平时收件的淘宝账号，再查看菜鸟出库码。",
                    style = MaterialTheme.typography.bodyMedium,
                    color = if (account?.needRelogin == true) colors.error else colors.onSurfaceVariant,
                )
                Text(
                    "用热点时，一键登录可能显示开热点的号码。号码不对请在淘宝页面换一种方式登录。",
                    style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant,
                )
                Button(
                    onClick = { useSms = false; vm.openTaobaoWebLogin() },
                    enabled = !state.busy, modifier = Modifier.fillMaxWidth(),
                ) { Text("使用淘宝网页登录") }
            }
            if (state.tbChecking) Text("正在确认淘宝登录…", style = MaterialTheme.typography.bodySmall)
            state.tbError?.takeIf { !useSms || state.tbCheckOfficial }?.let { error ->
                Text(
                    if (connected) "切换未完成，已保留原账号。$error" else error,
                    style = MaterialTheme.typography.bodyMedium, color = colors.error,
                )
                if (!connected && state.tbCheckOfficial) {
                    OutlinedButton(onClick = { showStationWeb = true }) { Text("在泥石内打开菜鸟网页") }
                }
            }
            if (!connected) {
                var taobaoPhone by remember { mutableStateOf(state.smsSentTo) }
                var smsCode by remember(state.smsSentTo) { mutableStateOf("") }
                TextButton(onClick = { useSms = !useSms; smsCode = "" }, enabled = !state.busy) {
                    Text(if (useSms) "收起短信登录" else "使用短信验证码登录")
                }
                if (useSms) {
                    OutlinedTextField(
                        value = taobaoPhone,
                        enabled = !state.busy,
                        onValueChange = {
                            taobaoPhone = it.filter { ch -> ch in '0'..'9' }.take(16)
                            smsCode = ""
                        },
                        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
                            keyboardType = androidx.compose.ui.text.input.KeyboardType.Phone,
                        ),
                        label = { Text("手机号") },
                        modifier = Modifier.fillMaxWidth(),
                        singleLine = true,
                    )
                    state.taobaoSmsHint(taobaoPhone)?.let { hint ->
                        Text(
                            hint, style = MaterialTheme.typography.bodySmall,
                            color = if (state.smsSentTo == taobaoPhone) colors.onSurfaceVariant else colors.error,
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        OutlinedTextField(
                            value = smsCode,
                            enabled = !state.busy,
                            onValueChange = { smsCode = it.trim().take(12) },
                            isError = smsCode.isNotBlank() && !validTaobaoCode(smsCode),
                            supportingText = if (smsCode.isNotBlank() && !validTaobaoCode(smsCode)) {
                                { Text("请输入 4 位数字") }
                            } else null,
                            keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
                                keyboardType = androidx.compose.ui.text.input.KeyboardType.NumberPassword,
                            ),
                            visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(),
                            label = { Text("4 位验证码") },
                            modifier = Modifier.weight(1f),
                            singleLine = true,
                        )
                        Button(
                            onClick = { smsCode = ""; vm.sendTaobaoSms(taobaoPhone) },
                            enabled = !state.busy,
                        ) { Text("获取验证码") }
                    }
                    state.tbError?.takeUnless { state.tbCheckOfficial }?.let { error ->
                        Text(error, style = MaterialTheme.typography.bodyMedium, color = colors.error)
                    }
                    Button(
                        onClick = {
                            vm.loginTaobao(taobaoPhone, smsCode)
                            smsCode = ""
                        },
                        enabled = state.canSubmitSms(Platform.TAOBAO, taobaoPhone, smsCode),
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text(if (state.busy) "处理中…" else "短信登录") }
                }
            }
            if (connected || account?.needRelogin == true) {
                TextButton(onClick = { confirmLogout = true }, enabled = !state.busy) {
                    Text("退出当前账号", color = colors.error)
                }
            }
        }
    }
    if (confirmLogout) {
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { confirmLogout = false },
            title = { Text("退出淘宝账号？") },
            text = { Text("淘宝和菜鸟共用这份登录。退出后需要重新登录，不会解除菜鸟官方绑定。") },
            confirmButton = { TextButton(onClick = {
                confirmLogout = false
                vm.logout(Platform.TAOBAO)
            }) { Text("确认退出") } },
            dismissButton = { TextButton(onClick = { confirmLogout = false }) { Text("取消") } },
        )
    }
}
