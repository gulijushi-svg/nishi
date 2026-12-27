package com.fengkao.timetable.ui.pickup

import com.fengkao.timetable.data.pickup.StationLease
import android.annotation.SuppressLint
import android.content.Context
import android.os.Build
import android.os.SystemClock
import android.webkit.CookieManager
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
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.SecureFlagPolicy
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.repeatOnLifecycle
import java.io.ByteArrayInputStream

@SuppressLint("SetJavaScriptEnabled")
private class StationBrowser(
    private val view: WebView,
    val lease: StationLease,
    val guest: Boolean,
    private var darkTheme: Boolean = false,
) {
    private var cookies: CookieManager? = null
    private var closed = false
    private var prepared = false
    private var pausedAtMs: Long = 0L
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
    var cardPhase by mutableStateOf(CainiaoCardPhase.LOADING)
        private set
    var navigationId by mutableLongStateOf(0L)
        private set
    val webView get() = view

    fun start() {
        cookies = StationWebSession.prepare(view, lease)
        StationWebSession.attach(view, lease) {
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
                userAgentString = StationWeb.cleanUserAgent(userAgentString)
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
                    beginNavigation(host)
                }

                override fun onPageFinished(view: WebView, url: String) {
                    if (closed || url != view.url) return
                    val host = StationWeb.host(url) ?: return
                    origin = host
                    loading = false
                    if (StationWeb.isCainiaoIdentityPage(url)) {
                        runCatching { view.evaluateJavascript(CainiaoCardScript.bootstrap(darkTheme), null) }
                        probeCardPhase()
                    } else {
                        cardPhase = CainiaoCardPhase.OFFICIAL
                    }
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
        cardPhase = CainiaoCardPhase.LOADING
    }

    private fun beginNavigation(host: String) {
        navigationId++
        error = null
        blocked = false
        origin = host
        loading = true
        cardPhase = CainiaoCardPhase.LOADING
    }

    fun open(target: StationWeb) {
        entry = target
        if (!prepared || closed) return
        beginNavigation(StationWeb.host(target.url).orEmpty())
        view.loadUrl(target.url)
    }

    fun probeCardPhase() {
        if (closed || loading || error != null) return
        val url = view.url.orEmpty()
        if (!StationWeb.isCainiaoIdentityPage(url)) return
        val id = navigationId
        runCatching {
            view.evaluateJavascript(CainiaoCardScript.PHASE_PROBE) { raw ->
                if (!closed && id == navigationId && error == null && view.url == url) {
                    cardPhase = parseCainiaoCardPhase(raw)
                }
            }
        }
    }

    fun loadStage() = stationLoadStage(loading, error, view.url.orEmpty(), cardPhase)

    fun back(close: () -> Unit) {
        if (!closed && view.canGoBack()) {
            blocked = false
            error = null
            view.goBack()
        } else close()
    }

    fun updateTheme(dark: Boolean) {
        if (darkTheme == dark) return
        darkTheme = dark
        val url = view.url.orEmpty()
        if (prepared && !closed && StationWeb.isCainiaoIdentityPage(url)) {
            runCatching { view.evaluateJavascript(CainiaoCardScript.bootstrap(dark), null) }
            probeCardPhase()
        }
    }

    fun onHostPause() {
        if (closed || pausedAtMs != 0L) return
        pausedAtMs = SystemClock.elapsedRealtime()
        view.clearFocus()
        view.onPause()
    }

    fun onHostResume() {
        if (closed || pausedAtMs == 0L) return
        val away = SystemClock.elapsedRealtime() - pausedAtMs
        pausedAtMs = 0L
        view.onResume()
        if (away >= STATION_IDLE_LIMIT_MS && prepared) {
            open(entry)
        } else {
            probeCardPhase()
        }
    }

    fun close() {
        closed = true
        val appCtx = view.context.applicationContext
        view.stopLoading()
        view.webChromeClient = null
        view.webViewClient = WebViewClient()
        (view.parent as? android.view.ViewGroup)?.removeView(view)
        runCatching { cookies?.flush() }
        view.destroy()
        if (guest) runCatching { StationWebSession.release(appCtx, lease) }
    }
}

@Composable
private fun ObserveStationLoading(browser: StationBrowser) {
    // A successful navigation can still be waiting for the code or the official login UI.
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    val stage = browser.loadStage()
    val id = browser.navigationId
    LaunchedEffect(browser, id, stage) {
        stage?.failIfStillWaiting(
            current = { if (browser.navigationId == id) browser.loadStage() else null },
            fail = browser::fail,
        )
    }
    if (!browser.loading && browser.error == null && StationWeb.isCainiaoIdentityPage(browser.webView.url.orEmpty())) {
        LaunchedEffect(browser, lifecycle) {
            lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
                while (true) {
                    kotlinx.coroutines.delay(if (browser.cardPhase == CainiaoCardPhase.LOADING) 100L else 1_000L)
                    browser.probeCardPhase()
                }
            }
        }
    }
}

@Composable
internal fun StationWebDialog(account: Long?, onClose: () -> Unit, onCheck: (() -> Unit)? = null) {
    val profiles = remember { StationWebSession.supportsProfiles() }
    val current = remember(account) { StationWebSession.current(account) }
    val slot = remember(current) { current ?: StationWebSession.freshGuest() }
    if (!profiles && Build.VERSION.SDK_INT >= 28) {
        IsolatedStationWindow(slot, current == null, onClose, onCheck)
    } else {
        StationWebContent(slot, current == null, onClose, onCheck, available = profiles)
    }
}

@Composable
internal fun rememberInlineCainiaoCard(account: Long): InlineCainiaoCard {
    val context = LocalContext.current
    val dark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    var reset by remember(account) { mutableIntStateOf(0) }
    return remember(context, account, reset) {
        InlineCainiaoCard(context, account, dark) { reset++ }
    }
}

/** 页面内的网页与操作共用同一个控制器。只由 Compose 持有，离开页面立即销毁。 */
internal class InlineCainiaoCard(
    private val context: Context,
    account: Long,
    dark: Boolean,
    private val onReset: () -> Unit,
) {
    private val slot = StationWebSession.current(account)
    private val browser = try {
        if (slot == null) null else StationBrowser(WebView(context), slot, guest = false, darkTheme = dark).also {
            it.webView.setBackgroundColor(android.graphics.Color.TRANSPARENT)
        }
    } catch (_: RuntimeException) { null }

    val refreshing: Boolean get() = browser?.loadStage() != null

    fun refresh() {
        if (browser != null) browser.open(StationWeb.CAINIAO) else onReset()
    }

    @Composable
    fun Content(visible: Boolean, modifier: Modifier = Modifier) {
        val dark = MaterialTheme.colorScheme.background.luminance() < 0.5f
        if (browser != null) {
            LaunchedEffect(browser, dark) { browser.updateTheme(dark) }
            DisposableEffect(browser) {
                try { browser.start() } catch (_: RuntimeException) { browser.fail("网页组件暂不可用，请更新系统 WebView") }
                onDispose { browser.close() }
            }
            LifecycleEventEffect(Lifecycle.Event.ON_PAUSE) { browser.onHostPause() }
            LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { if (visible) browser.onHostResume() }
            if (visible) {
                DisposableEffect(browser) {
                    browser.onHostResume()
                    onDispose { browser.onHostPause() }
                }
                ObserveStationLoading(browser)
            }
        }
        val showPlaceholder = visible && refreshing
        // An unplaced card occupies no space and cannot intercept taps or focus.
        Card(
            Modifier.layout { measurable, constraints ->
                val card = measurable.measure(constraints)
                layout(card.width, if (visible) card.height else 0) {
                    if (visible) card.place(0, 0)
                }
            }.then(modifier),
            shape = RoundedCornerShape(20.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
            elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
        ) {
            Box(Modifier.fillMaxSize()) {
                if (browser != null) {
                    key(browser) {
                        AndroidView(
                            factory = { browser.webView },
                            update = { view ->
                                val shown = visible && !showPlaceholder && browser.error == null
                                view.visibility = if (visible) android.view.View.VISIBLE else android.view.View.INVISIBLE
                                view.importantForAccessibility = if (shown) android.view.View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
                                    else android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
                                view.alpha = if (shown) 1f else 0f
                            },
                            modifier = Modifier.fillMaxSize(),
                        )
                    }
                }
                if (showPlaceholder) {
                    Column(
                        Modifier.fillMaxSize().padding(horizontal = 22.dp, vertical = 32.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                    ) {
                        CircularProgressIndicator(Modifier.size(36.dp), strokeWidth = 3.dp)
                        Spacer(Modifier.height(16.dp))
                        Text(
                            CainiaoCardScript.LOADING_MESSAGE,
                            fontWeight = FontWeight.Bold,
                            fontSize = 19.sp,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
                val problem = when {
                    slot == null -> "取件账号已变化，请重新选择菜鸟"
                    browser == null -> "请启用或更新 Android System WebView"
                    else -> browser.error
                }
                if (problem != null) {
                    Column(
                        Modifier.fillMaxSize().padding(24.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
                    ) {
                        Text(problem, style = MaterialTheme.typography.bodyMedium)
                        Button(onClick = onReset) { Text("重新加载") }
                    }
                }
            }
        }
    }

    @Composable
    fun Menu(
        expanded: Boolean,
        onDismiss: () -> Unit,
        onRefreshNative: () -> Unit,
        onOpenFullWeb: () -> Unit,
        onUseNotification: (() -> Unit)?,
    ) {
        DropdownMenu(expanded, onDismissRequest = onDismiss) {
            DropdownMenuItem(
                text = { Text("重新原生查码") },
                onClick = { onDismiss(); onRefreshNative() },
            )
            DropdownMenuItem(
                text = { Text("在完整网页中查看") },
                onClick = { onDismiss(); onOpenFullWeb() },
            )
            DropdownMenuItem(
                text = { Text("清除网页登录并重试") },
                onClick = {
                    onDismiss()
                    if (slot != null) runCatching { StationWebSession.release(context, slot) }
                    onReset()
                },
            )
            DropdownMenuItem(
                text = { Text("打开菜鸟 App") },
                onClick = { onDismiss(); StationPage.CAINIAO.open(context) },
            )
            if (onUseNotification != null) {
                DropdownMenuItem(
                    text = { Text("粘贴取件通知") },
                    onClick = { onDismiss(); onUseNotification() },
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun StationWebContent(slot: StationLease, guest: Boolean, onClose: () -> Unit, onCheck: (() -> Unit)?, available: Boolean) {
    val context = LocalContext.current
    val dark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    var reset by remember { mutableStateOf(0) }
    val browser = remember(slot, reset) {
        try {
            if (available) StationBrowser(WebView(context), slot, guest, darkTheme = dark) else null
        } catch (_: RuntimeException) { null }
    }
    if (browser != null) {
        LaunchedEffect(browser, dark) { browser.updateTheme(dark) }
        DisposableEffect(browser) {
            try { browser.start() } catch (_: RuntimeException) { browser.fail("网页组件暂不可用，请更新系统 WebView") }
            onDispose { browser.close() }
        }
        LifecycleEventEffect(Lifecycle.Event.ON_PAUSE) { browser.onHostPause() }
        LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { browser.onHostResume() }
        ObserveStationLoading(browser)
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
                        runCatching { StationWebSession.release(context, slot) }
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
