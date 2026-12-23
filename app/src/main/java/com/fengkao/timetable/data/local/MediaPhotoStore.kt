package com.fengkao.timetable.data.local

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Rect
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import androidx.annotation.RequiresApi
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.nio.file.AtomicMoveNotSupportedException
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * 个人化图片（头像 / 课表背景）的本地持久化。
 *
 * 所有文件都放在 `context.filesDir` 下，写入时先压缩到 `.tmp` 再原子重命名；
 * 重新编码 JPEG 会丢弃原图的 EXIF（包括 GPS / 拍摄设备信息）。
 */
class MediaPhotoStore(context: Context) {
    private val appContext = context.applicationContext

    fun avatarFile(): File = File(appContext.filesDir, AVATAR_NAME)

    fun wallpaperFile(): File = File(appContext.filesDir, WALLPAPER_NAME)

    fun existingAvatarFile(): File? = avatarFile().takeIf { it.isFile && it.length() > 0L }

    fun existingWallpaperFile(): File? = wallpaperFile().takeIf { it.isFile && it.length() > 0L }

    /**
     * 解码相册/拍照返回的 Uri 为软件位图，长边不超过 [maxEdge]。
     * API 28+ 走 ImageDecoder（自动处理 EXIF 旋转）；API 26–27 走 BitmapFactory + ExifInterface。
     */
    fun decodeSourceBitmap(uri: Uri, maxEdge: Int = 1920): Bitmap? {
        val edge = maxEdge.coerceAtLeast(1)
        return runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                decodeWithImageDecoder(uri, edge)
            } else {
                decodeLegacy(uri, edge)
            }
        }.getOrNull()
    }

    @RequiresApi(Build.VERSION_CODES.P)
    private fun decodeWithImageDecoder(uri: Uri, maxEdge: Int): Bitmap {
        val source = ImageDecoder.createSource(appContext.contentResolver, uri)
        return ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
            // 软件分配保证后续 Canvas / Bitmap.createBitmap 可用。
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            val width = info.size.width
            val height = info.size.height
            val longest = max(width, height)
            if (longest > maxEdge) {
                val scale = maxEdge.toFloat() / longest
                decoder.setTargetSize(
                    (width * scale).roundToInt().coerceAtLeast(1),
                    (height * scale).roundToInt().coerceAtLeast(1),
                )
            }
        }
    }

    private fun decodeLegacy(uri: Uri, maxEdge: Int): Bitmap? {
        val resolver = appContext.contentResolver
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        val boundsStream = resolver.openInputStream(uri) ?: return null
        boundsStream.use { BitmapFactory.decodeStream(it, null, bounds) }
        val width = bounds.outWidth
        val height = bounds.outHeight
        if (width <= 0 || height <= 0) return null

        var sample = 1
        while (max(width, height) / sample > maxEdge) sample *= 2
        val options = BitmapFactory.Options().apply {
            inSampleSize = sample
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        val decoded = resolver.openInputStream(uri)?.use { stream ->
            BitmapFactory.decodeStream(stream, null, options)
        } ?: return null

        val orientation = runCatching {
            resolver.openInputStream(uri)?.use { stream ->
                ExifInterface(stream).getAttributeInt(
                    ExifInterface.TAG_ORIENTATION,
                    ExifInterface.ORIENTATION_NORMAL,
                )
            } ?: ExifInterface.ORIENTATION_NORMAL
        }.getOrDefault(ExifInterface.ORIENTATION_NORMAL)

        val rotated = runCatching { applyExifOrientation(decoded, orientation) }.getOrNull()
        if (rotated == null) {
            decoded.recycle()
            return null
        }
        if (rotated !== decoded) decoded.recycle()
        return rotated
    }

    private fun applyExifOrientation(bitmap: Bitmap, orientation: Int): Bitmap {
        val matrix = Matrix()
        when (orientation) {
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.postScale(-1f, 1f)
            ExifInterface.ORIENTATION_ROTATE_180 -> matrix.postRotate(180f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.postScale(1f, -1f)
            ExifInterface.ORIENTATION_TRANSPOSE -> {
                matrix.postRotate(90f)
                matrix.postScale(-1f, 1f)
            }
            ExifInterface.ORIENTATION_ROTATE_90 -> matrix.postRotate(90f)
            ExifInterface.ORIENTATION_TRANSVERSE -> {
                matrix.postRotate(270f)
                matrix.postScale(-1f, 1f)
            }
            ExifInterface.ORIENTATION_ROTATE_270 -> matrix.postRotate(270f)
            else -> return bitmap
        }
        return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
    }

    /**
     * 按 [crop] 裁剪 [source]，输出 448×448 白底 JPEG（质量 90），原子替换头像文件。
     * 返回新的 revision（当前毫秒时间戳）；写入失败时清理临时文件并抛出异常。
     */
    fun saveAvatarCropped(source: Bitmap, crop: AvatarCropMath.CropRect): Long = synchronized(lock) {
        require(source.width > 0 && source.height > 0) { "Source bitmap is empty" }
        val side = crop.side.coerceIn(1, minOf(source.width, source.height))
        val x = crop.x.coerceIn(0, source.width - side)
        val y = crop.y.coerceIn(0, source.height - side)
        val output = Bitmap.createBitmap(AVATAR_SIZE, AVATAR_SIZE, Bitmap.Config.ARGB_8888)
        try {
            val canvas = Canvas(output)
            canvas.drawColor(Color.WHITE)
            val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG or Paint.DITHER_FLAG)
            canvas.drawBitmap(
                source,
                Rect(x, y, x + side, y + side),
                Rect(0, 0, AVATAR_SIZE, AVATAR_SIZE),
                paint,
            )
            writeJpegAtomically(output, avatarFile(), AVATAR_QUALITY)
        } finally {
            output.recycle()
        }
        System.currentTimeMillis()
    }

    fun clearAvatar() {
        synchronized(lock) { deleteWithTemp(avatarFile()) }
    }

    /**
     * 解码 [uri]（长边不超过 1920px）并压缩为 JPEG（质量 88）原子写入背景图文件。
     * 解码或写入失败返回 null；临时位图始终会被回收。
     */
    fun saveWallpaperFromUri(uri: Uri): Long? = synchronized(lock) {
        val bitmap = decodeSourceBitmap(uri, maxEdge = WALLPAPER_MAX_EDGE) ?: return@synchronized null
        try {
            writeJpegAtomically(bitmap, wallpaperFile(), WALLPAPER_QUALITY)
            System.currentTimeMillis()
        } catch (_: Exception) {
            null
        } finally {
            bitmap.recycle()
        }
    }

    fun clearWallpaper() {
        synchronized(lock) { deleteWithTemp(wallpaperFile()) }
    }

    private fun deleteWithTemp(target: File) {
        runCatching { target.delete() }
        runCatching { tempFileFor(target).delete() }
    }

    private fun tempFileFor(target: File): File = File(target.parentFile, "${target.name}.tmp")

    private fun writeJpegAtomically(bitmap: Bitmap, target: File, quality: Int) {
        target.parentFile?.mkdirs()
        val tmp = tempFileFor(target)
        try {
            val compressed = FileOutputStream(tmp).use { out ->
                bitmap.compress(Bitmap.CompressFormat.JPEG, quality, out)
            }
            if (!compressed) throw IOException("JPEG compression failed")
            try {
                Files.move(
                    tmp.toPath(),
                    target.toPath(),
                    StandardCopyOption.ATOMIC_MOVE,
                    StandardCopyOption.REPLACE_EXISTING,
                )
            } catch (_: AtomicMoveNotSupportedException) {
                Files.move(tmp.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING)
            }
        } catch (t: Throwable) {
            runCatching { tmp.delete() }
            throw t
        }
    }

    private companion object {
        const val AVATAR_NAME = "nishi-avatar.jpg"
        const val WALLPAPER_NAME = "nishi-schedule-wallpaper.jpg"
        const val AVATAR_SIZE = 448
        const val AVATAR_QUALITY = 90
        const val WALLPAPER_MAX_EDGE = 1920
        const val WALLPAPER_QUALITY = 88
        val lock = Any()
    }
}
