package com.fengkao.timetable.ui.pocket

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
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

/**
 * 仅承载 pocketuni.net（HTTPS）及其子域可信 H5 页面的内置浏览器。
 * 任何非 PocketUni 域名都会转交系统浏览器，绝不将 PU 口袋会话 Bridge 暴露给第三方页面。
 */
class WebActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val session = (application as TimetableApp).container.pocket.webSession()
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

    private class Bridge(
        private val token: String,
        private val sid: String,
        private val uid: String,
        private val oauth: String,
        private val secret: String,
        private val finish: () -> Unit,
    ) {
        @JavascriptInterface fun getNewToken(): String = token
        @JavascriptInterface fun getSid(): String = sid
        @JavascriptInterface fun getNewUid(): String = uid
        @JavascriptInterface fun getUid(): String = uid
        @JavascriptInterface fun getToken(): String = oauth
        @JavascriptInterface fun getSecretToken(): String = secret
        @JavascriptInterface fun getPuVersion(): String = "7.1.39"
        @JavascriptInterface fun getPuVersionCode(): String = "7139"
        @JavascriptInterface fun getOSVersion(): String = "Android"
        @JavascriptInterface fun closeWeb() = finish()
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
        val webView = remember {
            WebView(this).apply {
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
                if (url.isNotBlank() && PocketLinks.isTrustedWebUrl(url)) {
                    addJavascriptInterface(
                        Bridge(
                            token = session.token,
                            sid = session.sid,
                            uid = session.uid,
                            oauth = session.oauthToken,
                            secret = session.oauthSecret,
                            finish = { runOnUiThread { onClose() } },
                        ),
                        "Android",
                    )
                }
                webChromeClient = object : WebChromeClient() {
                    override fun onProgressChanged(view: WebView?, newProgress: Int) {
                        progress = newProgress
                    }
                }
                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                        val target = request?.url ?: return true
                        val targetText = target.toString()
                        if (PocketLinks.isTrustedWebUrl(targetText)) return false
                        val scheme = target.scheme?.lowercase().orEmpty()
                        if (scheme == "http" || scheme == "https") {
                            onOpenExternal(target)
                        }
                        return true
                    }
                }
                if (url.isNotBlank()) loadUrl(url)
            }
        }

        DisposableEffect(webView) {
            onDispose {
                webView.removeJavascriptInterface("Android")
                webView.stopLoading()
                webView.destroy()
            }
        }

        BackHandler {
            if (webView.canGoBack()) webView.goBack() else onClose()
        }

        Column(
            Modifier
                .fillMaxSize()
                .background(SageBg)
                .statusBarsPadding()
                .navigationBarsPadding(),
        ) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .background(CardWhite)
                    .padding(horizontal = 4.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                IconButton(onClick = { if (webView.canGoBack()) webView.goBack() else onClose() }) {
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
                if (url.isNotBlank()) {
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
            if (url.isBlank()) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Text("仅支持在内置页面打开 PU 口袋官方链接", color = ThemeInkMid, fontSize = 14.sp)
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
