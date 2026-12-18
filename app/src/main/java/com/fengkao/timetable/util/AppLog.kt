package com.fengkao.timetable.util

import android.content.Context
import com.fengkao.timetable.BuildConfig
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * 只在 debug 构建里往 logcat 打，但**所有构建都落一份本地日志文件**。
 *
 * 为什么要落盘：同学反馈「打不开 / 刷不出码」时，光靠描述定位不了，
 * 应用设置里的「导出日志」就是把这几天最近几百 KB 的运行记录打包发出来。
 * 文件有大小上限，超了就轮换，不会无限涨。
 */
object AppLog {

    private const val MAX_BYTES = 512 * 1024L
    private const val FILE_NAME = "app.log"
    private const val OLD_NAME = "app.1.log"

    private var logFile: File? = null
    private val stamp = SimpleDateFormat("MM-dd HH:mm:ss.SSS", Locale.CHINA)

    /** 进程启动时调用一次 */
    @Synchronized
    fun init(context: Context) {
        if (logFile != null) return
        val dir = File(context.applicationContext.filesDir, "logs").apply { mkdirs() }
        logFile = File(dir, FILE_NAME)
    }

    fun d(tag: String, message: String) = write("D", tag, message)

    fun i(tag: String, message: String) = write("I", tag, message)

    fun w(tag: String, message: String, tr: Throwable? = null) =
        write("W", tag, if (tr == null) message else "$message\n${tr.stackTraceToString()}")

    fun e(tag: String, message: String, tr: Throwable? = null) =
        write("E", tag, if (tr == null) message else "$message\n${tr.stackTraceToString()}")

    private fun write(level: String, tag: String, message: String) {
        // 一律进 logcat：release 出问题时用 adb logcat 就能直接定位，
        // 不必再让同学去点「导出日志」再传文件。内容里不含密码/令牌。
        runCatching {
            when (level) {
                "D" -> android.util.Log.d(tag, message)
                "W" -> android.util.Log.w(tag, message)
                "E" -> android.util.Log.e(tag, message)
                else -> android.util.Log.i(tag, message)
            }
        }
        val file = logFile ?: return
        val line = "${stamp.format(Date())} $level/$tag: $message\n"
        synchronized(this) {
            runCatching {
                if (file.length() > MAX_BYTES) {
                    val old = File(file.parentFile, OLD_NAME)
                    old.delete()
                    file.renameTo(old)
                    file.createNewFile()
                }
                file.appendText(line)
            }
        }
    }

    /** 导出用：旧文件在前，新文件在后 */
    fun readAll(): String {
        val file = logFile ?: return ""
        val old = File(file.parentFile, OLD_NAME)
        return buildString {
            if (old.exists()) append(old.readText())
            if (file.exists()) append(file.readText())
        }
    }
}
