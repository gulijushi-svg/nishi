package com.fengkao.timetable.ui.theme

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * 底栏从导航条上沿算起的高度。实测比「56 + 内边距」更高：标签行 56、卡片内边距 10、
 * 描边 2、底部外边距 10，再给一行被切到的文字留出空档。
 */
private val FloatingBarFootprint = 120.dp

/** 底栏上方额外留出的呼吸空间 */
private val FloatingBarGap = 24.dp

/**
 * 主 Tab 页面可滚动内容底部需要留出的高度，保证最后一项能完整滚出浮动底栏。
 *
 * 以前各页面写死 116dp，没有算系统导航栏：在三键导航（48dp）的手机上底栏实际占用约 124dp，
 * 最后一项（如“编辑上课时间”“管理已添加课程”末尾）会被盖住。
 */
@Composable
fun bottomBarClearance(): Dp {
    val nav = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    // 116 挡不住三键导航：底栏实际顶到内容上，首页最后一张卡的标题被切掉。
    return maxOf(168.dp, nav + FloatingBarFootprint + FloatingBarGap)
}
