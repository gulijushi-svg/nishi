package com.fengkao.timetable.ui.pickup

import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import com.fengkao.timetable.data.pickup.model.CodeType
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.MultiFormatWriter
import com.google.zxing.common.BitMatrix
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** 不跨页面或账号缓存可直接使用的身份码。 */
internal fun identityMatrix(content: String, type: CodeType): BitMatrix {
    require(content.isNotBlank() && content.length <= 512)
    val qr = type == CodeType.QR
    require(qr || type == CodeType.BARCODE)
    return MultiFormatWriter().encode(
        content,
        if (qr) BarcodeFormat.QR_CODE else BarcodeFormat.CODE_128,
        1000, if (qr) 1000 else 300,
        mapOf(EncodeHintType.MARGIN to if (qr) 4 else 20),
    )
}

internal fun BitMatrix.toBitmap(): Bitmap {
    val pixels = IntArray(width * height) {
        if (get(it % width, it / width)) android.graphics.Color.BLACK else android.graphics.Color.WHITE
    }
    return Bitmap.createBitmap(pixels, width, height, Bitmap.Config.RGB_565)
}

@Composable
fun BarcodeImage(content: String, type: CodeType, modifier: Modifier, contentDescription: String) {
    key(content, type) {
        val result by produceState<Result<Bitmap>?>(null) {
            value = withContext(Dispatchers.Default) { runCatching { identityMatrix(content, type).toBitmap() } }
        }
        val image = result?.getOrNull()
        if (image != null) {
            Image(image.asImageBitmap(), contentDescription, modifier, filterQuality = FilterQuality.None)
        } else {
            Box(modifier, contentAlignment = Alignment.Center) {
                if (result?.isFailure == true) Text("无法显示身份码，请刷新", color = Color.DarkGray)
            }
        }
    }
}
