package com.fengkao.timetable.ui.pocket

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import com.fengkao.timetable.TimetableApp
import com.fengkao.timetable.data.pocket.classWebUrl

class WebActivity : ComponentActivity() {
    private var web: WebView? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val session = (application as TimetableApp).container.pocket.session
        val title = intent.getStringExtra(EXTRA_TITLE).orEmpty().ifBlank { "PU口袋" }
        val raw = intent.getStringExtra(EXTRA_URL).orEmpty()
        val url = classWebUrl(raw, session.lutToken, session.goId.ifBlank { session.schoolGoId })

        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val bar = TextView(this).apply {
            text = title
            setTextColor(Color.parseColor("#1C1B1F"))
            textSize = 18f
            setPadding(48, 36, 48, 24)
            setOnClickListener { finish() }
        }
        val progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100 }
        val view = WebView(this)
        web = view
        val settings = view.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.cacheMode = android.webkit.WebSettings.LOAD_DEFAULT
        settings.userAgentString = settings.userAgentString + " puapp/7.1.39"
        view.addJavascriptInterface(
            Bridge(
                token = session.lutToken,
                sid = session.goId.ifBlank { session.schoolGoId },
                uid = session.uid,
                oauth = session.oauthToken,
                secret = session.oauthSecret,
                finish = { runOnUiThread { finish() } },
            ),
            "Android",
        )
        view.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                progress.progress = newProgress
                progress.visibility = if (newProgress >= 100) android.view.View.GONE else android.view.View.VISIBLE
            }
        }
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val scheme = request?.url?.scheme ?: return false
                return scheme != "http" && scheme != "https"
            }
        }
        root.addView(bar, LinearLayout.LayoutParams(MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
        root.addView(progress, LinearLayout.LayoutParams(MATCH_PARENT, 8))
        root.addView(view, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        setContentView(root)
        if (url.isBlank()) {
            bar.text = "没有可打开的页面"
        } else {
            view.loadUrl(url)
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val page = web
                if (page != null && page.canGoBack()) page.goBack() else finish()
            }
        })
    }

    override fun onDestroy() {
        web?.destroy()
        web = null
        super.onDestroy()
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

    companion object {
        private const val EXTRA_URL = "url"
        private const val EXTRA_TITLE = "title"

        fun open(context: Context, url: String, title: String) {
            context.startActivity(Intent(context, WebActivity::class.java).putExtra(EXTRA_URL, url).putExtra(EXTRA_TITLE, title))
        }
    }
}
