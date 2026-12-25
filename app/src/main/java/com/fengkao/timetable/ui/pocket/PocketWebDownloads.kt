package com.fengkao.timetable.ui.pocket

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.DocumentsContract
import android.webkit.CookieManager
import android.webkit.MimeTypeMap
import android.webkit.URLUtil
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.lifecycle.lifecycleScope
import com.fengkao.timetable.data.pocket.PocketLinks
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.IOException
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

internal class PocketWebDownloads(
    private val activity: ComponentActivity,
    private val picker: ActivityResultLauncher<Intent>,
    state: Bundle?,
) {
    private data class Transfer(val url: HttpUrl, val userAgent: String)

    private var pending = state?.getString(STATE_URL)?.toHttpUrlOrNull()?.let {
        Transfer(it, state.getString(STATE_AGENT).orEmpty())
    }

    fun saveState(state: Bundle) {
        pending?.let {
            state.putString(STATE_URL, it.url.toString())
            state.putString(STATE_AGENT, it.userAgent)
        }
    }

    fun save(url: String, userAgent: String?, filename: String?, mimeType: String? = null) {
        if (pending != null) return
        val target = url.toHttpUrlOrNull()
        if (target == null || !target.isHttps || target.username.isNotEmpty() || target.password.isNotEmpty()) {
            notify("无法下载此文件")
            return
        }
        val name = filename.orEmpty().replace('\\', '/').substringAfterLast('/').trim()
            .takeUnless { it.isEmpty() || it == "." || it == ".." }
            ?: URLUtil.guessFileName(url, null, mimeType)
        val type = mimeType?.substringBefore(';')?.takeIf { '/' in it }
            ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())
            ?: "application/octet-stream"
        pending = Transfer(target, userAgent.orEmpty())
        try {
            picker.launch(Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                setType(type)
                putExtra(Intent.EXTRA_TITLE, name)
            })
        } catch (_: ActivityNotFoundException) {
            pending = null
            notify("无法打开文件保存位置")
        }
    }

    fun onDestination(uri: Uri?) {
        val transfer = pending
        pending = null
        if (uri?.scheme != "content" || transfer == null) return
        activity.lifecycleScope.launch {
            try {
                kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { receive(transfer, uri) }
                notify("文件已保存")
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                notify("文件下载失败")
            }
        }
    }

    private suspend fun receive(transfer: Transfer, destination: Uri) = suspendCancellableCoroutine<Unit> { continuation ->
        val resolver = activity.contentResolver
        val request = Request.Builder().url(transfer.url).apply {
            if (transfer.userAgent.isNotBlank()) header("User-Agent", transfer.userAgent)
        }.build()
        val call = client.newCall(request)
        continuation.invokeOnCancellation { call.cancel() }
        call.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) = fail(e)

            override fun onResponse(call: Call, response: Response) {
                try {
                    response.use {
                        val body = response.body
                        if (!response.isSuccessful || body == null) throw IOException("HTTP ${response.code}")
                        val output = resolver.openOutputStream(destination, "wt")
                            ?: throw IOException("No output stream")
                        output.use { body.byteStream().copyTo(it) }
                    }
                } catch (error: Exception) {
                    fail(error)
                    return
                }
                continuation.resume(Unit)
            }

            private fun fail(error: Exception) {
                runCatching { DocumentsContract.deleteDocument(resolver, destination) }
                continuation.resumeWithException(error)
            }
        })
    }

    private fun notify(message: String) = Toast.makeText(activity, message, Toast.LENGTH_SHORT).show()

    private companion object {
        const val STATE_URL = "pocketDownloadUrl"
        const val STATE_AGENT = "pocketDownloadUserAgent"
        val client = com.fengkao.timetable.data.net.SharedHttp.base.newBuilder()
            .connectTimeout(15, java.util.concurrent.TimeUnit.SECONDS)
            .readTimeout(60, java.util.concurrent.TimeUnit.SECONDS)
            .writeTimeout(30, java.util.concurrent.TimeUnit.SECONDS)
            .followSslRedirects(false)
            .addNetworkInterceptor { chain ->
                val request = chain.request()
                val builder = request.newBuilder().removeHeader("Cookie")
                val url = request.url.toString()
                // 每次重定向只读取目标域的 WebView Cookie，外部 CDN 不接收 PU 会话。
                if (PocketLinks.isTrustedWebUrl(url)) {
                    CookieManager.getInstance().getCookie(url)?.let { builder.header("Cookie", it) }
                }
                chain.proceed(builder.build())
            }
            .build()
    }
}
