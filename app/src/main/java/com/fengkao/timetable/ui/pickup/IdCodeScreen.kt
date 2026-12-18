package com.fengkao.timetable.ui.pickup

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.ui.theme.bottomBarClearance

@Composable
fun ExpressHub(
    embedded: Boolean = false,
    onOpenAccounts: (() -> Unit)? = null,
) {
    var page by rememberSaveable { mutableIntStateOf(0) }
    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = if (embedded) 16.dp else 20.dp, vertical = 8.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f))
                .padding(3.dp),
        ) {
            listOf("快递", "身份码").forEachIndexed { index, label ->
                val selected = page == index
                Text(
                    label,
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(9.dp))
                        .background(if (selected) MaterialTheme.colorScheme.surface else Color.Transparent)
                        .clickable { page = index }
                        .padding(vertical = 8.dp),
                    textAlign = TextAlign.Center,
                    fontSize = 14.sp,
                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal,
                    color = if (selected) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        Box(Modifier.weight(1f)) {
            if (page == 0) ExpressScreen(embedded = embedded, onOpenAccounts = onOpenAccounts)
            else IdCodeScreen(embedded = embedded, onOpenAccounts = onOpenAccounts)
        }
    }
}

@Composable
fun IdCodeScreen(
    vm: IdCodeViewModel = viewModel(factory = PickupVmFactories.identity()),
    embedded: Boolean = false,
    onOpenAccounts: (() -> Unit)? = null,
) {
    val state by vm.state.collectAsState()
    val countdown by vm.countdown.collectAsState()
    var fullscreen by remember { mutableStateOf(false) }
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) vm.refreshAll()
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }
    if (state.needCainiaoActivate) {
        AlertDialog(
            onDismissRequest = vm::dismissCainiaoActivate,
            title = { Text("需要激活菜鸟驿站") },
            text = { Text("淘宝账号在菜鸟驿站还没有档案。请先在手机淘宝打开一次菜鸟驿站，再回到这里刷新身份码。") },
            confirmButton = { TextButton(onClick = vm::dismissCainiaoActivate) { Text("知道了") } },
        )
    }
    Column(
        Modifier
            .fillMaxSize()
            .padding(horizontal = if (embedded) 16.dp else 20.dp)
            .padding(bottom = if (embedded) bottomBarClearance() else 24.dp),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                "到站出示条码",
                modifier = Modifier.weight(1f),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                fontSize = 13.sp,
            )
            if (onOpenAccounts != null) {
                TextButton(onClick = onOpenAccounts) { Text("账号", fontWeight = FontWeight.SemiBold) }
            }
        }
        Row(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f))
                .padding(3.dp),
            horizontalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            for (platform in ID_CODE_PLATFORMS) {
                val selected = platform == state.selected
                Text(
                    platform.label,
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(9.dp))
                        .background(if (selected) MaterialTheme.colorScheme.surface else Color.Transparent)
                        .clickable { vm.select(platform) }
                        .padding(vertical = 8.dp),
                    textAlign = TextAlign.Center,
                    fontSize = 13.sp,
                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal,
                    color = if (selected) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        Spacer(Modifier.height(12.dp))
        val code = state.codes[state.selected]
        val loggedIn = state.loggedIn[state.selected] == true
        if (code == null) {
            Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                Column(Modifier.padding(20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        when {
                            state.loading -> "正在获取身份码"
                            !loggedIn -> "登录${state.selected.label}后可以出示身份码"
                            else -> state.errors[state.selected] ?: "暂时没有身份码"
                        },
                        color = MaterialTheme.colorScheme.onSurface,
                        textAlign = TextAlign.Center,
                    )
                    if (!loggedIn && onOpenAccounts != null) {
                        Spacer(Modifier.height(8.dp))
                        TextButton(onClick = onOpenAccounts) { Text("登录快递账号") }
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
                    Text(state.selected.label, fontWeight = FontWeight.Bold, color = Color(0xFF1A1B23), fontSize = 15.sp)
                    Spacer(Modifier.height(12.dp))
                    BarcodeImage(
                        content = code.content,
                        modifier = Modifier.fillMaxWidth().aspectRatio(10f / 3f),
                        contentDescription = "${state.selected.label}身份码",
                    )
                    Spacer(Modifier.height(12.dp))
                    Text(
                        code.content,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        fontSize = 18.sp,
                        letterSpacing = 1.sp,
                        color = Color(0xFF1A1B23),
                        textAlign = TextAlign.Center,
                    )
                    if (countdown != null) {
                        Spacer(Modifier.height(8.dp))
                        Text(formatRemain(countdown), fontSize = 12.sp, color = Color(0xFF46464F))
                    }
                    Spacer(Modifier.height(4.dp))
                    Text("点按条码全屏出示", fontSize = 12.sp, color = Color(0xFF46464F))
                }
            }
            state.errors[state.selected]?.let {
                Spacer(Modifier.height(8.dp))
                Text(it, fontSize = 12.sp, color = MaterialTheme.colorScheme.error)
            }
        }
        Spacer(Modifier.height(12.dp))
        Button(onClick = { vm.refreshAll(force = true) }, enabled = !state.loading, modifier = Modifier.fillMaxWidth()) {
            if (state.loading) {
                CircularProgressIndicator(Modifier.height(18.dp), strokeWidth = 2.dp)
            } else {
                Icon(Icons.Filled.Refresh, null)
                Spacer(Modifier.padding(3.dp))
                Text("刷新身份码")
            }
        }
    }
    if (fullscreen) {
        val shown = state.codes[state.selected]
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
        Dialog(onDismissRequest = { fullscreen = false }, properties = DialogProperties(usePlatformDefaultWidth = false)) {
            Column(
                Modifier.fillMaxSize().background(Color.White).clickable { fullscreen = false }.padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Text(state.selected.label, fontWeight = FontWeight.Bold, fontSize = 18.sp, color = Color.Black)
                if (shown != null) {
                    Spacer(Modifier.height(16.dp))
                    BarcodeImage(
                        content = shown.content,
                        modifier = Modifier.fillMaxWidth().aspectRatio(10f / 3f),
                        width = 1400,
                        height = 420,
                        contentDescription = "身份码全屏条码",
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
    return "约 %d:%02d 后刷新".format(m, s)
}

private fun android.content.Context.findActivity(): android.app.Activity? {
    var current = this
    while (current is android.content.ContextWrapper) {
        if (current is android.app.Activity) return current
        current = current.baseContext
    }
    return null
}
