package com.fengkao.timetable.ui.pickup

import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import com.fengkao.timetable.data.pickup.model.CodeType
import com.fengkao.timetable.data.pickup.model.IdentityCode
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.MultiFormatWriter
import com.google.zxing.common.BitMatrix
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** 校验原始码值是否可按目标制式编码，绝不改写或截断原始内容。 */
internal fun canRenderIdentityCode(content: String, type: CodeType): Boolean {
    if (content.length > 512 || content.isBlank() || content.trim().equals("null", ignoreCase = true)) {
        return false
    }
    return when (type) {
        CodeType.QR -> true
        CodeType.BARCODE -> content.length <= 80 && content.all { it in '\u0020'..'\u007E' }
        CodeType.IMAGE_URL -> false
    }
}

/** 仅当接口返回 QR 且原始内容可无损编码为 Code 128 时，才允许在条形码与二维码间切换。 */
internal fun canToggleBarcodeFormat(code: IdentityCode): Boolean =
    code.type == CodeType.QR && canRenderIdentityCode(code.content, CodeType.BARCODE)

/** 只要码值可无损画成 Code 128，默认优先出示条形码；无法画成条形码的 QR 保持二维码。 */
internal fun resolveDisplayCodeType(
    code: IdentityCode,
    preferredBarcode: Boolean? = null,
    preferBarcodeByDefault: Boolean = true,
): CodeType {
    if (code.type != CodeType.QR) return code.type
    val wantBarcode = preferredBarcode ?: preferBarcodeByDefault
    return if (wantBarcode && canRenderIdentityCode(code.content, CodeType.BARCODE)) {
        CodeType.BARCODE
    } else {
        CodeType.QR
    }
}

internal fun formatIdentityCountdown(seconds: Long?): String {
    if (seconds == null || seconds <= 0L) return ""
    val m = seconds / 60
    val s = seconds % 60
    return "%d:%02d 后失效".format(m, s)
}

internal data class FullscreenCodeLayout(
    val barcodeLengthDp: Float,
    val barcodeHeightDp: Float,
    val qrSizeDp: Float,
    val rotationDegrees: Float,
)

/** 全屏条形码在竖屏旋转 90° 利用长边，横屏保持横向；二维码始终正向放大。 */
internal fun computeFullscreenCodeLayout(
    widthDp: Float,
    heightDp: Float,
    type: CodeType,
    demo: Boolean = false,
): FullscreenCodeLayout {
    val portrait = heightDp > widthDp
    val verticalReserve = if (demo) 186f else 150f
    val barLengthAvailable = if (portrait) heightDp - verticalReserve else widthDp - 48f
    val barcodeLength = barLengthAvailable.coerceIn(96f, 760f)
    val barHeightAvailable = if (portrait) widthDp - 48f else heightDp - verticalReserve
    val barcodeHeight = minOf(180f, barHeightAvailable * 0.58f, barHeightAvailable - 46f).coerceAtLeast(36f)
    val qrVerticalReserve = if (demo) 232f else 196f
    val qrSize = minOf(460f, widthDp - 64f, heightDp - qrVerticalReserve).coerceAtLeast(48f)
    val rotation = if (type == CodeType.BARCODE && portrait) 90f else 0f
    return FullscreenCodeLayout(
        barcodeLengthDp = barcodeLength,
        barcodeHeightDp = barcodeHeight,
        qrSizeDp = qrSize,
        rotationDegrees = rotation,
    )
}

/** 固定卡片高度，保证条形码和二维码切换时下方刷新按钮不上下跳动。 */
internal fun computeIdentityCardHeightDp(
    viewportHeightDp: Float,
    pickerRows: Int,
    fontScale: Float,
): Float {
    val scale = fontScale.coerceAtLeast(1f)
    val heading = 48f
    val picker = if (pickerRows > 0) pickerRows * (28f + 32f * scale) + (pickerRows - 1) * 8f + 16f else 8f
    val actions = 16f + 46f + 16f + 20f + 24f
    val available = viewportHeightDp - heading - picker - actions
    // 大字号为两行码值、标题和提示预留空间，避免把中间的条码挤成细线。
    return available.coerceIn(244f, 296f).coerceAtLeast(244f + (scale - 1f) * 96f)
}

/** Code 128 只画一行、QR 按原生模块 4 倍整数放大，静区与模块宽度精确无锯齿，内存比 1000×1000 小 50 倍以上且可被扫码器稳定识别。 */
internal fun identityMatrix(content: String, type: CodeType, widthPx: Int = 1000): BitMatrix {
    require(canRenderIdentityCode(content, type))
    val qr = type == CodeType.QR
    val raw = MultiFormatWriter().encode(
        content,
        if (qr) BarcodeFormat.QR_CODE else BarcodeFormat.CODE_128,
        if (qr) 0 else widthPx, if (qr) 0 else 1,
        mapOf(EncodeHintType.MARGIN to if (qr) 4 else 20),
    )
    return if (qr) scaleBitMatrix(raw, 4) else raw
}

private fun scaleBitMatrix(src: BitMatrix, factor: Int): BitMatrix {
    val out = BitMatrix(src.width * factor, src.height * factor)
    for (y in 0 until src.height) {
        val dstY = y * factor
        for (x in 0 until src.width) {
            if (src.get(x, y)) {
                out.setRegion(x * factor, dstY, factor, factor)
            }
        }
    }
    return out
}

internal fun BitMatrix.toBitmap(): Bitmap {
    val pixels = IntArray(width * height) {
        if (get(it % width, it / width)) android.graphics.Color.BLACK else android.graphics.Color.WHITE
    }
    return Bitmap.createBitmap(pixels, width, height, Bitmap.Config.RGB_565)
}

@Composable
fun BarcodeImage(
    content: String,
    type: CodeType,
    modifier: Modifier,
    contentDescription: String,
    contentScale: ContentScale = if (type == CodeType.BARCODE) ContentScale.FillBounds else ContentScale.Fit,
) {
    BoxWithConstraints(modifier, contentAlignment = Alignment.Center) {
        val widthPx = if (constraints.hasBoundedWidth) constraints.maxWidth else 1000
        val result = if (type == CodeType.BARCODE) {
            // 以屏幕实际像素宽度编码，避免 1000px 的码缩放后黑白条粗细不均。
            remember(content, widthPx) { runCatching { identityMatrix(content, type, widthPx).toBitmap() } }
        } else key(content, type) {
            produceState<Result<Bitmap>?>(null) {
                value = withContext(Dispatchers.Default) { runCatching { identityMatrix(content, type).toBitmap() } }
            }.value
        }
        val image = result?.getOrNull()
        if (image != null) {
            val imageBitmap = remember(image) { image.asImageBitmap() }
            Image(
                bitmap = imageBitmap,
                contentDescription = contentDescription,
                modifier = Modifier.fillMaxSize(),
                contentScale = contentScale,
                filterQuality = FilterQuality.None,
            )
        } else if (result?.isFailure == true) {
            Text("无法显示身份码，请刷新", color = Color.DarkGray)
        }
    }
}
