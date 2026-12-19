package com.fengkao.timetable.ui.pickup

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.platform.api.acceptsLoginUrl
import android.widget.LinearLayout
import android.widget.TextView

/** 顺丰验证结果只由当前 Activity 的本地顶层页面返回。 */
class CaptchaActivity : Activity() {
    companion object {
        const val RESULT_DATA = "captcha_result"
        private const val ORIGIN = "https://appassets.androidplatform.net"
    }

    private var page: WebView? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            android.widget.Toast.makeText(this, "请更新系统 WebView 后重试", android.widget.Toast.LENGTH_LONG).show()
            return finish()
        }
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
        val dm = resources.displayMetrics
        val dp = dm.density

        // 半透明遮罩全屏，居中一张圆角卡片（对话框式）
        val root = android.widget.FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#88000000"))
        }
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = android.graphics.drawable.GradientDrawable().apply {
                setColor(Color.WHITE)
                cornerRadius = 16 * dp
            }
        }
        val header = TextView(this).apply {
            text = "安全验证"
            setTextColor(Color.parseColor("#1C1B1F"))
            textSize = 16f
            gravity = Gravity.CENTER
            setPadding((24 * dp).toInt(), (16 * dp).toInt(), (24 * dp).toInt(), (4 * dp).toInt())
        }
        val subtitle = TextView(this).apply {
            text = "完成验证后将自动向该手机号发送短信验证码"
            setTextColor(Color.parseColor("#5A5A5F"))
            textSize = 12f
            gravity = Gravity.CENTER
            setPadding((24 * dp).toInt(), 0, (24 * dp).toInt(), (8 * dp).toInt())
        }
        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        val webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            WebViewCompat.addWebMessageListener(this, "AndroidCaptcha", setOf(ORIGIN)) { view, message, _, mainFrame, _ ->
                if (!mainFrame || isFinishing || !Platform.SF.acceptsLoginUrl(view.url.orEmpty())) {
                    return@addWebMessageListener
                }
                val result = message.data?.takeIf { it.length in 1..16_384 } ?: return@addWebMessageListener
                setResult(RESULT_OK, Intent().putExtra(RESULT_DATA, result))
                finish()
            }
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: android.webkit.WebResourceRequest): Boolean =
                    request.isForMainFrame && !Platform.SF.acceptsLoginUrl(request.url.toString())

                override fun shouldInterceptRequest(view: WebView, request: android.webkit.WebResourceRequest) =
                    assetLoader.shouldInterceptRequest(request.url)
            }
            loadUrl("$ORIGIN/assets/sf_geetest.html")
        }
        page = webView
        card.addView(header)
        card.addView(subtitle)
        card.addView(
            webView,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                (dm.heightPixels * 0.42f).toInt(),
            ).apply { setMargins((16 * dp).toInt(), 0, (16 * dp).toInt(), (16 * dp).toInt()) },
        )
        root.addView(
            card,
            android.widget.FrameLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply {
                gravity = Gravity.CENTER
                setMargins((20 * dp).toInt(), 0, (20 * dp).toInt(), 0)
            },
        )
        setContentView(root)
    }

    override fun onDestroy() {
        page?.let { view ->
            (view.parent as? android.view.ViewGroup)?.removeView(view)
            view.stopLoading()
            view.destroy()
        }
        page = null
        super.onDestroy()
    }
}
