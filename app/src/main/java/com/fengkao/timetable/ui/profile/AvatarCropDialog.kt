package com.fengkao.timetable.ui.profile

import android.graphics.Bitmap
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.PhotoLibrary
import androidx.compose.material.icons.outlined.Remove
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.fengkao.timetable.data.local.AvatarCropMath
import com.fengkao.timetable.ui.MainViewModel
import com.fengkao.timetable.ui.theme.*
import java.io.File
import java.util.Locale
import kotlin.math.roundToInt
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
internal fun AvatarCropDialog(
    name: String,
    avatarFile: File?,
    avatarRevision: Long,
    viewModel: MainViewModel,
    onDismiss: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var source by rememberSaveable { mutableStateOf<Uri?>(null) }
    var preview by remember { mutableStateOf<Bitmap?>(null) }
    var saveJob by remember { mutableStateOf<Job?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var confirmClear by rememberSaveable { mutableStateOf(false) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) {
            error = null
            if (uri != source) {
                preview = null
                source = uri
            }
        }
    }
    val choose = {
        picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
    }
    LaunchedEffect(source) {
        val uri = source ?: return@LaunchedEffect
        // 解码为阻塞 I/O。若对话框已退出，也要接回并释放刚解出的位图。
        val decoded = withContext(NonCancellable) { viewModel.decodeAvatarPreview(uri) }
        when {
            !isActive -> decoded?.recycle()
            decoded != null -> preview = decoded
            else -> {
                source = null
                error = "无法读取这张照片，请重新选择"
            }
        }
    }
    val bitmap = preview
    val saving = saveJob != null
    val decoding = source != null && bitmap == null
    DisposableEffect(bitmap) {
        onDispose {
            // 旋转屏幕也会触发 dispose，不能在 JPEG 编码器读取期间回收。
            val writer = saveJob
            if (writer != null) writer.invokeOnCompletion { bitmap?.recycle() }
            else bitmap?.recycle()
        }
    }

    Dialog(
        onDismissRequest = { if (!saving) onDismiss() },
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Surface(
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 20.dp).widthIn(max = 376.dp).fillMaxWidth(),
            color = CardWhite, shape = RoundedCornerShape(28.dp),
        ) {
            Column(
                Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 16.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        if (bitmap == null) "更换头像" else "调整头像", Modifier.weight(1f),
                        fontSize = 21.sp, fontWeight = FontWeight.Bold, color = InkDark,
                    )
                    IconButton(onClick = onDismiss, enabled = !saving) {
                        Icon(Icons.Outlined.Close, "关闭", tint = InkMid)
                    }
                }
                Spacer(Modifier.height(8.dp))
                when {
                    decoding -> Box(Modifier.size(100.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 2.dp)
                    }
                    bitmap == null -> {
                        StudentAvatar(name, large = true, avatarFile = avatarFile, avatarRevision = avatarRevision)
                        Text("头像仅保存在本机", Modifier.padding(vertical = 16.dp), color = InkMid, fontSize = 13.sp)
                        Button(onClick = choose, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                            Icon(Icons.Outlined.PhotoLibrary, null, Modifier.size(18.dp))
                            Spacer(Modifier.width(8.dp))
                            Text("从相册选择照片")
                        }
                    }
                    else -> AvatarCropEditor(bitmap, saving, choose) { crop ->
                        error = null
                        saveJob = scope.launch {
                            try {
                                val saved = withContext(NonCancellable) {
                                    viewModel.saveCroppedAvatar(bitmap, crop)
                                }
                                if (isActive && saved) onDismiss()
                                else if (isActive) error = "保存失败，请检查存储空间后重试"
                            } catch (cancelled: CancellationException) {
                                throw cancelled
                            } catch (_: Exception) {
                                error = "保存失败，请稍后重试"
                            } finally {
                                saveJob = null
                            }
                        }
                    }
                }
                error?.let { Text(it, Modifier.padding(top = 10.dp), fontSize = 13.sp, color = DangerFg) }
                if (avatarRevision > 0L && !decoding) {
                    TextButton(onClick = { confirmClear = true }, enabled = !saving) {
                        Text("恢复默认头像", color = DangerFg)
                    }
                }
            }
        }
    }

    if (confirmClear) {
        AlertDialog(
            onDismissRequest = { confirmClear = false },
            title = { Text("恢复默认头像？") },
            text = { Text("将删除本机保存的头像，重新显示姓名首字。相册原图不会受到影响。") },
            confirmButton = {
                TextButton(onClick = {
                    viewModel.clearAvatar()
                    onDismiss()
                }) { Text("恢复默认", color = DangerFg) }
            },
            dismissButton = { TextButton(onClick = { confirmClear = false }) { Text("取消") } },
            containerColor = CardWhite,
        )
    }
}

@Composable
private fun AvatarCropEditor(
    bitmap: Bitmap,
    saving: Boolean,
    choose: () -> Unit,
    onSave: (AvatarCropMath.CropRect) -> Unit,
) {
    val image = remember(bitmap) { bitmap.asImageBitmap() }
    var zoom by rememberSaveable { mutableFloatStateOf(1f) }
    var x by rememberSaveable { mutableFloatStateOf(0.5f) }
    var y by rememberSaveable { mutableFloatStateOf(0.5f) }
    // 拖动时只重绘照片，不需要重新测量按钮或滑杆。
    val crop by remember(image) {
        derivedStateOf { AvatarCropMath.computeCrop(image.width, image.height, zoom, x, y) }
    }

    fun transform(target: Float, viewport: Float = 1f, focus: Offset = Offset.Zero, pan: Offset = Offset.Zero) {
        val next = target.coerceIn(1f, 4f)
        val before = AvatarCropMath.computeCrop(image.width, image.height, zoom).side
        val side = AvatarCropMath.computeCrop(image.width, image.height, next).side
        // 保持双指中心下的原图像素不动。滑杆以视口中心为锚点，缩小时也要重新夹紧。
        val delta = pan + focus * (1f - before.toFloat() / side)
        x = AvatarCropMath.panFraction(x, delta.x, viewport, image.width, side)
        y = AvatarCropMath.panFraction(y, delta.y, viewport, image.height, side)
        zoom = next
    }

    fun nudge(label: String, dx: Float, dy: Float) = CustomAccessibilityAction(label) {
        transform(zoom, pan = Offset(dx, dy))
        true
    }

    Spacer(
        Modifier.width(260.dp).aspectRatio(1f).clip(RoundedCornerShape(20.dp))
            .semantics {
                contentDescription = "头像裁剪区域，拖动照片调整位置，双指缩放"
                if (!saving) customActions = listOf(
                    nudge("照片向左微调", -0.05f, 0f),
                    nudge("照片向右微调", 0.05f, 0f),
                    nudge("照片向上微调", 0f, -0.05f),
                    nudge("照片向下微调", 0f, 0.05f),
                    CustomAccessibilityAction("重置裁剪") {
                        zoom = 1f
                        x = 0.5f
                        y = 0.5f
                        true
                    },
                )
            }
            .pointerInput(bitmap, saving) {
                if (!saving) detectTransformGestures { centroid, pan, scale, _ ->
                    val center = Offset(size.width / 2f, size.height / 2f)
                    transform(zoom * scale, size.width.toFloat(), centroid - center, pan)
                }
            }
            .drawWithCache {
                val dst = IntSize(size.width.roundToInt(), size.height.roundToInt())
                val radius = size.minDimension / 2f
                val center = Offset(size.width / 2f, size.height / 2f)
                val guide = Path().apply { addOval(Rect(center, radius)) }
                val stroke = Stroke(1.5.dp.toPx())
                onDrawBehind {
                    // 与 MediaPhotoStore 使用同一个整数源矩形和白底，无中间裁剪位图。
                    val rect = crop
                    drawRect(Color.White)
                    drawImage(
                        image = image,
                        srcOffset = IntOffset(rect.x, rect.y), srcSize = IntSize(rect.side, rect.side),
                        dstSize = dst, filterQuality = FilterQuality.Low,
                    )
                    clipPath(guide, ClipOp.Difference) { drawRect(Color.Black.copy(alpha = 0.54f)) }
                    drawCircle(Color.White, radius - stroke.width / 2, style = stroke)
                }
            },
    )
    val scaleLabel = String.format(Locale.ROOT, "%.2f×", zoom)
    Text(
        "拖动照片调整位置 · 双指缩放  $scaleLabel",
        Modifier.padding(top = 12.dp), color = InkMid, fontSize = 12.sp,
    )
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        IconButton(enabled = !saving && zoom > 1f, onClick = { transform(zoom - 0.1f) }) {
            Icon(Icons.Outlined.Remove, "缩小")
        }
        AppearanceSlider(
            label = "缩放头像", valueText = scaleLabel, value = zoom, range = 1f..4f,
            enabled = !saving, onChange = { transform(it) }, modifier = Modifier.weight(1f),
        )
        IconButton(enabled = !saving && zoom < 4f, onClick = { transform(zoom + 0.1f) }) {
            Icon(Icons.Outlined.Add, "放大")
        }
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        OutlinedButton(onClick = choose, enabled = !saving, modifier = Modifier.weight(1f), shape = CircleShape) {
            Text("重新选择")
        }
        Button(onClick = { onSave(crop) }, enabled = !saving, modifier = Modifier.weight(1f)) {
            if (saving) CircularProgressIndicator(Modifier.size(18.dp), color = BrandInk, strokeWidth = 2.dp)
            else Text("保存头像")
        }
    }
}
