package com.fengkao.timetable.data.pickup.platform.api

import com.fengkao.timetable.util.AppLog

/**
 * 快递/身份码模块的日志入口：统一转发到主 App 的 [AppLog]，
 * 这样 logcat 和「我的 → 应用设置 → 导出日志」能一次带出全量运行记录，
 * 同时保留轻量内存环供调试视图按需读取。
 */
object PickupLog {

    const val CAP = 800

    private val lines = ArrayDeque<String>(CAP)

    @Volatile
    var onLog: ((String) -> Unit)? = null

    fun d(tag: String, msg: String) = record("D", tag, msg, null)

    fun i(tag: String, msg: String) = record("I", tag, msg, null)

    fun w(tag: String, msg: String, err: Throwable? = null) = record("W", tag, msg, err)

    fun e(tag: String, msg: String, err: Throwable? = null) = record("E", tag, msg, err)

    @Synchronized
    fun dump(): String = lines.joinToString("\n")

    @Synchronized
    fun clear() = lines.clear()

    private fun record(level: String, tag: String, msg: String, err: Throwable?) {
        val ts = java.text.SimpleDateFormat("MM-dd HH:mm:ss.SSS", java.util.Locale.US)
            .format(java.util.Date())
        val line = buildString {
            append(ts).append(' ').append(level).append('/').append(tag).append(": ").append(msg)
            err?.let { append("  !! ").append(it.javaClass.simpleName).append(": ").append(it.message) }
        }
        synchronized(lines) {
            if (lines.size >= CAP) lines.removeFirst()
            lines.addLast(line)
        }
        when (level) {
            "D" -> AppLog.d("Pickup/$tag", msg)
            "W" -> AppLog.w("Pickup/$tag", msg, err)
            "E" -> AppLog.e("Pickup/$tag", msg, err)
            else -> AppLog.i("Pickup/$tag", msg)
        }
        onLog?.invoke(line)
    }
}
