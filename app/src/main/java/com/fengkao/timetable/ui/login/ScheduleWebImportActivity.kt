package com.fengkao.timetable.ui.login

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.CloudDownload
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.fengkao.timetable.TimetableApp
import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.TermSpec
import com.fengkao.timetable.data.grades.GradeRepository
import com.fengkao.timetable.data.local.DEFAULT_BASE_URL
import com.fengkao.timetable.data.model.CachedSchedule
import com.fengkao.timetable.ui.theme.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * 郑州师范学院教务网页导入。
 *
 * 与 Classy 的思路一致：不把账号密码交给本地代理解析，而是在 WebView 中
 * 让用户直接完成学校的网页登录；登录态 Cookie 留在 WebView 内，随后在
 * 同源页面执行 JS 请求个人课表接口并解析 JSON。
 *
 * 本项目只保留郑州师范学院一个默认地址，不维护学校列表。
 */
class ScheduleWebImportActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val container = (application as TimetableApp).container
        setContent {
            TimetableTheme {
                WebImportScreen(container) {
                    setResult(Activity.RESULT_OK, Intent())
                    finish()
                }
            }
        }
    }
}

internal class NishiBridge(private val onReady: () -> Unit) {
    @JavascriptInterface
    fun onPageReady() {
        onReady()
    }
}

private val TERM_PAIR_REGEX = Regex("""^\s*"?(\d{4}):(3|12|16)"?\s*$""")

private fun parseSelectedTermOrFallback(raw: String?): TermSpec {
    val match = raw?.let { TERM_PAIR_REGEX.matchEntire(it) }
    val year = match?.groupValues?.getOrNull(1)?.toIntOrNull()?.takeIf { it in 2000..2100 }
    val xqm = match?.groupValues?.getOrNull(2)
    val term = when (xqm) {
        "3" -> 1
        "12" -> 2
        "16" -> 3
        else -> null
    }
    return if (year != null && term != null) TermSpec(year, term) else TermCalculator.autoTerm()
}

@SuppressLint("SetJavaScriptEnabled")
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun WebImportScreen(
    container: com.fengkao.timetable.AppContainer,
    onDone: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var status by remember { mutableStateOf("正在打开郑州师范学院教务系统…") }
    var loading by remember { mutableStateOf(true) }
    var hasSessionPage by remember { mutableStateOf(false) }
    var importing by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var imported by remember { mutableStateOf<CachedSchedule?>(null) }

    fun importViaOkHttp(currentUrl: String, term: TermSpec) {
        scope.launch {
            try {
                container.gradeRepository.clearSession()
                container.academicSession.captureFromWebView(currentUrl)
                when (val outcome = container.gradeRepository.fetchSchedule(term)) {
                    is GradeRepository.Outcome.Success -> {
                        val schedule = outcome.schedule
                        if (schedule == null || schedule.courses.isEmpty()) {
                            error = "没有读取到课程，请确认已打开个人课表页并选择了正确学期"
                            importing = false
                            return@launch
                        }
                        val account = withContext(Dispatchers.IO) {
                            val existingSettings = container.settings.first()
                            val existingAccount = existingSettings.account.trim()
                            val id = schedule.student.studentId.trim()
                            val savedAccount = id.ifBlank { existingAccount }
                            container.settings.saveCredentials(savedAccount, null, DEFAULT_BASE_URL, false)
                            container.settings.setAutoSync(false)
                            container.settings.setLastSync(schedule.xnm, schedule.term, System.currentTimeMillis())
                            val scheduleTerm = TermSpec(schedule.xnm, schedule.term)
                            if (!existingSettings.hasTermStartFor(scheduleTerm)) {
                                container.settings.setTermStartEpochDay(
                                    TermCalculator.defaultTermStart(schedule.xnm, schedule.term).toEpochDay(),
                                    scheduleTerm,
                                )
                            }
                            container.cache.save(schedule)
                            savedAccount
                        }
                        error = null
                        importing = false
                        status = "已读取 ${account.ifBlank { "教务网页" }} 的 ${schedule.courses.size} 个课程格子"
                        imported = schedule
                    }
                    is GradeRepository.Outcome.Failure -> {
                        importing = false
                        status = "读取失败"
                        error = outcome.message
                    }
                }
            } catch (e: Exception) {
                importing = false
                error = e.message ?: "课表读取失败，请重试"
            }
        }
    }

    val bridge = remember {
        NishiBridge {
            scope.launch(Dispatchers.Main) { hasSessionPage = true }
        }
    }
    val webView = remember {
        WebView(context).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.loadWithOverviewMode = true
            settings.useWideViewPort = true
            settings.builtInZoomControls = true
            settings.displayZoomControls = false
            addJavascriptInterface(bridge, "NishiBridge")
            webViewClient = object : WebViewClient() {
                override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                    loading = true
                }

                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    if (request?.isForMainFrame != true) return false
                    val allowed = request.url.scheme == "https" && request.url.host == HOST
                    if (!allowed) {
                        loading = false
                        status = "已阻止离开教务系统的页面"
                        error = "为保护登录信息，仅允许访问学校教务页面"
                    }
                    return !allowed
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    loading = false
                    if (url?.startsWith("https://$HOST/jwglxt/") == true &&
                        !url.contains("login_slogin")
                    ) {
                        scope.launch { container.academicSession.captureFromWebView(url) }
                        view?.evaluateJavascript("if(window.NishiBridge){window.NishiBridge.onPageReady();}", null)
                    } else {
                        hasSessionPage = false
                    }
                    status = if (url?.contains("xskbcx") == true) {
                        "已进入个人课表页，点击“读取当前课表”"
                    } else {
                        "请在网页中登录，并打开“个人课表”页面"
                    }
                }

                override fun onReceivedError(
                    view: WebView?,
                    request: android.webkit.WebResourceRequest?,
                    errorResponse: android.webkit.WebResourceError?,
                ) {
                    loading = false
                    error = "网页加载失败，请检查网络或学校教务地址"
                }
            }
            loadUrl(START_URL)
        }
    }
    DisposableEffect(Unit) {
        onDispose { webView.destroy() }
    }
    BackHandler {
        if (webView.canGoBack()) webView.goBack() else onDone()
    }

    Scaffold(
        topBar = {
            TopAppBar(
                navigationIcon = {
                    IconButton(onClick = onDone) {
                        Icon(Icons.AutoMirrored.Outlined.ArrowBack, "返回")
                    }
                },
                title = { Text("网页导入课表", fontWeight = FontWeight.SemiBold) },
            )
        },
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            AndroidView(
                factory = { webView },
                modifier = Modifier.weight(1f).fillMaxWidth(),
            )
            Surface(color = CardWhite, tonalElevation = 3.dp) {
                Column(
                    Modifier.fillMaxWidth().padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text(status, color = InkMid, fontSize = 13.sp)
                    error?.let { Text(it, color = MaterialTheme.colorScheme.error, fontSize = 13.sp) }
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        OutlinedButton(
                            onClick = {
                                error = null
                                webView.loadUrl(SCHEDULE_URL)
                            },
                            modifier = Modifier.weight(1f),
                            enabled = !loading && !importing,
                        ) { Text("打开课表页", fontSize = 13.sp) }
                        Button(
                            onClick = {
                                val currentUrl = webView.url.orEmpty()
                                if (!currentUrl.startsWith("https://$HOST/jwglxt/") || currentUrl.contains("login_slogin")) {
                                    error = "请先在网页中登录教务系统"
                                    return@Button
                                }
                                error = null
                                importing = true
                                status = "正在读取当前课表…"
                                webView.evaluateJavascript(
                                    "(function(){var a=document.querySelector('#xnm'),b=document.querySelector('#xqm');return (a?a.value:'')+':'+(b?b.value:'');})()",
                                ) { rawTerm ->
                                    importViaOkHttp(currentUrl, parseSelectedTermOrFallback(rawTerm))
                                }
                            },
                            modifier = Modifier.weight(1f),
                            enabled = hasSessionPage && !loading && !importing,
                        ) {
                            Icon(Icons.Outlined.CloudDownload, null, Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("读取当前课表", fontSize = 13.sp)
                        }
                    }
                    Text("登录信息只保留在网页 Cookie 中；网页导入不保存密码。", color = InkGray, fontSize = 11.sp)
                }
            }
        }
    }

    imported?.let { schedule ->
        AlertDialog(
            onDismissRequest = { },
            title = { Text("课表导入成功") },
            text = {
                Text(
                    "已识别 ${schedule.student.name.ifBlank { "当前学生" }} 的 ${schedule.courses.size} 个课程格子，" +
                        "学期：${schedule.xnm}-${schedule.xnm + 1} 学年第 ${schedule.term} 学期。"
                )
            },
            confirmButton = {
                TextButton(onClick = onDone) { Text("完成") }
            },
            containerColor = CardWhite,
        )
    }
}

private const val HOST = "jwgl.zznu.edu.cn"
private const val BASE_PATH = "/jwglxt"
private const val START_URL = "https://$HOST$BASE_PATH/xtgl/login_slogin.html"
private const val SCHEDULE_URL = "https://$HOST$BASE_PATH/kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N2151&layout=default"
