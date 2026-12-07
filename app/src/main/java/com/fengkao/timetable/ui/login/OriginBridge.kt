package com.fengkao.timetable.ui.login

import android.annotation.SuppressLint
import android.webkit.WebView
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

/**
 * 给教务网页导入注入 JS → 原生的消息通道，只接受学校教务主框架发来的消息。
 *
 * `addJavascriptInterface` 会把对象暴露给页面里的**所有** frame（包括第三方 iframe / 广告），
 * 任何 frame 都能伪造导入结果。WebView 支持时改用 `addWebMessageListener`：
 * 系统只在 [host] 的 https 源里注入 `window.<name>`，回调里再校验一次源与主框架。
 * 极老的 WebView（< 82）不支持时退回旧接口，行为与之前一致。
 *
 * 页面侧统一这样发送：`if (X.postMessage) X.postMessage(s); else X.onResult(s);`
 */
@SuppressLint("JavascriptInterface")
internal fun WebView.installOriginBridge(
    name: String,
    host: String,
    legacyInterface: Any,
    onMessage: (String) -> Unit,
) {
    if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
        WebViewCompat.addWebMessageListener(this, name, setOf("https://$host")) { _, message, sourceOrigin, isMainFrame, _ ->
            if (isMainFrame && sourceOrigin.scheme == "https" && sourceOrigin.host == host) {
                message.data?.let(onMessage)
            }
        }
    } else {
        addJavascriptInterface(legacyInterface, name)
    }
}

/** 注入到页面脚本开头的发送函数，兼容两种通道。 */
internal fun bridgeSendJs(name: String): String =
    "function __nishiSend(s){ if (window.$name && $name.postMessage) { $name.postMessage(s); } else { $name.onResult(s); } }"
