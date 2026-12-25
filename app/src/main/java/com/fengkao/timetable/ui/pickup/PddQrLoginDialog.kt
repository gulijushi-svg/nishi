package com.fengkao.timetable.ui.pickup

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import android.widget.Toast
import androidx.core.content.FileProvider
import java.io.File
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * 拼多多扫码登录弹窗（2026-09-29 去短信登录，扫码不踢 App 下线）：
 * - 展示 AUTH_LOGIN 二维码（VM 3s 轮询，过期自动重刷），「保存图片」→ 拼多多 App 扫一扫相册识别；
 * - 扫码确认后若触发 54002 二次验证：Text(短信码) 原生输码框直调协议（不展示官方页）；
 * - 其他验证类型由 VM 转 WebView 官方验证页（pddVerifyUrl），本弹窗自动关闭。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PddQrLoginDialog(
    state: com.fengkao.timetable.ui.pickup.MineUiState,
    onVerifySms: (String) -> Unit,
    onAnswerQuiz: (List<String>) -> Unit = {},
    onDismiss: () -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var smsCode by remember { mutableStateOf("") }

    // 二维码内容 → Bitmap（zxing core，与身份码条码渲染同库）
    val qrBitmap by androidx.compose.runtime.key(state.pddQrContent) {
        androidx.compose.runtime.produceState<Bitmap?>(null) {
            val content = state.pddQrContent ?: return@produceState
            value = withContext(Dispatchers.Default) {
                try {
                    val size = 560
                    val matrix = QRCodeWriter().encode(
                        content, BarcodeFormat.QR_CODE, size, size,
                        mapOf(EncodeHintType.MARGIN to 2),
                    )
                    matrix.toBitmap()
                } catch (e: Exception) {
                    null
                }
            }
        }
    }

    val saveImage = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("image/png")) { uri ->
        val image = qrBitmap
        if (uri != null && image != null) scope.launch {
            val saved = saveQrImage(context, image, uri)
            Toast.makeText(context, if (saved) "已保存登录码，使用后请删除" else "保存图片失败", Toast.LENGTH_SHORT).show()
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss, sheetState = sheetState,
        properties = androidx.compose.material3.ModalBottomSheetProperties(
            securePolicy = androidx.compose.ui.window.SecureFlagPolicy.SecureOn,
        ),
    ) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("拼多多 · 扫码登录", style = MaterialTheme.typography.titleMedium)
                TextButton(onClick = onDismiss) { Text("关闭") }
            }
            Text(
                state.pddQrHint ?: "",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(12.dp))
            // 进入二次验证（短信/答题）后不再显示登录二维码，聚焦验证操作
            if (!state.pddSmsVerifySent && state.pddQuiz == null && state.pddQrContent != null) {
                qrBitmap?.let { bmp ->
                    val qrImage = remember(bmp) { bmp.asImageBitmap() }
                    Image(
                        bitmap = qrImage,
                        contentDescription = "登录二维码",
                        modifier = Modifier.size(240.dp).background(androidx.compose.ui.graphics.Color.White),
                        contentScale = ContentScale.Fit,
                        filterQuality = androidx.compose.ui.graphics.FilterQuality.None,
                    )
                    Spacer(Modifier.height(12.dp))
                    Text("仅限本人扫码，请勿转发给他人。请选择本机保存，使用后请删除登录码。", style = MaterialTheme.typography.bodySmall)
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Button(
                            onClick = {
                                scope.launch {
                                    val ok = shareQrImage(context, bmp)
                                    if (!ok) {
                                        Toast.makeText(context, "分享失败，请改用保存图片", Toast.LENGTH_SHORT).show()
                                    }
                                }
                            },
                            modifier = Modifier.weight(1f),
                        ) { Text("分享二维码") }
                        androidx.compose.material3.OutlinedButton(
                            onClick = {
                                try {
                                    saveImage.launch("pdd_login_QR.png")
                                } catch (_: android.content.ActivityNotFoundException) {
                                    Toast.makeText(context, "本机没有可用的文件管理器", Toast.LENGTH_SHORT).show()
                                }
                            },
                            modifier = Modifier.weight(1f),
                        ) { Text("保存图片") }
                    }
                } ?: run {
                    Text("正在生成二维码…", style = MaterialTheme.typography.bodyMedium)
                }
            }

            // 二次验证为短信码：原生输码（协议直调，不展示官方页面）
            if (state.pddSmsVerifySent) {
                Spacer(Modifier.height(16.dp))
                OutlinedTextField(
                    value = smsCode,
                    onValueChange = { smsCode = it.take(6) },
                    label = { Text("短信验证码") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                )
                Spacer(Modifier.height(8.dp))
                Button(
                    onClick = { onVerifySms(smsCode) },
                    enabled = smsCode.isNotBlank() && !state.busy,
                    modifier = Modifier.fillMaxWidth(),
                ) { Text("验证并登录") }
            }

            // type=101 知识验证：原生选择题（challenge_captcha/challenge_verify，2026-10-21 实测协议）
            state.pddQuiz?.let { q ->
                val multi = q.correctAnswerCnt > 1
                var single by remember(q.questionId) { mutableStateOf<String?>(null) }
                var multiSet by remember(q.questionId) { mutableStateOf(setOf<String>()) }
                Spacer(Modifier.height(16.dp))
                Text(
                    q.desc.ifBlank { "请选择正确答案" } + if (multi) "（需选 ${q.correctAnswerCnt} 项）" else "（单选）",
                    style = MaterialTheme.typography.titleMedium,
                )
                if (state.pddQuizMsg != null) {
                    Spacer(Modifier.height(4.dp))
                    Text(state.pddQuizMsg, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                }
                Spacer(Modifier.height(8.dp))
                val selected: List<String> = if (multi) multiSet.toList() else listOfNotNull(single)
                val canSubmit = selected.isNotEmpty() && (!multi || selected.size == q.correctAnswerCnt) && !state.busy
                val allImages = q.options.values.all { it.startsWith("http") }
                if (allImages) {
                    // 图片选项：3 列网格排布（9 宫格），点击整格切换选中，右上角打勾角标
                    val cols = 3
                    val rows = q.options.entries.chunked(cols)
                    for (row in rows) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            for (entry in row) {
                                val key = entry.key
                                val url = entry.value
                                val checked = if (multi) key in multiSet else single == key
                                Box(
                                    modifier = Modifier
                                        .weight(1f)
                                        .clip(RoundedCornerShape(8.dp))
                                        .border(
                                            width = if (checked) 2.dp else 1.dp,
                                            color = if (checked) MaterialTheme.colorScheme.primary
                                            else MaterialTheme.colorScheme.outlineVariant,
                                            shape = RoundedCornerShape(8.dp),
                                        )
                                        .clickable {
                                            if (multi) {
                                                multiSet = if (key in multiSet) multiSet - key
                                                else if (multiSet.size < q.correctAnswerCnt) multiSet + key else multiSet
                                            } else single = key
                                        },
                                ) {
                                    coil.compose.AsyncImage(
                                        model = url,
                                        contentDescription = "选项图片",
                                        modifier = Modifier.fillMaxWidth().aspectRatio(1f),
                                        contentScale = ContentScale.Crop,
                                    )
                                    if (checked) {
                                        Box(
                                            Modifier
                                                .align(Alignment.TopEnd)
                                                .padding(4.dp)
                                                .size(20.dp)
                                                .background(MaterialTheme.colorScheme.primary, CircleShape),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Text("✓", color = MaterialTheme.colorScheme.onPrimary, style = MaterialTheme.typography.labelSmall)
                                        }
                                    }
                                }
                            }
                            // 补齐空位保持网格对齐
                            repeat(cols - row.size) { Spacer(Modifier.weight(1f)) }
                        }
                        Spacer(Modifier.height(6.dp))
                    }
                } else {
                    for ((key, text) in q.options) {
                        val checked = if (multi) key in multiSet else single == key
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(8.dp))
                                .clickable {
                                    if (multi) {
                                        multiSet = if (key in multiSet) multiSet - key
                                        else if (multiSet.size < q.correctAnswerCnt) multiSet + key else multiSet
                                    } else single = key
                                }
                                .padding(vertical = 8.dp, horizontal = 4.dp),
                        ) {
                            if (multi) {
                                androidx.compose.material3.Checkbox(checked = checked, onCheckedChange = null)
                            } else {
                                RadioButton(selected = checked, onClick = null)
                            }
                            Spacer(Modifier.width(8.dp))
                            if (text.startsWith("http")) {
                                coil.compose.AsyncImage(
                                    model = text,
                                    contentDescription = "选项图片",
                                    modifier = Modifier.fillMaxWidth().height(96.dp),
                                    contentScale = ContentScale.Fit,
                                )
                            } else {
                                Text(text, style = MaterialTheme.typography.bodyLarge)
                            }
                        }
                    }
                }
                Spacer(Modifier.height(8.dp))
                Button(
                    onClick = { onAnswerQuiz(selected) },
                    enabled = canSubmit,
                    modifier = Modifier.fillMaxWidth(),
                ) { Text(if (state.busy) "提交中…" else if (multi) "提交答案（${selected.size}/${q.correctAnswerCnt}）" else "提交答案") }
            }
        }
    }
}

/** 通过系统分享发送二维码 PNG 到微信/电脑/其他设备，方便本机拼多多相机扫码 */
private suspend fun shareQrImage(context: android.content.Context, bmp: Bitmap): Boolean =
    withContext(Dispatchers.IO) {
        runCatching {
            val dir = File(context.cacheDir, "pdd_qr").apply { mkdirs() }
            dir.listFiles()?.forEach { if (it.isFile) it.delete() }
            val file = File.createTempFile("login_", ".png", dir)
            file.outputStream().use { out -> bmp.compress(Bitmap.CompressFormat.PNG, 100, out) }
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.pickup.files", file)
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = "image/png"
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooser = Intent.createChooser(intent, "分享二维码到电脑或其他设备").apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            withContext(Dispatchers.Main) { context.startActivity(chooser) }
            true
        }.getOrDefault(false)
    }

/** 由用户选择保存位置，Android 8 起均无需申请存储权限。 */
private suspend fun saveQrImage(context: android.content.Context, bmp: Bitmap, uri: Uri): Boolean =
    withContext(Dispatchers.IO) {
        try {
            context.contentResolver.openOutputStream(uri)?.use { output ->
                bmp.compress(Bitmap.CompressFormat.PNG, 100, output)
            } == true
        } catch (_: java.io.IOException) {
            false
        } catch (_: SecurityException) {
            false
        }
    }
