package com.fengkao.timetable.data.local

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PersonalizationStoreTest {

    // ------------------------------------------------------------ ThemePaletteId

    @Test fun themePaletteDefinesSixOptionsWithUniqueStoredKeys() {
        assertEquals(6, ThemePaletteId.entries.size)
        assertEquals(6, ThemePaletteId.entries.map { it.stored }.toSet().size)
        assertEquals(
            listOf("pine", "mist", "paper", "obsidian", "classic", "dynamic"),
            ThemePaletteId.entries.map { it.stored },
        )
    }

    @Test fun themePaletteOfParsesEveryStoredValue() {
        for (palette in ThemePaletteId.entries) {
            assertEquals(palette, ThemePaletteId.of(palette.stored))
        }
    }

    @Test fun themePaletteOfFallsBackToPineOnUnknownOrNull() {
        assertEquals(ThemePaletteId.PINE, ThemePaletteId.of(null))
        assertEquals(ThemePaletteId.PINE, ThemePaletteId.of(""))
        assertEquals(ThemePaletteId.PINE, ThemePaletteId.of("unknown"))
        assertEquals(ThemePaletteId.PINE, ThemePaletteId.of("PINE"))
        assertEquals(ThemePaletteId.PINE, ThemePaletteId.of(" pine"))
    }

    @Test fun themePaletteLabelsAndSubtitlesMatchContract() {
        assertEquals("松青", ThemePaletteId.PINE.label)
        assertEquals("温润月白与深松青", ThemePaletteId.PINE.subtitle)
        assertEquals("暮雾", ThemePaletteId.MIST.label)
        assertEquals("冷雾灰蓝与静谧靛紫", ThemePaletteId.MIST.subtitle)
        assertEquals("暖纸", ThemePaletteId.PAPER.label)
        assertEquals("象牙米白与暖陶土", ThemePaletteId.PAPER.subtitle)
        assertEquals("曜黑", ThemePaletteId.OBSIDIAN.label)
        assertEquals("高对比墨岩与冰青点缀", ThemePaletteId.OBSIDIAN.subtitle)
        assertEquals("泥石蓝", ThemePaletteId.CLASSIC.label)
        assertEquals("原版经典深蓝", ThemePaletteId.CLASSIC.subtitle)
        assertEquals("跟随系统", ThemePaletteId.DYNAMIC.label)
        assertEquals("Android 12+ 动态壁纸取色", ThemePaletteId.DYNAMIC.subtitle)
    }

    // ------------------------------------------------------------ WallpaperConfig

    @Test fun wallpaperConfigDefaultsMatchContract() {
        val config = WallpaperConfig()
        assertFalse(config.enabled)
        assertEquals(0L, config.revision)
        assertEquals(28, config.scrimPercent)
        assertEquals(6, config.blurDp)
        assertEquals(86, config.cardAlphaPercent)
        assertEquals(28, WallpaperConfig.DEFAULT_SCRIM)
        assertEquals(6, WallpaperConfig.DEFAULT_BLUR)
        assertEquals(86, WallpaperConfig.DEFAULT_CARD_ALPHA)
    }

    @Test fun wallpaperScrimClamping() {
        assertEquals(0, WallpaperConfig.clampScrim(-5))
        assertEquals(0, WallpaperConfig.clampScrim(0))
        assertEquals(28, WallpaperConfig.clampScrim(28))
        assertEquals(85, WallpaperConfig.clampScrim(85))
        assertEquals(85, WallpaperConfig.clampScrim(99))
    }

    @Test fun wallpaperBlurClamping() {
        assertEquals(0, WallpaperConfig.clampBlur(-1))
        assertEquals(0, WallpaperConfig.clampBlur(0))
        assertEquals(6, WallpaperConfig.clampBlur(6))
        assertEquals(24, WallpaperConfig.clampBlur(24))
        assertEquals(24, WallpaperConfig.clampBlur(40))
    }

    @Test fun wallpaperCardAlphaClamping() {
        assertEquals(45, WallpaperConfig.clampCardAlpha(10))
        assertEquals(45, WallpaperConfig.clampCardAlpha(45))
        assertEquals(86, WallpaperConfig.clampCardAlpha(86))
        assertEquals(100, WallpaperConfig.clampCardAlpha(100))
        assertEquals(100, WallpaperConfig.clampCardAlpha(150))
    }

    @Test fun appSettingsPersonalizationDefaultsAndWallpaperHelper() {
        val settings = AppSettings()
        assertEquals(ThemePaletteId.PINE.stored, settings.themePalette)
        assertFalse(settings.wallpaperEnabled)
        assertEquals(0L, settings.wallpaperRevision)
        assertEquals(WallpaperConfig.DEFAULT_SCRIM, settings.wallpaperScrim)
        assertEquals(WallpaperConfig.DEFAULT_BLUR, settings.wallpaperBlur)
        assertEquals(WallpaperConfig.DEFAULT_CARD_ALPHA, settings.scheduleCardAlpha)
        assertEquals(0L, settings.avatarRevision)
        assertEquals(WallpaperConfig(), settings.wallpaperConfig())
    }

    @Test fun appSettingsWallpaperHelperCarriesStoredValues() {
        val settings = AppSettings(
            wallpaperEnabled = true,
            wallpaperRevision = 1234L,
            wallpaperScrim = 40,
            wallpaperBlur = 12,
            scheduleCardAlpha = 70,
        )
        assertEquals(
            WallpaperConfig(
                enabled = true,
                revision = 1234L,
                scrimPercent = 40,
                blurDp = 12,
                cardAlphaPercent = 70,
            ),
            settings.wallpaperConfig(),
        )
    }

    // ------------------------------------------------------------ AvatarCropMath.computeCrop

    @Test fun computeCropSquareAtZoomOneUsesWholeImage() {
        assertEquals(
            AvatarCropMath.CropRect(0, 0, 1000),
            AvatarCropMath.computeCrop(1000, 1000, zoom = 1f),
        )
    }

    @Test fun computeCropSquareAtZoomTwoCentersHalfSizeCrop() {
        assertEquals(
            AvatarCropMath.CropRect(250, 250, 500),
            AvatarCropMath.computeCrop(1000, 1000, zoom = 2f),
        )
    }

    @Test fun computeCropLandscapeCentered() {
        assertEquals(
            AvatarCropMath.CropRect(350, 0, 900),
            AvatarCropMath.computeCrop(1600, 900, zoom = 1f),
        )
        // zoom 2f：side = 450，中心 (800, 450) -> x = 575, y = 225
        assertEquals(
            AvatarCropMath.CropRect(575, 225, 450),
            AvatarCropMath.computeCrop(1600, 900, zoom = 2f),
        )
    }

    @Test fun computeCropLandscapeStaysInsideImageAtExtremePan() {
        val left = AvatarCropMath.computeCrop(1600, 900, zoom = 1f, centerXFraction = 0f)
        assertEquals(AvatarCropMath.CropRect(0, 0, 900), left)
        val right = AvatarCropMath.computeCrop(1600, 900, zoom = 1f, centerXFraction = 1f)
        assertEquals(AvatarCropMath.CropRect(700, 0, 900), right)
        assertEquals(1600, right.x + right.side)

        val zoomedRight = AvatarCropMath.computeCrop(
            1600, 900, zoom = 2f, centerXFraction = 1f, centerYFraction = 1f,
        )
        assertEquals(AvatarCropMath.CropRect(1150, 450, 450), zoomedRight)
        assertEquals(1600, zoomedRight.x + zoomedRight.side)
        assertEquals(900, zoomedRight.y + zoomedRight.side)

        val zoomedLeftTop = AvatarCropMath.computeCrop(
            1600, 900, zoom = 2f, centerXFraction = 0f, centerYFraction = 0f,
        )
        assertEquals(AvatarCropMath.CropRect(0, 0, 450), zoomedLeftTop)

        for (zoom in listOf(1f, 1.5f, 2f, 3f, 4f)) {
            for (fx in listOf(-2f, 0f, 0.25f, 0.5f, 0.75f, 1f, 3f)) {
                for (fy in listOf(-1f, 0f, 0.5f, 1f, 2f)) {
                    val crop = AvatarCropMath.computeCrop(1600, 900, zoom, fx, fy)
                    assertTrue("side must be positive", crop.side >= 1)
                    assertTrue("x must be >= 0", crop.x >= 0)
                    assertTrue("y must be >= 0", crop.y >= 0)
                    assertTrue("x + side must fit width", crop.x + crop.side <= 1600)
                    assertTrue("y + side must fit height", crop.y + crop.side <= 900)
                }
            }
        }
    }

    @Test fun computeCropPortraitAtZoomThree() {
        // side = 900 / 3 = 300，中心 (450, 800) -> x = 300, y = 650
        assertEquals(
            AvatarCropMath.CropRect(300, 650, 300),
            AvatarCropMath.computeCrop(900, 1600, zoom = 3f),
        )
    }

    @Test fun computeCropPortraitStaysInsideImageAtExtremePan() {
        val left = AvatarCropMath.computeCrop(900, 1600, zoom = 3f, centerXFraction = 0f)
        assertEquals(AvatarCropMath.CropRect(0, 650, 300), left)
        val right = AvatarCropMath.computeCrop(900, 1600, zoom = 3f, centerXFraction = 1f)
        assertEquals(AvatarCropMath.CropRect(600, 650, 300), right)
        val top = AvatarCropMath.computeCrop(900, 1600, zoom = 3f, centerYFraction = 0f)
        assertEquals(AvatarCropMath.CropRect(300, 0, 300), top)
        val bottom = AvatarCropMath.computeCrop(900, 1600, zoom = 3f, centerYFraction = 1f)
        assertEquals(AvatarCropMath.CropRect(300, 1300, 300), bottom)
        assertEquals(900, right.x + right.side)
        assertEquals(1600, bottom.y + bottom.side)

        for (zoom in listOf(1f, 2f, 3f, 4f)) {
            for (fx in listOf(-1f, 0f, 0.5f, 1f, 2f)) {
                for (fy in listOf(-1f, 0f, 0.5f, 1f, 2f)) {
                    val crop = AvatarCropMath.computeCrop(900, 1600, zoom, fx, fy)
                    assertTrue(crop.side >= 1)
                    assertTrue(crop.x >= 0)
                    assertTrue(crop.y >= 0)
                    assertTrue(crop.x + crop.side <= 900)
                    assertTrue(crop.y + crop.side <= 1600)
                }
            }
        }
    }

    @Test fun computeCropHandlesDegenerateDimensions() {
        assertEquals(AvatarCropMath.CropRect(0, 0, 1), AvatarCropMath.computeCrop(0, 0))
        assertEquals(AvatarCropMath.CropRect(0, 0, 1), AvatarCropMath.computeCrop(0, 0, zoom = 3f))
        assertEquals(AvatarCropMath.CropRect(0, 0, 1), AvatarCropMath.computeCrop(-10, 500))
        assertEquals(AvatarCropMath.CropRect(0, 0, 1), AvatarCropMath.computeCrop(500, 0))
        assertEquals(AvatarCropMath.CropRect(0, 0, 1), AvatarCropMath.computeCrop(-1, -1))
    }

    @Test fun computeCropClampsOutOfRangeZoom() {
        val atMinZoom = AvatarCropMath.computeCrop(1000, 1000, zoom = 0.2f)
        assertEquals(AvatarCropMath.computeCrop(1000, 1000, zoom = 1f), atMinZoom)
        assertEquals(AvatarCropMath.CropRect(0, 0, 1000), atMinZoom)

        val atMaxZoom = AvatarCropMath.computeCrop(1000, 1000, zoom = 9f)
        assertEquals(AvatarCropMath.computeCrop(1000, 1000, zoom = 4f), atMaxZoom)
        assertEquals(AvatarCropMath.CropRect(375, 375, 250), atMaxZoom)
    }

    @Test fun computeCropHandlesNonFiniteInputsSafely() {
        assertEquals(
            AvatarCropMath.CropRect(0, 0, 1000),
            AvatarCropMath.computeCrop(1000, 1000, zoom = Float.NaN),
        )
        assertEquals(
            AvatarCropMath.CropRect(250, 250, 500),
            AvatarCropMath.computeCrop(
                1000, 1000, zoom = 2f,
                centerXFraction = Float.NaN, centerYFraction = Float.NaN,
            ),
        )
        assertEquals(
            AvatarCropMath.CropRect(250, 250, 500),
            AvatarCropMath.computeCrop(1000, 1000, zoom = 2f, centerXFraction = Float.NEGATIVE_INFINITY),
        )
    }

    // ------------------------------------------------------------ AvatarCropMath.panFraction

    @Test fun panFractionConvertsViewportDeltaToImageFraction() {
        // 视口 300px 显示 900px 裁剪区：拖 100px 相当于原图移动 300px，中心比例减少 300/1600。
        val next = AvatarCropMath.panFraction(
            currentFraction = 0.5f,
            deltaPx = 100f,
            viewportSidePx = 300f,
            imageDimensionPx = 1600,
            cropSidePx = 900,
        )
        assertEquals(0.3125f, next, 1e-4f)

        val back = AvatarCropMath.panFraction(
            currentFraction = 0.5f,
            deltaPx = -100f,
            viewportSidePx = 300f,
            imageDimensionPx = 1600,
            cropSidePx = 900,
        )
        assertEquals(0.6875f, back, 1e-4f)
    }

    @Test fun panFractionClampsToKeepCropInsideImageBounds() {
        val minFraction = 900f / (2f * 1600f) // 0.28125
        val maxFraction = 1f - minFraction // 0.71875

        assertEquals(
            minFraction,
            AvatarCropMath.panFraction(0.5f, 10_000f, 300f, 1600, 900),
            1e-5f,
        )
        assertEquals(
            maxFraction,
            AvatarCropMath.panFraction(0.5f, -10_000f, 300f, 1600, 900),
            1e-5f,
        )
        // 已有比例越界时先夹回合法范围。
        assertEquals(
            minFraction,
            AvatarCropMath.panFraction(-1f, 0f, 300f, 1600, 900),
            1e-5f,
        )
        assertEquals(
            maxFraction,
            AvatarCropMath.panFraction(2f, 0f, 300f, 1600, 900),
            1e-5f,
        )
        // 极大但有限的拖动也必须夹到边界，而不是溢出成非有限值。
        assertEquals(
            minFraction,
            AvatarCropMath.panFraction(0.5f, Float.MAX_VALUE, 300f, 1600, 900),
            1e-5f,
        )
        assertEquals(
            maxFraction,
            AvatarCropMath.panFraction(0.5f, -Float.MAX_VALUE, 300f, 1600, 900),
            1e-5f,
        )

        for (current in listOf(-1f, 0f, 0.3f, 0.5f, 0.9f, 1f, 2f)) {
            for (delta in listOf(-5000f, -50f, 0f, 50f, 5000f)) {
                val fraction = AvatarCropMath.panFraction(current, delta, 300f, 1600, 900)
                assertTrue(fraction >= minFraction - 1e-5f)
                assertTrue(fraction <= maxFraction + 1e-5f)
            }
        }
    }

    @Test fun panFractionClampsSquareCropAndHandlesDegenerateInputs() {
        // 1000px 图像、500px 裁剪区：合法中心比例 0.25..0.75。
        assertEquals(0.4f, AvatarCropMath.panFraction(0.5f, 50f, 250f, 1000, 500), 1e-4f)
        assertEquals(0.25f, AvatarCropMath.panFraction(0.5f, 250f, 250f, 1000, 500), 1e-4f)
        assertEquals(0.75f, AvatarCropMath.panFraction(0.5f, -250f, 250f, 1000, 500), 1e-4f)

        // 视口无效：不移动，只返回夹紧后的当前比例。
        assertEquals(0.4f, AvatarCropMath.panFraction(0.4f, 50f, 0f, 1600, 900), 1e-5f)
        assertEquals(0.4f, AvatarCropMath.panFraction(0.4f, 50f, -10f, 1600, 900), 1e-5f)

        // 裁剪区等于整图：只能停在正中央。
        assertEquals(0.5f, AvatarCropMath.panFraction(0.2f, 120f, 200f, 1000, 1000), 1e-5f)
        assertEquals(0.5f, AvatarCropMath.panFraction(0.9f, -120f, 200f, 1000, 1000), 1e-5f)

        // 无效图像尺寸 / 非有限输入。
        assertEquals(0.4f, AvatarCropMath.panFraction(0.4f, 50f, 250f, 0, 500), 1e-5f)
        assertEquals(0.5f, AvatarCropMath.panFraction(Float.NaN, 0f, 250f, 1600, 900), 1e-5f)
        assertEquals(0.5f, AvatarCropMath.panFraction(0.5f, Float.NaN, 250f, 1600, 900), 1e-5f)
    }
}
