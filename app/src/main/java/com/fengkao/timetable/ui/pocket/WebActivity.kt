package com.fengkao.timetable.ui.pocket

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.fengkao.timetable.TimetableApp
import com.fengkao.timetable.data.pocket.PocketLinks
import com.fengkao.timetable.data.pocket.PocketWebSession
import com.fengkao.timetable.data.pocket.classWebUrl
import com.fengkao.timetable.ui.theme.CardWhite
import com.fengkao.timetable.ui.theme.Hairline
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkMid as ThemeInkMid
import com.fengkao.timetable.ui.theme.SageBg
import com.fengkao.timetable.ui.theme.TimetableTheme
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import org.json.JSONObject

/**
 * 仅承载 pocketuni.net（HTTPS）及其子域可信 H5 页面的内置浏览器。
 * 任何非 PocketUni 域名都会转交系统浏览器，绝不将 PU 口袋会话 Bridge 暴露给第三方页面。
 */
class WebActivity : ComponentActivity() {
    private val repository get() = (application as TimetableApp).container.pocket
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var downloads: PocketWebDownloads? = null
    private val chooseFiles = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val callback = fileCallback
        fileCallback = null
        val files = if (result.resultCode == RESULT_OK) {
            result.data?.let { data ->
                val multiple = data.clipData
                if (multiple != null) {
                    (0 until multiple.itemCount).mapNotNull { multiple.getItemAt(it).uri }
                } else {
                    listOfNotNull(data.data)
                }
            }.orEmpty().filter { it.scheme == "content" }.toTypedArray()
        } else {
            emptyArray()
        }
        callback?.onReceiveValue(files.takeIf { it.isNotEmpty() })
    }
    private val saveFile = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        downloads?.onDestination(result.data?.data.takeIf { result.resultCode == RESULT_OK })
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        downloads = PocketWebDownloads(this, saveFile, savedInstanceState)
        val session = repository.webSession()
        val title = intent.getStringExtra(EXTRA_TITLE).orEmpty().ifBlank { "PU口袋" }
        val raw = intent.getStringExtra(EXTRA_URL).orEmpty().trim()
        val trusted = PocketLinks.isTrustedWebUrl(raw)
        val url = if (trusted) classWebUrl(raw, session.token, session.sid) else ""

        setContent {
            TimetableTheme {
                PocketWebScreen(
                    title = title,
                    url = url,
                    session = session,
                    onOpenExternal = { externalUri -> openExternally(this, externalUri) },
                    onClose = { finish() },
                )
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        downloads?.saveState(outState)
    }

    private fun installBridge(web: WebView, session: PocketWebSession, onClose: () -> Unit) {
        val origins = PocketLinks.trustedOrigins
        WebViewCompat.addWebMessageListener(web, "pocketNative", origins) { view, message, origin, isMainFrame, _ ->
            val currentSession = repository.webSession()
            if (!isMainFrame || !PocketLinks.isTrustedWebUrl(origin.toString()) ||
                !PocketLinks.isTrustedWebUrl(view.url) ||
                session.token != currentSession.token ||
                (session.uid.isNotBlank() && session.uid != currentSession.uid)
            ) return@addWebMessageListener
            val body = message.data?.let { runCatching { JSONObject(it) }.getOrNull() }
                ?: return@addWebMessageListener
            when (body.optString("action")) {
                "closeWeb" -> onClose()
                "jsLogout" -> {
                    if (session.token.isNotEmpty() && currentSession.token == session.token) {
                        Thread {
                            repository.logout()
                            runCatching {
                                android.webkit.CookieManager.getInstance().removeAllCookies(null)
                                android.webkit.CookieManager.getInstance().flush()
                            }
                        }.start()
                        runCatching { android.webkit.WebStorage.getInstance().deleteAllData() }
                    }
                    onClose()
                }
                "downloadFile" -> {
                    val raw = body.optString("url").trim()
                    val target = raw.takeIf { it.isNotEmpty() }?.let { view.url?.toHttpUrlOrNull()?.resolve(it) }
                    if (target == null) {
                        Toast.makeText(this, "文件下载失败", Toast.LENGTH_SHORT).show()
                    } else {
                        downloads?.save(
                            url = target.toString(),
                            userAgent = view.settings.userAgentString,
                            filename = body.optString("filename"),
                        )
                    }
                }
            }
        }
        WebViewCompat.addDocumentStartJavaScript(
            web,
            """
            (function() {
                if (window.top !== window || !window.pocketNative) return;
                function send(action, url, filename) {
                    window.pocketNative.postMessage(JSON.stringify({action: action, url: url, filename: filename}));
                }
                window.Android = {
                    getNewToken: function() { return ${JSONObject.quote(session.token)}; },
                    getSid: function() { return ${JSONObject.quote(session.sid)}; },
                    getNewUid: function() { return ${JSONObject.quote(session.uid)}; },
                    getUid: function() { return ${JSONObject.quote(session.uid)}; },
                    getToken: function() { return ${JSONObject.quote(session.oauthToken)}; },
                    getSecretToken: function() { return ${JSONObject.quote(session.oauthSecret)}; },
                    getPuVersion: function() { return "7.1.39"; },
                    getPuVersionCode: function() { return "7139"; },
                    getOSVersion: function() { return "Android"; },
                    closeWeb: function() { send("closeWeb"); },
                    jsLogout: function() { send("jsLogout"); },
                    downloadFile: function(url, filename) { send("downloadFile", String(url || ""), String(filename || "")); }
                };
            })();
            """.trimIndent(),
            origins,
        )
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Composable
    private fun PocketWebScreen(
        title: String,
        url: String,
        session: PocketWebSession,
        onOpenExternal: (Uri) -> Unit,
        onClose: () -> Unit,
    ) {
        var progress by remember { mutableIntStateOf(0) }
        val bridgeSupported = remember {
            WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) &&
                WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
        }
        val canLoad = url.isNotBlank() && bridgeSupported
        val webView = remember(canLoad, url) {
            if (!canLoad) null
            else WebView(this).apply {
                settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    useWideViewPort = true
                    loadWithOverviewMode = true
                    allowFileAccess = false
                    allowContentAccess = false
                    mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                    cacheMode = WebSettings.LOAD_DEFAULT
                    userAgentString = "$userAgentString puapp/7.1.39"
                }
                webChromeClient = object : WebChromeClient() {
                    override fun onProgressChanged(view: WebView?, newProgress: Int) {
                        progress = newProgress
                    }

                    override fun onShowFileChooser(
                        webView: WebView,
                        callback: ValueCallback<Array<Uri>>,
                        params: FileChooserParams,
                    ): Boolean {
                        fileCallback?.onReceiveValue(null)
                        fileCallback = callback
                        try {
                            val chooser = params.createIntent()
                            if (params.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                                chooser.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                            }
                            chooseFiles.launch(chooser)
                        } catch (_: ActivityNotFoundException) {
                            fileCallback = null
                            callback.onReceiveValue(null)
                            Toast.makeText(this@WebActivity, "无法打开文件选择器", Toast.LENGTH_SHORT).show()
                        }
                        return true
                    }
                }
                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                        val target = request?.url ?: return true
                        val targetText = target.toString()
                        if (PocketLinks.isTrustedWebUrl(targetText)) return false
                        val scheme = target.scheme?.lowercase().orEmpty()
                        if (request.isForMainFrame && (scheme == "http" || scheme == "https")) {
                            onOpenExternal(target)
                        }
                        return true
                    }
                }
                setDownloadListener { target, agent, disposition, mimeType, _ ->
                    downloads?.save(target, agent, URLUtil.guessFileName(target, disposition, mimeType), mimeType)
                }
                installBridge(this, session, onClose)
                loadUrl(url)
            }
        }

        DisposableEffect(webView) {
            onDispose {
                fileCallback?.onReceiveValue(null)
                fileCallback = null
                webView?.apply {
                    stopLoading()
                    runCatching { WebViewCompat.removeWebMessageListener(this, "pocketNative") }
                    webChromeClient = null
                    webViewClient = WebViewClient()
                    setDownloadListener(null)
                    (parent as? android.view.ViewGroup)?.removeView(this)
                    destroy()
                }
            }
        }

        BackHandler {
            if (webView?.canGoBack() == true) webView.goBack() else onClose()
        }

        Column(
            Modifier
                .fillMaxSize()
                .background(SageBg)
                .statusBarsPadding()
                .navigationBarsPadding()
                .imePadding(),
        ) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .background(CardWhite)
                    .padding(horizontal = 4.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                IconButton(onClick = { if (webView?.canGoBack() == true) webView.goBack() else onClose() }) {
                    Icon(Icons.AutoMirrored.Outlined.ArrowBack, "返回", tint = InkDark)
                }
                Text(
                    title,
                    color = InkDark,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                if (webView != null) {
                    IconButton(onClick = { webView.reload() }) {
                        Icon(Icons.Outlined.Refresh, "刷新", tint = ThemeInkMid)
                    }
                }
                IconButton(onClick = onClose) {
                    Icon(Icons.Outlined.Close, "关闭", tint = ThemeInkMid)
                }
            }
            if (progress in 1..99) {
                LinearProgressIndicator(
                    progress = { progress / 100f },
                    modifier = Modifier.fillMaxWidth(),
                )
            } else {
                HorizontalDivider(thickness = 0.5.dp, color = Hairline)
            }
            if (webView == null) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    val message = if (url.isBlank()) "仅支持在内置页面打开 PU 口袋官方链接"
                        else "请更新 Android System WebView 后重试"
                    Text(message, color = ThemeInkMid, fontSize = 14.sp)
                }
            } else {
                AndroidView(factory = { webView }, modifier = Modifier.fillMaxSize())
            }
        }
    }

    companion object {
        private const val EXTRA_URL = "url"
        private const val EXTRA_TITLE = "title"

        fun open(context: Context, url: String, title: String) {
            val trimmed = url.trim()
            if (trimmed.isEmpty()) return
            if (!PocketLinks.isTrustedWebUrl(trimmed)) {
                openExternally(context, Uri.parse(trimmed))
                return
            }
            val intent = Intent(context, WebActivity::class.java)
                .putExtra(EXTRA_URL, trimmed)
                .putExtra(EXTRA_TITLE, title)
            if (context !is android.app.Activity) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
        }

        private fun openExternally(context: Context, uri: Uri) {
            val scheme = uri.scheme?.lowercase().orEmpty()
            if (scheme != "http" && scheme != "https") return
            runCatching {
                val intent = Intent(Intent.ACTION_VIEW, uri)
                if (context !is android.app.Activity) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(intent)
            }
        }
    }
}
