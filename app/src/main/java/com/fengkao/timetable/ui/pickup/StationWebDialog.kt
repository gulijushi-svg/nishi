package com.fengkao.timetable.ui.pickup

import android.annotation.SuppressLint
import android.content.Context
import android.os.Build
import android.webkit.CookieManager
import android.webkit.WebStorage
import com.fengkao.timetable.TimetableApp
import android.graphics.Bitmap
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.SecureFlagPolicy
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.webkit.Profile
import androidx.webkit.ProfileStore
import androidx.webkit.WebStorageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.io.ByteArrayInputStream

/**
 * Let the official pages reuse a verified Taobao web login via WebView's own site rules.
 * The station UI never reads or injects cookies, scripts or credentials. A new login gets
 * a clean, separate profile until verified, so cancellation cannot replace an active user.
 */
internal object StationWebSession {
    private var profile: Profile? = null
    private var owner: Long? = null
    private var generation = 0L

    private const val FIRST = "pickup-station-web"
    private const val SECOND = "pickup-station-alt"

    fun beginLogin(view: WebView): Profile {
        val fresh = if (profile?.name == FIRST) SECOND else FIRST
        WebViewCompat.setProfile(view, fresh)
        return WebViewCompat.getProfile(view)
    }

    fun finishLogin(candidate: Profile, account: Long?) {
        if (account == null) {
            runCatching { reset(candidate) {} }
            return
        }
        generation++
        profile = candidate
        owner = account
    }

    private fun separateDirectory(view: WebView) =
        (view.context.applicationContext as? TimetableApp)?.stationDirectoryReady == true

    fun closePrivateWindow(view: WebView) {
        if (!separateDirectory(view)) return
        WebStorage.getInstance().deleteAllData()
        CookieManager.getInstance().removeAllCookies(null)
    }

    fun attach(view: WebView, account: Long?, ready: () -> Unit) {
        // Never clear the default WebView data of the main process (campus services).
        if (separateDirectory(view)) {
            WebStorage.getInstance().deleteAllData()
            val manager = CookieManager.getInstance()
            manager.setAcceptThirdPartyCookies(view, true)
            manager.removeAllCookies { ready() }
            return
        }
        check(WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE))
        WebViewCompat.setProfile(view, profile?.name ?: FIRST)
        val current = WebViewCompat.getProfile(view)
        profile = current
        current.cookieManager.setAcceptThirdPartyCookies(view, true)
        val ticket = ++generation
        if (account != null && account == owner) {
            ready()
            return
        }
        owner = null
        reset(current) {
            if (ticket == generation) {
                owner = account
                ready()
            }
        }
    }

    fun forget() {
        owner = null
        generation++
        val existing = profile ?: return
        profile = null
        runCatching { reset(existing) {} }
    }

    fun signOut() {
        // Explicit logout also cleans private profiles left behind by a killed process.
        owner = null
        profile = null
        generation++
        runCatching {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
                val store = ProfileStore.getInstance()
                listOf(FIRST, SECOND).forEach { slot ->
                    store.getProfile(slot)?.let { reset(it) {} }
                }
            }
        }
    }

    fun reset(profile: Profile, done: () -> Unit) {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DELETE_BROWSING_DATA)) {
            WebStorageCompat.deleteBrowsingData(profile.webStorage, Runnable { done() })
        } else {
            profile.webStorage.deleteAllData()
            profile.cookieManager.removeAllCookies { done() }
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
private class StationBrowser(private val view: WebView, val account: Long?) {
    private var closed = false
    private var prepared = false
    var entry by mutableStateOf(StationWeb.CAINIAO)
        private set
    var origin by mutableStateOf("")
        private set
    var loading by mutableStateOf(true)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var blocked by mutableStateOf(false)
        private set
    val webView get() = view

    fun start() {
        StationWebSession.attach(view, account) {
            if (closed) return@attach
            view.settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                allowFileAccess = false
                allowContentAccess = false
                setGeolocationEnabled(false)
                javaScriptCanOpenWindowsAutomatically = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                cacheMode = WebSettings.LOAD_NO_CACHE
                useWideViewPort = true
                loadWithOverviewMode = true
            }
            view.isSaveEnabled = false
            view.isSaveFromParentEnabled = false
            view.webChromeClient = android.webkit.WebChromeClient()
            view.importantForAutofill = android.view.View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
            view.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    if (closed) return true
                    val deny = if (request.isForMainFrame) StationWeb.host(request.url.toString()) == null
                        else request.url.scheme !in listOf("https", "about", "data", "blob")
                    if (deny && request.isForMainFrame && request.hasGesture()) blocked = true
                    return deny
                }

                // Form POSTs may bypass shouldOverrideUrlLoading. Never launch an external activity.
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                    if (request.isForMainFrame && StationWeb.host(request.url.toString()) == null)
                        WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(byteArrayOf()))
                    else null

                override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                    if (closed) return
                    val host = StationWeb.host(url)
                    if (host == null) {
                        view.stopLoading()
                        fail("已阻止跳转，请返回官方入口")
                        return
                    }
                    origin = host
                    error = null
                    blocked = false
                    loading = true
                }

                override fun onPageFinished(view: WebView, url: String) {
                    if (closed || url != view.url) return
                    val host = StationWeb.host(url) ?: return
                    origin = host
                    loading = false
                }

                override fun onReceivedError(view: WebView, request: WebResourceRequest, failure: WebResourceError) {
                    if (request.isForMainFrame && !closed) fail("网页加载失败，请检查网络或切换上方入口")
                }

                override fun onReceivedHttpError(
                    view: WebView, request: WebResourceRequest, response: WebResourceResponse,
                ) {
                    if (!request.isForMainFrame || closed) return
                    fail(if (response.statusCode == 429) "访问过于频繁，请稍后再试" else "官方页面暂时不可用，请稍后重试")
                }
            }
            prepared = true
            open(entry)
        }
    }

    fun fail(reason: String) {
        error = reason
        loading = false
    }

    fun open(target: StationWeb) {
        entry = target
        if (!prepared || closed) return
        error = null
        blocked = false
        origin = StationWeb.host(target.url).orEmpty()
        loading = true
        view.loadUrl(target.url)
    }

    fun back(close: () -> Unit) {
        if (!closed && view.canGoBack()) {
            blocked = false
            error = null
            view.goBack()
        } else close()
    }

    fun close() {
        closed = true
        view.stopLoading()
        StationWebSession.closePrivateWindow(view)
        view.destroy()
        if (account == null) StationWebSession.forget()
    }
}

@Composable
internal fun StationWebDialog(account: Long?, onClose: () -> Unit, onCheck: (() -> Unit)? = null) {
    val profiles = remember {
        runCatching { WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE) }.getOrDefault(false)
    }
    if (!profiles && Build.VERSION.SDK_INT >= 28) {
        IsolatedStationWindow(onClose, onCheck)
    } else {
        StationWebContent(account, onClose, onCheck, available = profiles)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun StationWebContent(account: Long?, onClose: () -> Unit, onCheck: (() -> Unit)?, available: Boolean) {
    val context = LocalContext.current
    var reset by remember { mutableStateOf(0) }
    val browser = remember(account, reset) {
        try {
            if (available) StationBrowser(WebView(context), account) else null
        } catch (_: RuntimeException) { null }
    }
    if (browser != null) {
        DisposableEffect(browser) {
            try { browser.start() } catch (_: RuntimeException) { browser.fail("网页组件暂不可用，请更新系统 WebView") }
            onDispose { browser.close() }
        }
        LifecycleEventEffect(Lifecycle.Event.ON_PAUSE) { browser.webView.onPause() }
        LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { browser.webView.onResume() }
        LaunchedEffect(browser, browser.loading, browser.origin) {
            if (browser.loading) {
                kotlinx.coroutines.delay(35_000)
                if (browser.loading) browser.fail("页面加载超时，请稍后重试")
            }
        }
    }
    Dialog(
        onDismissRequest = { if (browser == null) onClose() else browser.back(onClose) },
        properties = DialogProperties(
            usePlatformDefaultWidth = false, dismissOnClickOutside = false, securePolicy = SecureFlagPolicy.SecureOn,
        ),
    ) {
        Surface(Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize().imePadding()) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = { if (browser == null) onClose() else browser.back(onClose) }) {
                        Icon(Icons.AutoMirrored.Outlined.ArrowBack, "网页返回")
                    }
                    Column(Modifier.weight(1f)) {
                        Text("取件官方网页", style = MaterialTheme.typography.titleMedium)
                        Text(
                            browser?.origin?.ifEmpty { "正在准备…" } ?: "网页组件不可用",
                            maxLines = 1, overflow = TextOverflow.Ellipsis,
                            color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.labelSmall,
                        )
                    }
                    if (browser != null) {
                        IconButton(onClick = { browser.open(browser.entry) }) {
                            Icon(Icons.Outlined.Refresh, "重新打开当前入口")
                        }
                    }
                    IconButton(onClick = onClose) { Icon(Icons.Outlined.Close, "关闭网页") }
                }
                if (browser != null) {
                    SecondaryTabRow(selectedTabIndex = browser.entry.ordinal) {
                        StationWeb.entries.forEach { entry ->
                            Tab(
                                selected = entry == browser.entry, onClick = { browser.open(entry) },
                                text = { Text(entry.label) },
                            )
                        }
                    }
                    if (browser.loading) LinearProgressIndicator(Modifier.fillMaxWidth())
                    if (browser.blocked) {
                        Text("已留在泥石。需要打开客户端时，请点下方「其他方式」。",
                            Modifier.padding(10.dp), style = MaterialTheme.typography.bodySmall)
                    } else if (browser.entry == StationWeb.TAOBAO) {
                        Text("在取件页找「手机号管理」，按提示核对本人收件号。",
                            Modifier.padding(horizontal = 12.dp, vertical = 6.dp), style = MaterialTheme.typography.bodySmall)
                    }
                }
                Box(Modifier.fillMaxWidth().weight(1f)) {
                    if (browser != null) {
                        key(browser) {
                            AndroidView({ browser.webView }, Modifier.fillMaxSize())
                        }
                    }
                    val problem = if (browser == null) "请启用或更新 Android System WebView 以使用独立的网页登录环境"
                        else browser.error
                    if (problem != null) {
                        Surface(Modifier.fillMaxSize()) {
                            Column(
                                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically),
                            ) {
                                Text(problem, style = MaterialTheme.typography.bodyLarge)
                                Button(onClick = { reset++ }) { Text("重新打开网页") }
                            }
                        }
                    }
                }
                HorizontalDivider()
                Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    StationMore(context, browser != null, onClear = {
                        StationWebSession.forget()
                        reset++
                    })
                    if (onCheck != null) {
                        Button(onClick = onCheck) { Text("返回并查码") }
                    } else TextButton(onClick = onClose) { Text("返回泥石") }
                }
            }
        }
    }
}

@Composable
private fun StationMore(context: Context, canReset: Boolean, onClear: () -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        TextButton(onClick = { expanded = true }) { Text("其他方式") }
        DropdownMenu(expanded, onDismissRequest = { expanded = false }) {
            if (canReset) DropdownMenuItem(
                text = { Text("清除网页登录并重试") },
                onClick = { expanded = false; onClear() },
            )
            DropdownMenuItem(
                text = { Text("打开菜鸟 App") },
                onClick = { expanded = false; StationPage.CAINIAO.open(context) },
            )
            DropdownMenuItem(
                text = { Text("打开手机淘宝") },
                onClick = { expanded = false; StationPage.TAOBAO.open(context) },
            )
        }
    }
}
