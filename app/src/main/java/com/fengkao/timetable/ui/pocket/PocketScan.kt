package com.fengkao.timetable.ui.pocket

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fengkao.timetable.R
import com.fengkao.timetable.data.pocket.PocketLinks
import com.fengkao.timetable.data.pocket.PocketQr
import com.fengkao.timetable.data.pocket.parsePocketQr
import com.fengkao.timetable.data.pocket.qrFresh
import io.github.g00fy2.quickie.QRResult
import io.github.g00fy2.quickie.ScanCustomCode
import io.github.g00fy2.quickie.config.BarcodeFormat
import io.github.g00fy2.quickie.config.ScannerConfig

@Composable
fun StaffScanPage(
    state: PocketUiState,
    model: PocketViewModel,
    onOpenActivity: (Long) -> Unit,
    onOpenWeb: (String, String) -> Unit,
) {
    val context = LocalContext.current
    var scanned by remember { mutableStateOf<PocketQr?>(null) }
    var signOut by remember { mutableStateOf(false) }
    var chosen by remember { mutableStateOf<Long?>(null) }
    var status by remember { mutableStateOf("扫同学的 PU 口袋二维码，签到员可以帮对方签到或签退。") }
    var statusError by remember { mutableStateOf(false) }
    var lastSignedKey by remember { mutableStateOf("") }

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
                if (raw.isNullOrBlank()) {
                    status = "没有识别到内容"
                    statusError = true
                } else {
                    scanned = parsePocketQr(raw)
                    status = "已识别二维码"
                    statusError = false
                }
            }
            QRResult.QRUserCanceled -> Unit
            QRResult.QRMissingPermission -> {
                status = "没有相机权限"
                statusError = true
            }
            is QRResult.QRError -> {
                status = "扫码失败，请靠近一些再试"
                statusError = true
            }
        }
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) {
            scanner.launch(config)
        } else {
            status = "没有相机权限"
            statusError = true
        }
    }
    LaunchedEffect(Unit) { model.loadCanSign() }
    LaunchedEffect(state.scanEvents) {
        if (chosen == null || state.scanEvents.none { it.id == chosen }) {
            chosen = state.scanEvents.firstOrNull()?.id
        }
    }

    fun openScanner() {
        if (context.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            scanner.launch(config)
        } else {
            permission.launch(Manifest.permission.CAMERA)
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .navigationBarsPadding()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(status, color = if (statusError) MaterialTheme.colorScheme.error else InkMid, fontSize = 14.sp, lineHeight = 20.sp)
        Button(
            onClick = { openScanner() },
            enabled = !state.scanSubmitting,
            modifier = Modifier.fillMaxWidth(),
        ) { Text(if (scanned == null) "开始扫码" else "再扫一次") }

        state.scanError?.let { errorText ->
            PocketNote(
                message = errorText,
                error = true,
                onDismiss = model::dismissScanError,
                actionLabel = "重试",
                onAction = model::loadCanSign,
            )
        }

        val code = scanned
        if (code != null) {
            Surface(
                color = CardBg,
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(0.5.dp, CardBorder),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(code.raw, color = InkGray, fontSize = 12.sp)
                    if (code.kind == "user") {
                        Text(
                            "${code.name.ifBlank { "同学" }} · UID ${code.uid}",
                            color = Ink,
                            fontSize = 16.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        when {
                            state.scanLoading -> CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                            state.scanEvents.isEmpty() -> Text("当前账号没有可代签的活动。", color = InkMid, fontSize = 13.sp)
                            else -> {
                                state.scanEvents.forEach { event ->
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
                                            statusError = true
                                            return@Button
                                        }
                                        val signKey = "$id:${code.uid}:$signOut"
                                        if (lastSignedKey == signKey) {
                                            status = "这位同学当前环节刚刚已经提交过"
                                            statusError = false
                                            return@Button
                                        }
                                        status = "正在提交…"
                                        statusError = false
                                        model.submitScanSign(id, code.uid, signOut) { ok, message ->
                                            if (ok) lastSignedKey = signKey
                                            status = message
                                            statusError = !ok
                                        }
                                    },
                                    enabled = !state.scanSubmitting && chosen != null && code.uid.isNotBlank(),
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    if (state.scanSubmitting) {
                                        CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                                    } else {
                                        Text(if (signOut) "确认签退" else "确认签到")
                                    }
                                }
                            }
                        }
                    }
                    if (code.opensActivity) {
                        code.activityId?.let { id ->
                            OutlinedButton(onClick = { onOpenActivity(id) }, modifier = Modifier.fillMaxWidth()) { Text("打开活动") }
                        }
                    }
                    if (code.kind == "url") {
                        val trusted = PocketLinks.isTrustedWebUrl(code.url)
                        OutlinedButton(
                            onClick = { onOpenWeb(code.url, if (trusted) "PU 口袋网页" else "外部网页") },
                            modifier = Modifier.fillMaxWidth(),
                        ) { Text(if (trusted) "在应用内打开" else "在浏览器中打开") }
                    }
                }
            }
        }
    }
}
