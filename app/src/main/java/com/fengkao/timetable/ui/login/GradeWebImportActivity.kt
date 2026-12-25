package com.fengkao.timetable.ui.login

import com.fengkao.timetable.launchAcademic

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.CloudDownload
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.fengkao.timetable.TimetableApp
import com.fengkao.timetable.data.TermSpec
import com.fengkao.timetable.data.grades.GradeRepository
import com.fengkao.timetable.ui.theme.CardWhite
import com.fengkao.timetable.ui.theme.InkGray
import com.fengkao.timetable.ui.theme.InkMid
import com.fengkao.timetable.ui.theme.TimetableTheme
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

class GradeWebImportActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val year = intent.getIntExtra(EXTRA_YEAR, 0)
        val term = if (year > 0) {
            TermSpec(year, intent.getIntExtra(EXTRA_TERM, 1))
        } else {
            com.fengkao.timetable.data.TermCalculator.autoTerm()
        }
        setContent {
            TimetableTheme {
                GradeWebImportScreen(
                    term = term,
                    onCancel = {
                        setResult(Activity.RESULT_CANCELED)
                        finish()
                    },
                    onImported = {
                        setResult(Activity.RESULT_OK, Intent())
                        finish()
                    },
                )
            }
        }
    }

    companion object {
        const val EXTRA_YEAR = "year"
        const val EXTRA_TERM = "term"
    }
}

private class NishiGradeBridge(private val callback: (String) -> Unit) {
    @JavascriptInterface
    fun onResult(raw: String) {
        callback(raw)
    }
}

@SuppressLint("SetJavaScriptEnabled")
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun GradeWebImportScreen(term: TermSpec, onCancel: () -> Unit, onImported: () -> Unit) {
    val context = LocalContext.current
    val container = (context.applicationContext as TimetableApp).container
    val scope = rememberCoroutineScope()
    var loading by remember { mutableStateOf(true) }
    var importing by remember { mutableStateOf(false) }
    var hasCookie by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf("正在打开郑州师范学院教务系统…") }
    var error by remember { mutableStateOf<String?>(null) }

    suspend fun saveGrades(snapshot: com.fengkao.timetable.data.grades.GradeSnapshot) {
        val result = withContext(Dispatchers.IO) { container.grades.saveAndResolve(snapshot) }
        if (snapshot.records.isEmpty() && result.records.isNotEmpty()) {
            importing = false
            error = "教务本次未返回成绩，已保留本学期的本地记录"
        } else onImported()
    }

    fun fallbackOkHttpImport() {
        scope.launchAcademic {
            when (val result = container.gradeRepository.fetchGrades(term)) {
                is GradeRepository.Outcome.Success -> {
                    val snapshot = result.snapshot
                    if (snapshot == null) {
                        error = "没有读取到成绩，请确认教务页面当前学期有成绩"
                        importing = false
                    } else {
                        saveGrades(snapshot)
                    }
                }
                is GradeRepository.Outcome.Failure -> {
                    error = result.message
                    importing = false
                }
            }
        }
    }

    val bridge = remember {
        NishiGradeBridge { raw ->
            scope.launchAcademic(Dispatchers.Main) {
                val payload = withContext(Dispatchers.Default) {
                    runCatching { JSONObject(raw) }.getOrNull()
                }
                if (payload?.optBoolean("ok") == true) {
                    val body = payload.optString("body")
                    val xqm = payload.optString("xqm")
                    val snapshot = withContext(Dispatchers.Default) {
                        container.gradeRepository.parseGradePayload(body, term, xqm)
                    }
                    if (snapshot != null) {
                        saveGrades(snapshot)
                        return@launchAcademic
                    }
                }
                fallbackOkHttpImport()
            }
        }
    }

    val webView = remember {
        WebView(context).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.loadWithOverviewMode = true
            settings.useWideViewPort = true
            settings.builtInZoomControls = true
            settings.displayZoomControls = false
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            installOriginBridge("NishiGradeBridge", HOST, bridge, bridge::onResult)
            webViewClient = object : WebViewClient() {
                override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                    loading = true
                    error = null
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
                    val cookie = url?.let { CookieManager.getInstance().getCookie(it) }.orEmpty()
                    hasCookie = cookie.isNotBlank() &&
                        url.orEmpty().startsWith("https://$HOST/jwglxt/") &&
                        !url.orEmpty().contains("login_slogin")
                    if (hasCookie) {
                        status = "已获取教务登录状态，可以读取 ${term.label} 成绩"
                        scope.launchAcademic {
                            container.gradeRepository.clearSession()
                            container.academicSession.captureFromWebView(url.orEmpty())
                        }
                    } else {
                        status = "请在网页中登录教务系统"
                    }
                }
            }
            loadUrl(START_URL)
        }
    }
    DisposableEffect(Unit) { onDispose { webView.destroy() } }
    BackHandler { if (webView.canGoBack()) webView.goBack() else onCancel() }

    Scaffold(
        topBar = {
            TopAppBar(
                navigationIcon = {
                    IconButton(onClick = onCancel) {
                        Icon(Icons.AutoMirrored.Outlined.ArrowBack, "返回")
                    }
                },
                title = { Text("网页读取成绩", fontWeight = FontWeight.SemiBold) },
            )
        },
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            AndroidView(factory = { webView }, modifier = Modifier.weight(1f).fillMaxWidth())
            Surface(color = CardWhite, tonalElevation = 3.dp) {
                Column(
                    Modifier.fillMaxWidth().padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text(status, color = InkMid, fontSize = 13.sp)
                    error?.let { Text(it, color = MaterialTheme.colorScheme.error, fontSize = 13.sp) }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedButton(
                            onClick = {
                                error = null
                                webView.loadUrl(START_URL)
                            },
                            modifier = Modifier.weight(1f),
                            enabled = !loading && !importing,
                        ) { Text("重新登录", fontSize = 13.sp) }
                        Button(
                            onClick = {
                                error = null
                                importing = true
                                status = "正在读取 ${term.label} 成绩…"
                                scope.launchAcademic {
                                    container.gradeRepository.clearSession()
                                    container.academicSession.captureFromWebView(webView.url.orEmpty())
                                    webView.evaluateJavascript(buildFetchGradesJs(term)) { }
                                }
                            },
                            modifier = Modifier.weight(1f),
                            enabled = hasCookie && !loading && !importing,
                        ) {
                            if (importing) {
                                CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                            } else {
                                Icon(Icons.Outlined.CloudDownload, null, Modifier.size(18.dp))
                            }
                            Text(" 读取成绩", fontSize = 13.sp)
                        }
                    }
                    Text(
                        "登录 Cookie 沿用教务网页会话，读取成绩后在本地解析并加密保存会话；不会保存或上传教务密码。",
                        color = InkGray,
                        fontSize = 11.sp,
                        lineHeight = 16.sp,
                    )
                }
            }
        }
    }
}

private const val HOST = "jwgl.zznu.edu.cn"
private const val START_URL = "https://$HOST/jwglxt/xtgl/login_slogin.html"

private fun buildFetchGradesJs(term: TermSpec): String {
    val xqm = when (term.term) {
        1 -> "3"
        2 -> "12"
        3 -> "16"
        else -> "3"
    }
    return """(function(){
  ${bridgeSendJs("NishiGradeBridge")}
  var xnm = '${term.xnm}';
  var xqm = '$xqm';
  var form = 'xnm=' + encodeURIComponent(xnm) +
    '&xqm=' + encodeURIComponent(xqm) +
    '&_search=false&nd=' + Date.now() +
    '&queryModel.showCount=100&queryModel.currentPage=1&queryModel.sortName=&queryModel.sortOrder=asc&time=0';
  var urls = [
    '/jwglxt/cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005',
    '/jwglxt/cjcx/cjcx_cxDgXscj.html?doType=query&gnmkdm=N305005'
  ];
  function tryAt(idx) {
    if (idx >= urls.length) {
      __nishiSend(JSON.stringify({ok:false}));
      return;
    }
    fetch(urls[idx], {
      method: 'POST',
      credentials: 'include',
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'
      },
      body: form
    }).then(function(r){
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    }).then(function(txt){
      if (!txt || txt.indexOf('login_slogin') >= 0) throw new Error('expired');
      __nishiSend(JSON.stringify({ok:true, body:txt, xqm:xqm}));
    }).catch(function(){
      tryAt(idx + 1);
    });
  }
  tryAt(0);
})();"""
}
