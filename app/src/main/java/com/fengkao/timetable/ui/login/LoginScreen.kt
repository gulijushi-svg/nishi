package com.fengkao.timetable.ui.login

import android.app.Activity
import android.content.Intent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fengkao.timetable.ui.MainViewModel
import com.fengkao.timetable.ui.theme.BrandGreen
import com.fengkao.timetable.ui.theme.BrandGreenSoft
import com.fengkao.timetable.ui.theme.BrandInk
import com.fengkao.timetable.ui.theme.CardWhite
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkGray
import com.fengkao.timetable.ui.theme.InkMid
import com.fengkao.timetable.ui.welcome.learningSessionReady
import com.fengkao.timetable.ui.xuexitong.XuexitongLogin
import com.fengkao.timetable.ui.xuexitong.XuexitongViewModel

@Composable
fun LoginScreen(viewModel: MainViewModel) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val xuexitongModel: XuexitongViewModel = viewModel()
    val xuexitong by xuexitongModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val webImportLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK) viewModel.reloadAfterWebImport()
    }
    val learningReady = learningSessionReady(xuexitong.loggedIn, xuexitong.sessionExpired)
    LaunchedEffect(learningReady) {
        if (learningReady && !state.loginBusy && !state.syncing && state.schedule?.courses.isNullOrEmpty() != false) {
            viewModel.importXuexitongSchedule()
        }
    }

    Box(
        Modifier.fillMaxSize().background(com.fengkao.timetable.ui.theme.SageBg)
    ) {
        Column(
            Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 26.dp)
        ) {
            Spacer(Modifier.height(52.dp))
            Box(
                Modifier.size(64.dp).clip(CircleShape).background(BrandGreenSoft),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Outlined.CalendarMonth, null, tint = BrandInk, modifier = Modifier.size(30.dp))
            }
            Spacer(Modifier.height(14.dp))
            Text("泥石", fontSize = 28.sp, fontWeight = FontWeight.Bold, color = InkDark)
            Text("登录郑州师范学院教务系统，自动同步课表和成绩", fontSize = 13.sp, color = InkMid)
            Spacer(Modifier.height(22.dp))

            AcademicLoginForm(viewModel)

            Spacer(Modifier.height(14.dp))
            OutlinedButton(
                onClick = { webImportLauncher.launch(Intent(context, ScheduleWebImportActivity::class.java)) },
                enabled = !state.loginBusy && !state.syncing,
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                shape = RoundedCornerShape(16.dp),
            ) {
                Text("使用教务网页登录导入", color = BrandInk, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            }

            Spacer(Modifier.height(18.dp))
            Text("其他登录方式", color = InkGray, fontSize = 12.sp, modifier = Modifier.align(Alignment.CenterHorizontally))
            Spacer(Modifier.height(8.dp))
            XuexitongLogin(
                state = xuexitong,
                model = xuexitongModel,
                showHeading = false,
                submitLabel = "使用学习通登录",
            )
            xuexitong.message?.let {
                Spacer(Modifier.height(6.dp))
                Text(
                    it,
                    color = if (xuexitong.error) MaterialTheme.colorScheme.error else InkMid,
                    fontSize = 12.sp,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth(),
                )
            }

            state.syncMessage?.takeUnless { it == state.loginError }?.let {
                Spacer(Modifier.height(6.dp))
                Text(it, color = InkGray, fontSize = 11.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
            }
            TextButton(onClick = { viewModel.reopenWelcome() }, enabled = !state.loginBusy,
                modifier = Modifier.align(Alignment.CenterHorizontally)) {
                Text("欢迎与初次设置", fontSize = 12.sp, color = InkMid)
            }
        }
    }
}

@Composable
internal fun AcademicLoginForm(
    viewModel: MainViewModel,
    submitLabel: String = "登录并导入课表与成绩",
    showError: Boolean = true,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    var account by rememberSaveable { mutableStateOf(state.settings.account) }
    // Keep the password in this form, never in the Activity saved-state bundle.
    var password by remember { mutableStateOf("") }
    var savePassword by rememberSaveable { mutableStateOf(state.settings.rememberPassword) }
    var showPassword by remember { mutableStateOf(false) }
    val focus = LocalFocusManager.current
    val busy = state.loginBusy || state.firstFetchActive || state.syncing
    val canSubmit = !busy && account.isNotBlank() && password.isNotBlank()
    fun submit() {
        if (!canSubmit) return
        showPassword = false
        focus.clearFocus()
        viewModel.login(account.trim(), password, state.settings.baseUrl, savePassword)
    }

    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(CardWhite).padding(20.dp),
    ) {
        Text("教务账号登录", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = InkDark)
        Spacer(Modifier.height(14.dp))
        OutlinedTextField(
            value = account,
            enabled = !busy,
            onValueChange = { account = it },
            label = { Text("学号") },
            placeholder = { Text("请输入学号", color = InkGray) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword, imeAction = ImeAction.Next),
            // 让系统密码管理器/自动填充识别学号与密码字段
            modifier = Modifier.fillMaxWidth().semantics { contentType = ContentType.Username },
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = password,
            enabled = !busy,
            onValueChange = { password = it },
            label = { Text("密码") },
            placeholder = { Text("请输入密码", color = InkGray) },
            singleLine = true,
            visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { submit() }),
            trailingIcon = {
                // IconButton 提供 48dp 触控热区（原来只有 20dp），并按状态播报“显示/隐藏密码”
                IconButton(enabled = !busy, onClick = { showPassword = !showPassword }) {
                    Icon(
                        if (showPassword) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                        if (showPassword) "隐藏密码" else "显示密码",
                        tint = InkGray,
                        modifier = Modifier.size(20.dp),
                    )
                }
            },
            modifier = Modifier.fillMaxWidth().semantics { contentType = ContentType.Password },
        )
        Row(
            verticalAlignment = Alignment.CenterVertically,
            // 整行作为一个复选框：读屏只播报一次，点文字也能切换
            modifier = Modifier.fillMaxWidth()
                .toggleable(value = savePassword, enabled = !busy, role = Role.Checkbox,
                    onValueChange = { savePassword = it })
                .heightIn(min = 48.dp),
        ) {
            Checkbox(
                checked = savePassword,
                enabled = !busy,
                onCheckedChange = null,
                colors = CheckboxDefaults.colors(checkedColor = BrandInk),
            )
            Text("在本机记住密码", fontSize = 13.sp, color = InkMid, modifier = Modifier.padding(start = 8.dp))
        }
        Spacer(Modifier.height(8.dp))
        Button(
            onClick = ::submit,
            enabled = canSubmit,
            shape = RoundedCornerShape(24.dp),
            // 禁用态保留品牌色的淡化版本：原来默认的灰底在卡片上几乎看不出是按钮
            colors = ButtonDefaults.buttonColors(
                containerColor = BrandGreen,
                contentColor = Color.White,
                disabledContainerColor = BrandGreen.copy(alpha = 0.38f),
                disabledContentColor = Color.White.copy(alpha = 0.9f),
            ),
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
        ) {
            if (busy) {
                CircularProgressIndicator(Modifier.size(20.dp), color = Color.White, strokeWidth = 2.dp)
                Text(if (state.syncing) "正在同步课表…" else "正在登录并同步…",
                    modifier = Modifier.padding(start = 8.dp), fontSize = 14.sp)
            } else {
                Text(submitLabel, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            }
        }
        val failure = state.loginError ?: state.fetchLogs.lastOrNull()?.takeIf { state.firstFetchFailed }
        if (showError && !busy && failure != null) {
            Spacer(Modifier.height(8.dp))
            Text(failure, color = MaterialTheme.colorScheme.error, fontSize = 13.sp, lineHeight = 19.sp,
                modifier = Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite })
        }
        Text(if (savePassword) "密码加密保存在本机。自动更新需在“同步与数据”中开启。"
            else "密码仅用于本次登录，不会保存。后台自动更新需要记住密码。",
            color = InkMid, fontSize = 12.sp, lineHeight = 18.sp, modifier = Modifier.padding(top = 10.dp))
    }
}
