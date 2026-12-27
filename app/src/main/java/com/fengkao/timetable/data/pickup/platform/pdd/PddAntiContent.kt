package com.fengkao.timetable.data.pickup.platform.pdd

import android.annotation.SuppressLint
import android.content.Context
import android.os.SystemClock
import android.webkit.WebView
import android.webkit.WebViewClient
import com.fengkao.timetable.data.net.SharedHttp
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.coroutines.resume

/**
 * PDD anti-content 生成器（pdd.md §3）：App 端无 jsdom，改用**隐藏 WebView** 跑逆向出的
 * fbeZ 模块（assets/pdd/module_fbeZ.js + module_8oxB.js，与 PC Node 实测脚本同源）。
 *
 * 链路：GET api.pinduoduo.com/api/server/_stm 取 server_time → WebView 内
 * `new C({serverTime}).messagePackSync()` → ~330 字符 anti-content（实测服务端不校验完整指纹，
 * 330 字符可通过，pdd.md §3.3）。
 *
 * 线程：WebView 须在主线程创建与 evaluate；结果经 suspendCancellableCoroutine 回调。
 * 由 :app AppModule 提供（传 applicationContext），本模块保持无 Hilt 依赖。
 */
class PddAntiContent(private val context: Context) {

    private val gate = Mutex()
    private val started = AtomicBoolean(false)
    private var webView: WebView? = null
    @Volatile
    private var pageReady = CompletableDeferred<Unit>()
    @Volatile
    private var cachedHtml: String? = null
    @Volatile
    private var serverOffsetMs: Long? = null
    @Volatile
    private var serverOffsetSyncedAtElapsed: Long = 0L

    private val timeHttp by lazy {
        SharedHttp.base.newBuilder()
            .connectTimeout(5, TimeUnit.SECONDS)
            .readTimeout(5, TimeUnit.SECONDS)
            .callTimeout(6, TimeUnit.SECONDS)
            .build()
    }

    private suspend fun buildHtml(): String {
        cachedHtml?.let { return it }
        return withContext(Dispatchers.IO) {
            val ctx = context.applicationContext
            val shim = ctx.assets.open("pdd/module_8oxB.js").bufferedReader().use { it.readText() }
            val fbeZ = ctx.assets.open("pdd/module_fbeZ.js").bufferedReader().use {
                it.readText().trimStart().removePrefix("fbeZ:")
            }
            // 与 pdd/js/test_live.js 的 webpack 迷你注册表一致；genAntiContent 暴露到 window
            buildString {
                append("<html><body><script>\n")
                append("var registry={};\n")
                append("function req(key){\n")
                append("  if(registry[key]) return registry[key].exports;\n")
                append("  var mod=registry[key]={i:key,l:false,exports:{}};\n")
                append("  if(key==='8oxB'){ new Function('e','t',").append(q(shim)).append(")(mod.exports,mod); }\n")
                append("  else { var make=new Function('return ('+").append(q(fbeZ)).append("+');'); make()(mod,mod.exports,req); }\n")
                append("  mod.l=true; return mod.exports;\n")
                append("}\n")
                append("window.__ac=null; window.__acErr=null;\n")
                append("window.startAnti = function(serverTime){\n")
                append("  window.__ac=null; window.__acErr=null;\n")
                append("  try{ var C=req('fbeZ'); new C({serverTime:String(serverTime)}).messagePackSync()\n")
                append("    .then(function(v){window.__ac=String(v)},\n")
                append("          function(e){window.__acErr=String(e)}); }catch(e){window.__acErr=String(e)}\n")
                append("};\n")
                append("</script></body></html>")
            }.also { cachedHtml = it }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun ensureWebView(html: String) {
        if (webView != null) return
        if (!started.compareAndSet(false, true)) return
        var wv: WebView? = null
        try {
            val ctx = context.applicationContext
            val readySignal = CompletableDeferred<Unit>()
            pageReady = readySignal
            wv = WebView(ctx).apply {
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                settings.allowFileAccess = false
                settings.allowContentAccess = false
                webViewClient = object : WebViewClient() {
                    override fun onPageFinished(view: WebView?, url: String?) {
                        readySignal.complete(Unit)
                    }
                }
                loadDataWithBaseURL(BASE_URL, html, "text/html", "utf-8", null)
            }
            webView = wv
        } catch (e: Throwable) {
            runCatching { wv?.destroy() }
            webView = null
            started.set(false)
            throw e
        }
    }

    private fun resetFailedWebView() {
        val failed = webView
        webView = null
        started.set(false)
        pageReady = CompletableDeferred()
        if (failed != null) {
            runCatching {
                failed.stopLoading()
                failed.webViewClient = WebViewClient()
                failed.destroy()
            }
        }
    }

    /** 生成一个 anti-content（~330 字符）。每次调用串行生成，失败抛 IllegalStateException。 */
    suspend fun generate(): String = withTimeout(25_000) {
        gate.withLock {
            withTimeout(20_000) {
                if (webView == null) {
                    val html = buildHtml()
                    withContext(Dispatchers.Main) { ensureWebView(html) }
                }
                // 等待隐藏 WebView 首次 HTML/JS 解析就绪；超时立即销毁并失败，避免后续静默丢结果
                if (withTimeoutOrNull(5_000) { pageReady.await() } == null) {
                    withContext(Dispatchers.Main) { resetFailedWebView() }
                    throw IllegalStateException("anti-content WebView 初始化超时")
                }
                val serverTime = fetchServerTime()
                val wv = webView ?: error("WebView 未初始化")
                withContext(Dispatchers.Main) {
                    // evaluateJavascript 不等待 Promise：先启动异步生成，再轮询 window.__ac
                    wv.evaluateJavascript(
                        "window.startAnti(" + JSONObject.quote(serverTime) + ")",
                        null,
                    )
                    val deadline = SystemClock.elapsedRealtime() + 15_000
                    while (SystemClock.elapsedRealtime() < deadline) {
                        val (ac, err) = suspendCancellableCoroutine<Pair<String?, String?>> { cont ->
                            wv.evaluateJavascript("window.__ac+'|'+(window.__acErr||'')") { raw ->
                                if (!cont.isActive) return@evaluateJavascript
                                val s = decodeJsString(raw)
                                val parts = s.split('|', limit = 2)
                                cont.resume(
                                    parts[0].takeIf { it.isNotEmpty() && it != "null" && it.length > 50 } to
                                        parts.getOrNull(1)?.takeIf { it.isNotBlank() },
                                )
                            }
                        }
                        if (ac != null) return@withContext ac
                        if (!err.isNullOrBlank()) throw IllegalStateException("anti-content 生成失败: $err")
                        delay(150)
                    }
                    throw IllegalStateException("anti-content 生成超时")
                }
            }
        }
    }

    /** GET api.pinduoduo.com/api/server/_stm → 缓存 5 分钟时钟偏移，失败退回本地时钟。 */
    private suspend fun fetchServerTime(): String {
        val elapsed = SystemClock.elapsedRealtime()
        val cachedOffset = serverOffsetMs
        if (cachedOffset != null && (elapsed - serverOffsetSyncedAtElapsed) in 0L until SERVER_TIME_CACHE_MS) {
            return (System.currentTimeMillis() + cachedOffset).toString()
        }
        return withContext(Dispatchers.IO) {
            try {
                val req = Request.Builder().url("https://api.pinduoduo.com/api/server/_stm").get().build()
                timeHttp.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) error("HTTP ${resp.code}")
                    val raw = JSONObject(resp.body?.string().orEmpty()).optString("server_time")
                    val serverMs = raw.toLongOrNull() ?: error("invalid server_time")
                    serverOffsetMs = serverMs - System.currentTimeMillis()
                    serverOffsetSyncedAtElapsed = SystemClock.elapsedRealtime()
                    serverMs.toString()
                }
            } catch (_: Exception) {
                System.currentTimeMillis().toString()
            }
        }
    }

    private fun q(s: String): String = JSONObject.quote(s)

    private companion object {
        const val BASE_URL = "https://mdkd.pinduoduo.com/weixin/package" // pdd.md §3.3：URL 上下文必须一致
        const val SERVER_TIME_CACHE_MS = 5 * 60_000L

        fun decodeJsString(raw: String?): String {
            if (raw.isNullOrBlank() || raw == "null") return ""
            return try {
                JSONArray("[$raw]").getString(0)
            } catch (_: Exception) {
                raw.trim().removeSurrounding("\"")
            }
        }
    }
}
