package com.fengkao.timetable.ui.pocket

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fengkao.timetable.R
import com.fengkao.timetable.TimetableApp
import com.fengkao.timetable.data.pocket.PocketActivity
import com.fengkao.timetable.data.pocket.PocketException
import com.fengkao.timetable.data.pocket.PocketQr
import com.fengkao.timetable.data.pocket.parsePocketQr
import com.fengkao.timetable.data.pocket.qrFresh
import io.github.g00fy2.quickie.QRResult
import io.github.g00fy2.quickie.ScanCustomCode
import io.github.g00fy2.quickie.config.BarcodeFormat
import io.github.g00fy2.quickie.config.ScannerConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun StaffScanPage(onOpenActivity: (Long) -> Unit, onOpenWeb: (String, String) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val repo = (context.applicationContext as TimetableApp).container.pocket
    var events by remember { mutableStateOf<List<PocketActivity>>(emptyList()) }
    var scanned by remember { mutableStateOf<PocketQr?>(null) }
    var signOut by remember { mutableStateOf(false) }
    var chosen by remember { mutableStateOf<Long?>(null) }
    var status by remember { mutableStateOf("扫同学的 PU 口袋二维码，签到员可以帮对方签到或签退。") }
    var lastUid by remember { mutableStateOf("") }
    val config = remember {
        ScannerConfig.build {
            setBarcodeFormats(listOf(BarcodeFormat.QR_CODE))
            setOverlayStringRes(R.string.pocket_scan_prompt)
            setHapticSuccessFeedback(true)
            setShowTorchToggle(true)
            setShowCloseButton(true)
            setKeepScreenOn(true)
        }
    }
    val scanner = rememberLauncherForActivityResult(ScanCustomCode()) { result ->
        when (result) {
            is QRResult.QRSuccess -> {
                val raw = result.content.rawValue
                if (raw.isNullOrBlank()) status = "没有识别到内容"
                else {
                    scanned = parsePocketQr(raw)
                    status = "已识别"
                }
            }
            QRResult.QRUserCanceled -> Unit
            QRResult.QRMissingPermission -> status = "没有相机权限"
            is QRResult.QRError -> status = "扫码失败，请靠近一些再试"
        }
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) scanner.launch(config) else status = "没有相机权限"
    }
    LaunchedEffect(Unit) {
        events = withContext(Dispatchers.IO) { runCatching { repo.canSign() }.getOrDefault(emptyList()) }
        chosen = events.firstOrNull()?.id
    }
    fun openScanner() {
        if (context.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) scanner.launch(config)
        else permission.launch(Manifest.permission.CAMERA)
    }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(status, color = InkMid, fontSize = 14.sp, lineHeight = 20.sp)
        Button(onClick = { openScanner() }, modifier = Modifier.fillMaxWidth()) { Text(if (scanned == null) "开始扫码" else "再扫一次") }
        val code = scanned
        if (code != null) {
            Text(code.raw, color = Ink, fontSize = 13.sp)
            if (code.kind == "user") {
                Text("${code.name.ifBlank { "同学" }} · UID ${code.uid}", color = Ink, fontSize = 15.sp)
                if (events.isEmpty()) {
                    Text("当前账号没有可代签的活动。", color = InkMid, fontSize = 13.sp)
                } else {
                    events.forEach { event ->
                        FilterChip(selected = chosen == event.id, onClick = { chosen = event.id }, label = { Text(event.name) })
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(selected = !signOut, onClick = { signOut = false }, label = { Text("签到") })
                        FilterChip(selected = signOut, onClick = { signOut = true }, label = { Text("签退") })
                    }
                    Button(
                        onClick = {
                            val id = chosen ?: return@Button
                            if (!qrFresh(code.timestamp, System.currentTimeMillis() / 1000, 30)) {
                                status = "二维码已超过 30 秒，请让同学刷新后再扫"
                                return@Button
                            }
                            if (lastUid == code.uid) {
                                status = "这位同学刚刚已经处理过"
                                return@Button
                            }
                            status = "正在提交"
                            scope.launch {
                                val message = withContext(Dispatchers.IO) {
                                    try {
                                        repo.scanSign(id, code.uid, signOut)
                                    } catch (error: PocketException) {
                                        error.message ?: "签到失败"
                                    }
                                }
                                lastUid = code.uid
                                status = message
                            }
                        },
                        enabled = chosen != null && code.uid.isNotBlank(),
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text(if (signOut) "确认签退" else "确认签到") }
                }
            }
            code.activityId?.takeIf { code.kind == "activity" }?.let { id ->
                OutlinedButton(onClick = { onOpenActivity(id) }, modifier = Modifier.fillMaxWidth()) { Text("打开活动") }
            }
            if (code.kind == "url") {
                OutlinedButton(onClick = { onOpenWeb(code.url, "网页") }, modifier = Modifier.fillMaxWidth()) { Text("打开网页") }
            }
        }
    }
}
