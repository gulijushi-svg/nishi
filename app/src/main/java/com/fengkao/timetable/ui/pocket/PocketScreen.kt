package com.fengkao.timetable.ui.pocket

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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fengkao.timetable.data.pocket.PocketIdentity
import com.fengkao.timetable.ui.theme.BrandGreenSoft
import com.fengkao.timetable.ui.theme.CampusCard
import com.fengkao.timetable.ui.theme.CampusCardEdge
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkMid
import androidx.compose.foundation.BorderStroke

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
        else -> "郑州师范学院 · 学号已准备好，只需密码"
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
                Modifier.size(40.dp).background(BrandGreenSoft, RoundedCornerShape(12.dp)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.AutoMirrored.Outlined.MenuBook, null, Modifier.size(22.dp), tint = MaterialTheme.colorScheme.onPrimaryContainer)
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("PU 口袋", color = InkDark, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                Text(subtitle, color = InkMid, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, null, tint = InkMid)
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
    var account by rememberSaveable(studentId) { mutableStateOf(studentId) }
    LaunchedEffect(studentId) { model.bindStudent(studentId) }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("学校固定为${PocketIdentity.SCHOOL_NAME}。账号默认是教务学号，可以改成实际的 PU 口袋账号。", color = InkMid, fontSize = 13.sp, lineHeight = 18.sp)
        if (state.loggedIn) {
            Text(state.realname.ifBlank { state.userName }.ifBlank { state.account }, color = InkDark, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
            Text("账号 ${state.account.ifBlank { studentId }}", color = InkMid, fontSize = 13.sp)
            OutlinedButton(onClick = model::logout, modifier = Modifier.fillMaxWidth()) { Text("退出 PU 口袋") }
        } else {
            OutlinedTextField(value = PocketIdentity.SCHOOL_NAME, onValueChange = {}, enabled = false, label = { Text("学校") }, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(value = account, onValueChange = { account = it.trim() }, label = { Text("账号") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(
                value = password,
                onValueChange = { password = it },
                label = { Text("密码") },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                modifier = Modifier.fillMaxWidth(),
            )
            Button(
                onClick = { model.login(account, password) },
                enabled = !state.busy && account.isNotBlank() && password.isNotBlank(),
                modifier = Modifier.fillMaxWidth(),
            ) { Text("登录") }
        }
        state.message?.let { PocketNote(it, state.error, model::dismissMessage) }
    }
}
