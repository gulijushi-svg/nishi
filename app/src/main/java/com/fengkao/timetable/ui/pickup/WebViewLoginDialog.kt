package com.fengkao.timetable.ui.pickup

import com.fengkao.timetable.data.pickup.StationLease
import androidx.compose.runtime.saveable.rememberSaveable
import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.SecureFlagPolicy
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.platform.api.acceptsLoginUrl
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive

@Composable
internal fun WebViewLoginDialog(
    platform: Platform,
    loginUrl: String,
    state: MineUiState,
    vm: PickupAccountViewModel,
    onDismiss: () -> Unit,
) {
    if (!platform.acceptsLoginUrl(loginUrl)) {
        AlertDialog(
            onDismissRequest = onDismiss,
            title = { Text("无法打开登录页") },
            text = { Text("登录地址无效，请关闭后重新登录。") },
            confirmButton = { TextButton(onClick = onDismiss) { Text("关闭") } },
        )
        return
    }
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val pdd = platform == Platform.PDD
    val fullLogin = !pdd && state.tbRiskIsFullLogin
    val profiles = remember { StationWebSession.supportsProfiles() }
    val candidate = if (fullLogin && (profiles || android.os.Build.VERSION.SDK_INT >= 28)) {
        val handle = rememberSaveable(loginUrl) {
            StationLease.fresh(StationWebSession.current(vm.stationAccount)).value
        }
        StationLease.parse(handle)
    } else null
    if (candidate != null && !profiles) {
        IsolatedTaobaoLogin(candidate, vm, onDismiss)
        return
    }
    val page = remember(platform, loginUrl, candidate) {
        try {
            LoginPage(WebView(context), platform, loginUrl, if (pdd) emptyList() else state.tbWebviewCookies, candidate)
        } catch (_: RuntimeException) {
            null
        }
    }
    if (page == null) {
        AlertDialog(
            onDismissRequest = onDismiss,
            title = { Text("无法打开登录页") },
            text = { Text("系统网页组件暂不可用。请启用或更新 Android System WebView 后重新登录。") },
            confirmButton = { TextButton(onClick = onDismiss) { Text("关闭") } },
        )
        return
    }
    var error by remember(page) { mutableStateOf<String?>(null) }
    DisposableEffect(page) {
        page.open()
        onDispose { page.close() }
    }
    LaunchedEffect(page, lifecycle) {
        var delivered = false
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (isActive && !delivered) {
                delay(1200)
                if (!page.ready) continue
                val header = page.cookies()
                val values = cookieValues(header)
                if (pdd) {
                    val cred = vm.pddDetectLogin(values) ?: continue
                    delivered = true
                    vm.onPddWebViewCredential(cred)
                } else if (!values["unb"].isNullOrBlank() && !values["cookie2"].isNullOrBlank() &&
                    (fullLogin || values["unb"] != page.initialUser || page.leftVerification)
                ) {
                    delivered = true
                    vm.tbRiskCheckPassed(header, page.releaseForVerification())
                }
            }
        }
    }
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false, securePolicy = SecureFlagPolicy.SecureOn),
    ) {
        Surface(Modifier.fillMaxWidth(0.95f).fillMaxHeight(0.88f), shape = MaterialTheme.shapes.large) {
            Column {
                Row(Modifier.fillMaxWidth().padding(start = 16.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                    Text(if (fullLogin) "淘宝网页登录" else "${platform.label}安全验证", Modifier.weight(1f))
                    TextButton(onClick = { page.webView.reload() }) { Text("刷新") }
                    TextButton(onClick = onDismiss) { Text("关闭") }
                }
                if (fullLogin) {
                    Text(
                        "请核对收件账号。登录完成后会自动返回泥石。",
                        Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (pdd) {
                    Row {
                        TextButton(onClick = {
                            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(loginUrl))) }
                                .onFailure { error = "未找到可用浏览器" }
                        }) { Text("浏览器打开") }
                        TextButton(onClick = vm::pddManualFinishVerify, enabled = !state.busy) { Text("已完成验证，继续登录") }
                    }
                } else if (!fullLogin) {
                    TextButton(onClick = vm::openTaobaoWebLogin) { Text("改用淘宝网页登录") }
                }
                (error ?: page.error)?.let { Text(it, Modifier.padding(12.dp), color = MaterialTheme.colorScheme.error) }
                key(page) { AndroidView({ page.webView }, Modifier.fillMaxWidth().weight(1f)) }
            }
        }
    }
}

private fun cookieValues(header: String): Map<String, String> = header.split(';')
    .filter { '=' in it }.associate { it.substringBefore('=').trim() to it.substringAfter('=').trim() }

/** 只清理当前快递登录环境。旧版 WebView 共用的教务、学习通等 Cookie 必须保留。 */
@SuppressLint("SetJavaScriptEnabled")
private class LoginPage(
    val webView: WebView,
    private val platform: Platform,
    private val loginUrl: String,
    private val preset: List<Pair<String, String>>,
    private val stationLogin: StationLease?,
) {
    private val isolated = WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)
    private var released = false
    private val manager = stationLogin?.let { StationWebSession.prepare(webView, it) } ?: if (
        WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)
    ) {
        WebViewCompat.setProfile(webView, "pickup-${platform.name}")
        WebViewCompat.getProfile(webView).cookieManager
    } else CookieManager.getInstance()
    private val source = if (platform == Platform.PDD) loginUrl else "https://www.taobao.com/"
    private var closed = false
    var initialUser: String? = null
        private set
    var ready = false
        private set
    var leftVerification = false
        private set
    var error by mutableStateOf<String?>(null)
        private set

    init {
        webView.isSaveEnabled = false
        webView.isSaveFromParentEnabled = false
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = WebSettings.LOAD_NO_CACHE
            useWideViewPort = true
            loadWithOverviewMode = true
            userAgentString = StationWeb.cleanUserAgent(userAgentString)
        }
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                request.isForMainFrame && !platform.acceptsLoginUrl(request.url.toString())

            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                ready = false
                error = null
                if (!platform.acceptsLoginUrl(url)) {
                    view.stopLoading()
                    error = "已阻止跳转到非平台登录页"
                }
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (closed || error != null || !platform.acceptsLoginUrl(url) || url != view.url) return
                val uri = Uri.parse(url)
                leftVerification = uri.host != "login.m.taobao.com" && !uri.path.orEmpty().contains("/iv/")
                ready = true
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, failure: android.webkit.WebResourceError) {
                if (request.isForMainFrame && !closed) {
                    ready = false
                    error = "页面加载失败，请检查网络后刷新"
                }
            }

            override fun onReceivedHttpError(
                view: WebView,
                request: WebResourceRequest,
                response: android.webkit.WebResourceResponse,
            ) {
                if (!request.isForMainFrame || closed) return
                ready = false
                error = if (response.statusCode == 429) "请求过于频繁，请稍后再试" else "登录页暂时不可用，请稍后刷新"
            }
        }
    }

    // 等 Compose 关闭旧弹窗后再重置共享的同平台 WebView 环境，避免误删新会话。
    fun open() {
        if (stationLogin != null) {
            try {
                StationWebSession.attach(webView, stationLogin) { if (!closed) start() }
            } catch (_: RuntimeException) {
                error = "无法准备独立登录页，请关闭后更新系统网页组件"
            }
        }
        else if (isolated) manager.removeAllCookies { if (!closed) start() }
        else {
            clearPlatformCookies()
            start()
        }
    }

    fun releaseForVerification(): StationLease? = stationLogin?.also {
        manager.flush()
        released = true
    }

    fun cookies(): String = manager.getCookie(source).orEmpty()

    private fun start() {
        val valid = preset.filter { (origin, _) -> platform.acceptsLoginUrl(origin) }
        if (valid.isEmpty()) {
            initialUser = cookieValues(cookies())["unb"]
            if (!closed) webView.loadUrl(loginUrl)
            return
        }
        val remaining = java.util.concurrent.atomic.AtomicInteger(valid.size)
        valid.forEach { (origin, cookie) ->
            manager.setCookie(origin, cookie) {
                if (remaining.decrementAndGet() == 0 && !closed) {
                    initialUser = cookieValues(cookies())["unb"]
                    webView.loadUrl(loginUrl)
                }
            }
        }
    }

    private fun clearPlatformCookies() {
        val domain = if (platform == Platform.PDD) "yangkeduo.com" else "taobao.com"
        val origins = if (platform == Platform.PDD) listOf(source)
            else listOf(source, loginUrl, "https://login.m.taobao.com/", "https://passport.taobao.com/")
        for (origin in origins.distinct()) {
            for (name in cookieValues(manager.getCookie(origin).orEmpty()).keys) {
                val expiry = "$name=; Max-Age=0; Path=/; Secure"
                manager.setCookie(origin, expiry)
                manager.setCookie(origin, "$expiry; Domain=$domain")
            }
        }
    }

    fun close() {
        closed = true
        ready = false
        val ctx = webView.context
        webView.stopLoading()
        webView.webViewClient = WebViewClient()
        (webView.parent as? android.view.ViewGroup)?.removeView(webView)
        webView.destroy()
        val lease = stationLogin
        if (lease != null) {
            if (!released && ctx.findActivity()?.isChangingConfigurations != true) {
                runCatching { StationWebSession.release(ctx, lease) }
            }
        } else if (isolated) manager.removeAllCookies(null) else clearPlatformCookies()
    }
}

/** The private process has no app graph or shared campus CookieManager. Only the official
 * Taobao login is opened here. Browsing the station is a separate, read-free screen. */
@Composable
internal fun PrivateTaobaoLogin(slot: StationLease, onDismiss: () -> Unit, onSuccess: (String) -> Unit) {
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val page = remember(slot) {
        runCatching {
            LoginPage(WebView(context), Platform.TAOBAO, "https://login.m.taobao.com/login.htm", emptyList(), slot)
        }.getOrNull()
    }
    if (page == null) {
        AlertDialog(onDismissRequest = onDismiss, title = { Text("无法打开淘宝登录页") },
            confirmButton = { TextButton(onClick = onDismiss) { Text("返回") } })
        return
    }
    DisposableEffect(page) {
        page.open()
        onDispose { page.close() }
    }
    LaunchedEffect(page, lifecycle) {
        var sent = false
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (isActive && !sent) {
                delay(1200)
                if (!page.ready) continue
                val header = page.cookies()
                val values = cookieValues(header)
                if (!values["unb"].isNullOrBlank() && !values["cookie2"].isNullOrBlank()) {
                    sent = true
                    page.releaseForVerification()
                    onSuccess(header)
                }
            }
        }
    }
    Surface(Modifier.fillMaxSize()) {
        Column(Modifier.safeDrawingPadding().imePadding()) {
            Row(Modifier.fillMaxWidth().padding(start = 16.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                Text("淘宝网页登录", Modifier.weight(1f))
                TextButton(onClick = { page.webView.reload() }) { Text("刷新") }
                TextButton(onClick = onDismiss) { Text("关闭") }
            }
            Text("请核对收件账号。登录完成后会自动返回泥石。", Modifier.padding(horizontal = 16.dp),
                style = MaterialTheme.typography.bodySmall)
            page.error?.let { Text(it, Modifier.padding(12.dp), color = MaterialTheme.colorScheme.error) }
            AndroidView({ page.webView }, Modifier.fillMaxWidth().weight(1f))
        }
    }
}
