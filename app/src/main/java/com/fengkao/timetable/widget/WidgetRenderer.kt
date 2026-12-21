package com.fengkao.timetable.widget

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.text.SpannableString
import android.text.style.StrikethroughSpan
import android.os.Build
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import com.fengkao.timetable.R
import com.fengkao.timetable.ui.schedule.shortWeekday
import kotlin.math.min

/** 只使用系统 RemoteViews 控件。主卡独立可点击，右栏按真实可用高度逐行添加。 */
internal object WidgetRenderer {
    fun render(
        context: Context,
        medium: Boolean,
        snap: WidgetSnapshot,
        widthDp: Int,
        heightDp: Int,
    ): RemoteViews {
        val layout = if (medium) R.layout.widget_next_class_medium else R.layout.widget_next_class_small
        val views = RemoteViews(context.packageName, layout)
        val cap = WidgetSizing.cardHeight(widthDp, heightDp, medium)
        if (Build.VERSION.SDK_INT >= 31 && cap != null) {
            views.setViewLayoutHeight(R.id.widget_card, cap.toFloat(), TypedValue.COMPLEX_UNIT_DIP)
        }
        val height = cap ?: heightDp.takeIf { it > 0 } ?: 140
        val width = if (medium) ((widthDp - 10) * .44f).toInt() else widthDp
        val metrics = Metrics(context, width, height - if (medium) 10 else 0)
        val open = if (snap.status == WidgetStatus.NO_DATA) WidgetClicks.openApp(context)
            else WidgetClicks.openAgenda(context, snap.date)
        views.setOnClickPendingIntent(android.R.id.background, open)
        views.setOnClickPendingIntent(R.id.widget_focus,
            snap.focus?.let { WidgetClicks.openCourse(context, it.key, snap.date) } ?: open)
        views.setContentDescription(R.id.widget_focus, listOfNotNull(
            snap.status.label, snap.dayHeading, snap.focus?.description,
            if (snap.focus != null) "查看课程详情"
            else if (snap.status == WidgetStatus.NO_DATA) "打开泥石" else "查看日程",
        ).joinToString("，"))
        views.bindFocus(context, snap, metrics)
        if (medium) views.bindAgenda(context, snap, widthDp - width - 22, height)
        return views
    }

    /** 保留用户字号偏好，只有在该行实在放不下时才缩小，时间和日期不截断。 */
    private class Metrics(val context: Context, width: Int, height: Int) {
        val horizontal = if (width < 140) 9 else 13
        val vertical = if (height < 138) 6 else 10
        val available = (width - 2 * horizontal).coerceAtLeast(64)
        val innerHeight = (height - 2 * vertical).coerceAtLeast(70)
        val density = context.resources.displayMetrics.density
        fun size(sp: Float, maxDp: Float): Float = min(
            TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, context.resources.displayMetrics) / density,
            maxDp,
        )
        fun fit(text: String, dp: Float, budget: Float, bold: Boolean = false): Float {
            val measured = WidgetText.width(context, text, dp, bold) / density
            return if (measured > budget) dp * budget / measured else dp
        }
        fun padding(dp: Int): Int = (dp * density + .5f).toInt()
    }

    private fun RemoteViews.bindFocus(context: Context, s: WidgetSnapshot, m: Metrics) = with(m) {
        val item = s.focus
        val day = s.date
        val noData = s.status == WidgetStatus.NO_DATA
        val badge = when {
            s.active -> "还剩 ${s.minutes} 分钟"
            s.status == WidgetStatus.SOON -> "${s.minutes} 分钟后上课"
            else -> s.status.label
        }
        val accent = when {
            s.active -> R.color.w_green
            item == null -> R.color.w_gray
            else -> R.color.w_blue
        }
        val chip = when {
            s.active -> R.drawable.w_badge_green
            item == null -> R.drawable.w_badge_gray
            else -> R.drawable.w_badge_blue
        }
        val x = padding(horizontal)
        val y = padding(vertical)
        setViewPadding(R.id.widget_focus, x, y, x, y)
        setTextViewText(R.id.status_label, badge)
        setInt(R.id.status_label, "setBackgroundResource", chip)
        color(context, R.id.status_label, accent)
        val badgeDp = fit(badge, size(12f, innerHeight * .135f), available - 16f, true)
        font(R.id.status_label, badgeDp)
        val showIcon = available - WidgetText.width(context, badge, badgeDp, true) / density >= 38
        visible(R.id.w_clock, showIcon)
        if (showIcon && s.active) {
            setImageViewBitmap(R.id.w_clock, progressRing(padding(20), s.progress))
        } else {
            setImageViewResource(R.id.w_clock, R.drawable.w_clock)
        }

        val prefix = if (!s.today) s.dateLabel else ""
        val suffix = if (s.active) "下课" else ""
        val clock = s.clock?.toString() ?: "${day.monthValue}/${day.dayOfMonth}"
        val hintDp = fit(prefix + suffix, size(12f, innerHeight * .135f), available * .36f, true)
        val hintWidth = if (prefix.isBlank() && suffix.isBlank()) 0f
            else WidgetText.width(context, prefix + suffix, hintDp, true) / density + 6f
        visible(R.id.time_prefix, prefix.isNotEmpty())
        setTextViewText(R.id.time_prefix, prefix)
        font(R.id.time_prefix, hintDp)
        visible(R.id.time_suffix, suffix.isNotEmpty())
        setTextViewText(R.id.time_suffix, suffix)
        font(R.id.time_suffix, hintDp)
        setTextViewText(R.id.widget_clock, clock)
        font(R.id.widget_clock, fit(clock, size(32f, innerHeight * .27f), available - hintWidth - 2, true))

        val title = item?.displayName ?: when (s.status) {
            WidgetStatus.NO_DATA -> "同步课表"
            WidgetStatus.BEFORE_TERM, WidgetStatus.AFTER_TERM -> "非教学周"
            else -> "${shortWeekday(day)} · 第 ${s.week} 周"
        }
        val room = when {
            item != null -> WidgetText.abbrRoom(item.place).ifBlank { "教室待定" }
            noData -> "点击打开泥石"
            else -> "查看日程"
        }
        val titleDp = size(17f, innerHeight * .133f)
        setTextViewText(R.id.course_name, title)
        font(R.id.course_name, fit(title, titleDp, available - 1f, true).coerceAtLeast(titleDp * .84f))
        setTextViewText(R.id.room_line, room)
        setTextViewCompoundDrawablesRelative(R.id.room_line,
            if (item == null) R.drawable.i_event_gray else R.drawable.i_pin_green, 0, 0, 0)
        val roomDp = size(14f, innerHeight * .114f)
        font(R.id.room_line, fit(room, roomDp, available - 16f, true).coerceAtLeast(roomDp * .85f))
    }

    /** 上课中将小钟替换为真实进度环；白色蒙版由主题 tint 着色。 */
    private fun progressRing(size: Int, fraction: Float): Bitmap {
        val image = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(image)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = size * .12f
            strokeCap = Paint.Cap.ROUND
        }
        val pad = size * .1f
        paint.alpha = 52
        canvas.drawCircle(size / 2f, size / 2f, size * .4f, paint)
        paint.alpha = 255
        canvas.drawArc(pad, pad, size - pad, size - pad, -90f, 360f * fraction, false, paint)
        return image
    }

    private fun RemoteViews.bindAgenda(context: Context, s: WidgetSnapshot, width: Int, height: Int) {
        val m = Metrics(context, width, height)
        val count = s.courses.size
        val limit = WidgetSizing.rowLimit(height, context.resources.configuration.fontScale)
        val heading = if (s.today) shortWeekday(s.date) else s.dateLabel
        val week = s.week?.let { " · 第 $it 周" }.orEmpty()
        val total = if (count == 0) "" else " · $count 节"
        val headerDp = m.size(13f, (height - 16) * .14f)
        val header = listOf("$heading$week$total  ›", "$heading$total  ›", "$heading  ›")
            .firstOrNull { m.fit(it, headerDp, width - 14f, true) >= headerDp * .94f } ?: heading
        setTextViewText(R.id.right_header, header)
        font(R.id.right_header, m.fit(header, headerDp, width - 14f, true))
        val open = if (s.status == WidgetStatus.NO_DATA) WidgetClicks.openApp(context)
            else WidgetClicks.openAgenda(context, s.date)
        setOnClickPendingIntent(R.id.right_header, open)
        setContentDescription(R.id.right_header, "${s.dayHeading}$week$total，查看日程")
        removeAllViews(R.id.today_rows)
        visible(R.id.today_rows, count != 0)
        visible(R.id.today_empty, count == 0)
        if (count == 0) {
            setTextViewText(R.id.today_empty, when (s.status) {
                WidgetStatus.NO_DATA -> "同步或添加课程后，这里会显示每天的安排。"
                WidgetStatus.AFTER_TERM -> "本学期已结束，可在泥石中切换学期。"
                WidgetStatus.BEFORE_TERM -> "暂时没有课程安排"
                else -> "本学期暂无后续课程"
            })
            font(R.id.today_empty, m.size(13f, (height - 16) * .16f))
            return
        }

        val rowDp = m.size(13f, min((height - 16) * .43f / limit, width * .12f))
        for (course in s.visibleCourses(limit)) {
            val row = RemoteViews(context.packageName, R.layout.widget_course_row)
            val selected = course == s.focus
            val past = s.today && course.end <= s.now.toLocalTime()
            val background = when {
                !selected -> R.drawable.w_row_normal
                s.active -> R.drawable.w_row_hl_green
                else -> R.drawable.w_row_hl_blue
            }
            val color = when {
                selected -> if (s.active) R.color.w_green else R.color.w_blue
                past -> R.color.w_text3
                else -> R.color.w_text
            }
            row.setInt(R.id.day_row, "setBackgroundResource", background)
            val time = SpannableString(course.start.toString())
            if (past) time.setSpan(StrikethroughSpan(), 0, time.length, 0)
            row.setTextViewText(R.id.row_time, time)
            row.setTextViewText(R.id.row_name, course.displayName)
            row.font(R.id.row_time, rowDp)
            row.font(R.id.row_name, rowDp)
            row.color(context, R.id.row_time, color)
            row.color(context, R.id.row_name, color)
            val room = WidgetText.abbrRoom(course.place)
            val roomDp = rowDp * .92f
            val space = width - 27f - rowDp * 3 - min(8, course.displayName.length) * rowDp
            val showRoom = room.isNotEmpty() && m.fit(room, roomDp, space, true) == roomDp
            row.visible(R.id.row_room, showRoom)
            if (showRoom) {
                row.setTextViewText(R.id.row_room, room)
                row.font(R.id.row_room, roomDp)
            }
            val state = when {
                past -> "已结束，"
                s.today && course.start <= s.now.toLocalTime() -> "上课中，"
                selected -> "下一节，"
                else -> ""
            }
            row.setContentDescription(R.id.day_row, "$state${course.description}，查看课程详情")
            row.setOnClickPendingIntent(R.id.day_row, WidgetClicks.openCourse(context, course.key, s.date))
            addView(R.id.today_rows, row)
        }
    }

    private fun RemoteViews.visible(id: Int, value: Boolean) =
        setViewVisibility(id, if (value) View.VISIBLE else View.GONE)

    private fun RemoteViews.font(id: Int, dp: Float) =
        setTextViewTextSize(id, TypedValue.COMPLEX_UNIT_DIP, dp)

    private fun RemoteViews.color(context: Context, id: Int, resource: Int) {
        if (Build.VERSION.SDK_INT >= 31) setColor(id, "setTextColor", resource)
        else setTextColor(id, context.getColor(resource))
    }
}
