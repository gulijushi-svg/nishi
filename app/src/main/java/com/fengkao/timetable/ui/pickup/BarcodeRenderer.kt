package com.fengkao.timetable.ui.pickup

import android.graphics.Bitmap
import android.util.LruCache
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.sp
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.common.BitArray
import com.google.zxing.common.BitMatrix
import com.google.zxing.oned.Code128Writer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

object BarcodeRenderer {
    private val cache = object : LruCache<String, Bitmap>(24 * 1024 * 1024) {
        override fun sizeOf(key: String, value: Bitmap): Int = value.byteCount
    }

    fun render(content: String, width: Int = 1000, height: Int = 300): Bitmap? {
        val key = "$content|$width|$height"
        cache.get(key)?.let { return it }
        return try {
            val hints = mapOf(EncodeHintType.MARGIN to 10)
            val matrix: BitMatrix = Code128Writer().encode(content, BarcodeFormat.CODE_128, width, height, hints)
            val bmp = Bitmap.createBitmap(width, height, Bitmap.Config.RGB_565)
            val row = BitArray(width)
            val pixels = IntArray(width * height)
            var idx = 0
            for (y in 0 until height) {
                matrix.getRow(y, row)
                for (x in 0 until width) {
                    pixels[idx++] = if (row.get(x)) android.graphics.Color.BLACK else android.graphics.Color.WHITE
                }
            }
            bmp.setPixels(pixels, 0, width, 0, 0, width, height)
            cache.put(key, bmp)
            bmp
        } catch (_: Exception) {
            null
        }
    }

    fun cached(content: String, width: Int, height: Int): Bitmap? = cache.get("$content|$width|$height")
}

@Composable
fun BarcodeImage(
    content: String,
    modifier: Modifier = Modifier,
    width: Int = 1000,
    height: Int = 300,
    contentDescription: String? = null,
    contentScale: ContentScale = ContentScale.Fit,
) {
    val key = "$content|$width|$height"
    var bmp by remember(key) { mutableStateOf(BarcodeRenderer.cached(content, width, height)) }
    var failed by remember(key) { mutableStateOf(false) }
    LaunchedEffect(key) {
        if (bmp == null) {
            val rendered = withContext(Dispatchers.Default) { BarcodeRenderer.render(content, width, height) }
            if (rendered != null) bmp = rendered else failed = true
        }
    }
    val image = bmp?.asImageBitmap()
    if (image != null) {
        Image(bitmap = image, contentDescription = contentDescription, contentScale = contentScale, modifier = modifier)
    } else {
        Box(modifier, contentAlignment = Alignment.Center) {
            if (failed) {
                Text("条码渲染失败", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}
