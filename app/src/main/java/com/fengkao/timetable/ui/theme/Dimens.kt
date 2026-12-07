package com.fengkao.timetable.ui.theme

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/** 浮动底栏自身高度：56dp 按钮 + 上下 4dp 内边距 + 描边，再加底部 10dp 外边距。 */
private val FloatingBarFootprint = 80.dp

/** 底栏上方额外留出的呼吸空间 */
private val FloatingBarGap = 16.dp

/**
 * 主 Tab 页面可滚动内容底部需要留出的高度，保证最后一项能完整滚出浮动底栏。
 *
 * 以前各页面写死 116dp，没有算系统导航栏：在三键导航（48dp）的手机上底栏实际占用约 124dp，
 * 最后一项（如“编辑上课时间”“管理已添加课程”末尾）会被盖住。
 */
@Composable
fun bottomBarClearance(): Dp {
    val nav = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    return maxOf(116.dp, nav + FloatingBarFootprint + FloatingBarGap)
}
