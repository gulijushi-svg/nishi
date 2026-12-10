package com.fengkao.timetable.ui.pocket

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fengkao.timetable.data.pocket.PocketIdentity
import com.fengkao.timetable.ui.theme.CampusCard
import com.fengkao.timetable.ui.theme.CampusCardEdge
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkMid as ThemeInkMid

@Composable
fun PocketHomeCard(studentId: String, onClick: () -> Unit) {
    val model: PocketViewModel = viewModel()
    val state by model.state.collectAsStateWithLifecycle()
    LaunchedEffect(studentId) { model.bindStudent(studentId) }
    val subtitle = when {
        state.loggedIn -> {
            val who = state.realname.ifBlank { state.userName }.ifBlank { "已登录" }
            "$who · 活动、部落和消息"
        }
        studentId.isBlank() -> "郑州师范学院 · 进入后填写 PU 口袋账号和密码"
        else -> "郑州师范学院 · 学号已预填，账号可改，再输入密码"
    }
    Surface(
        onClick = onClick,
        color = CampusCard,
        shape = RoundedCornerShape(18.dp),
        border = BorderStroke(1.dp, CampusCardEdge),
        modifier = Modifier.fillMaxWidth().heightIn(min = 72.dp),
    ) {
        Row(
            Modifier.padding(horizontal = 14.dp, vertical = 14.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier.size(40.dp).background(BrandSoft, RoundedCornerShape(12.dp)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.AutoMirrored.Outlined.MenuBook, null, Modifier.size(22.dp), tint = OnBrandSoft)
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("PU 口袋", color = InkDark, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                Text(subtitle, color = ThemeInkMid, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, null, tint = ThemeInkMid)
        }
    }
}

@Composable
fun PocketScreen(
    studentId: String,
    onBack: () -> Unit,
    requestedActivityId: Long? = null,
    onActivityOpened: () -> Unit = {},
) {
    val model: PocketViewModel = viewModel()
    LaunchedEffect(studentId) { model.bindStudent(studentId) }
    PocketApp(pendingActivityId = requestedActivityId, onActivityOpened = onActivityOpened, onExit = onBack)
}

@Composable
fun PocketAccountPage(studentId: String) {
    val model: PocketViewModel = viewModel()
    val state by model.state.collectAsStateWithLifecycle()
    var password by rememberSaveable { mutableStateOf("") }
    var code by rememberSaveable { mutableStateOf("") }
    var showPassword by rememberSaveable { mutableStateOf(false) }
    var account by rememberSaveable { mutableStateOf(state.account.ifBlank { studentId }) }
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    var directOpenEnabled by remember { mutableStateOf(PocketLinkSettings.isDirectOpenEnabled(context)) }
    DisposableEffect(lifecycleOwner, context) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                directOpenEnabled = PocketLinkSettings.isDirectOpenEnabled(context)
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }
    LaunchedEffect(studentId) {
        model.bindStudent(studentId)
        if (account.isBlank() && studentId.isNotBlank()) account = studentId
    }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
            "学校固定为${PocketIdentity.SCHOOL_NAME}。账号默认预填教务学号，也可改成实际的 PU 口袋账号。",
            color = ThemeInkMid,
            fontSize = 13.sp,
            lineHeight = 18.sp,
        )
        if (state.loggedIn) {
            Text(
                state.realname.ifBlank { state.userName }.ifBlank { state.account },
                color = InkDark,
                fontSize = 16.sp,
                fontWeight = FontWeight.SemiBold,
            )
            Text("账号 ${state.account.ifBlank { studentId }}", color = ThemeInkMid, fontSize = 13.sp)
            OutlinedButton(onClick = model::logout, modifier = Modifier.fillMaxWidth()) { Text("退出 PU 口袋") }
        } else {
            OutlinedTextField(
                value = PocketIdentity.SCHOOL_NAME,
                onValueChange = {},
                enabled = false,
                label = { Text("学校") },
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = account,
                onValueChange = { account = it.trim() },
                enabled = !state.needsSms && !state.busy,
                label = { Text("账号") },
                placeholder = { Text("学号或手机号") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            if (state.needsSms) {
                Text(
                    "验证码将发到 ${maskPocketPhone(state.smsPhone)}",
                    color = ThemeInkMid,
                    fontSize = 13.sp,
                )
                OutlinedTextField(
                    value = code,
                    onValueChange = { code = it.filter(Char::isDigit).take(6) },
                    label = { Text("短信验证码") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = model::sendCode, enabled = !state.busy) { Text("发送验证码") }
                    Button(
                        onClick = { model.submitSms(code) },
                        enabled = !state.busy && code.length >= 4,
                    ) { Text("验证并登录") }
                }
                TextButton(
                    onClick = {
                        code = ""
                        model.cancelSms()
                    },
                    enabled = !state.busy,
                ) { Text("返回账号密码登录") }
            } else {
                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it },
                    label = { Text("密码") },
                    singleLine = true,
                    visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                    trailingIcon = {
                        TextButton(onClick = { showPassword = !showPassword }) {
                            Text(if (showPassword) "隐藏" else "显示")
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                )
                Button(
                    onClick = { model.login(account, password) },
                    enabled = !state.busy && account.isNotBlank() && password.isNotBlank(),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    if (state.busy) {
                        CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                    } else {
                        Text("登录")
                    }
                }
            }
        }
        state.message?.let { PocketNote(it, state.error, model::dismissMessage) }
        if (directOpenEnabled == false) {
            OutlinedButton(
                onClick = { PocketLinkSettings.openDefaultLinkSettings(context) },
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text("开启「点活动链接直接进泥石」")
            }
        }
    }
}

internal fun maskPocketPhone(phone: String): String =
    if (phone.length >= 7) phone.take(3) + "****" + phone.takeLast(4) else phone
