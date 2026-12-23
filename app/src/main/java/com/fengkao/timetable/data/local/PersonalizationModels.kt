package com.fengkao.timetable.data.local

import kotlin.math.roundToInt

/** 外观主题调色板。stored 写入 DataStore，label / subtitle 供设置页展示。 */
enum class ThemePaletteId(val stored: String, val label: String, val subtitle: String) {
    PINE("pine", "松青", "温润月白与深松青"),
    MIST("mist", "暮雾", "冷雾灰蓝与静谧靛紫"),
    PAPER("paper", "暖纸", "象牙米白与暖陶土"),
    OBSIDIAN("obsidian", "曜黑", "高对比墨岩与冰青点缀"),
    CLASSIC("classic", "泥石蓝", "原版经典深蓝"),
    DYNAMIC("dynamic", "跟随系统", "Android 12+ 动态壁纸取色");

    companion object {
        fun of(stored: String?): ThemePaletteId = entries.firstOrNull { it.stored == stored } ?: PINE
    }
}

/** 自定义课表背景图配置；遮罩、模糊、卡片透明度均限制在可用范围内。 */
data class WallpaperConfig(
    val enabled: Boolean = false,
    val revision: Long = 0L,
    val scrimPercent: Int = DEFAULT_SCRIM,
    val blurDp: Int = DEFAULT_BLUR,
    val cardAlphaPercent: Int = DEFAULT_CARD_ALPHA,
) {
    companion object {
        const val DEFAULT_SCRIM = 28
        const val DEFAULT_BLUR = 6
        const val DEFAULT_CARD_ALPHA = 86

        fun clampScrim(v: Int) = v.coerceIn(0, 85)
        fun clampBlur(v: Int) = v.coerceIn(0, 24)
        fun clampCardAlpha(v: Int) = v.coerceIn(45, 100)
    }
}

/**
 * 头像裁剪的纯数学部分，不依赖 Android，可在 JVM 单测中直接验证。
 *
 * 坐标约定：原图左上角为 (0, 0)；centerXFraction / centerYFraction 是裁剪框中心
 * 在原图宽高上的归一化位置（0 = 最左/最上，1 = 最右/最下）。
 */
object AvatarCropMath {
    data class CropRect(val x: Int, val y: Int, val side: Int)

    /**
     * 计算原图上的正方形裁剪框。
     * 非正尺寸返回安全占位值；zoom 限制在 1f..4f；结果始终完全落在原图内。
     */
    fun computeCrop(
        imageWidth: Int,
        imageHeight: Int,
        zoom: Float = 1f,
        centerXFraction: Float = 0.5f,
        centerYFraction: Float = 0.5f,
    ): CropRect {
        if (imageWidth <= 0 || imageHeight <= 0) return CropRect(0, 0, 1)
        val clampedZoom = if (zoom.isFinite()) zoom.coerceIn(1f, 4f) else 1f
        val baseSide = minOf(imageWidth, imageHeight)
        val side = (baseSide / clampedZoom).roundToInt().coerceIn(1, baseSide)
        val fx = if (centerXFraction.isFinite()) centerXFraction else 0.5f
        val fy = if (centerYFraction.isFinite()) centerYFraction else 0.5f
        val centerX = fx * imageWidth
        val centerY = fy * imageHeight
        val x = (centerX - side / 2f).roundToInt().coerceIn(0, imageWidth - side)
        val y = (centerY - side / 2f).roundToInt().coerceIn(0, imageHeight - side)
        return CropRect(x, y, side)
    }

    /**
     * 把视口像素的拖动位移换算为新的归一化中心比例，并夹紧到裁剪框不越界的范围。
     *
     * 正 deltaPx（向右/向下拖动画面）会让画面跟着手指移动，因此裁剪框在原图上的
     * 中心比例减小；负 deltaPx 则增大。结果始终保证裁剪框完全位于原图内。
     */
    fun panFraction(
        currentFraction: Float,
        deltaPx: Float,
        viewportSidePx: Float,
        imageDimensionPx: Int,
        cropSidePx: Int,
    ): Float {
        val current = if (currentFraction.isFinite()) currentFraction else 0.5f
        if (imageDimensionPx <= 0) return current.coerceIn(0f, 1f)
        if (cropSidePx <= 0) return current.coerceIn(0f, 1f)
        // 裁剪框中心允许范围：半边长占比 .. 1 - 半边长占比
        val halfFraction = cropSidePx / (2f * imageDimensionPx)
        val minFraction = halfFraction.coerceAtMost(0.5f)
        val maxFraction = 1f - minFraction
        val clampedCurrent = current.coerceIn(minFraction, maxFraction)
        if (!deltaPx.isFinite() || !viewportSidePx.isFinite() || viewportSidePx <= 0f) {
            return clampedCurrent
        }
        val imageDelta = deltaPx * cropSidePx / viewportSidePx
        val next = current - imageDelta / imageDimensionPx
        return when {
            next.isNaN() -> clampedCurrent
            next == Float.POSITIVE_INFINITY -> maxFraction
            next == Float.NEGATIVE_INFINITY -> minFraction
            else -> next.coerceIn(minFraction, maxFraction)
        }
    }
}
