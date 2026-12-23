package com.fengkao.timetable.data.pickup.platform.api

import com.fengkao.timetable.data.nishi.NishiDomain
import com.fengkao.timetable.data.nishi.NishiRollout
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.generated.pickup.Platform as GenPlatform
import com.fengkao.timetable.generated.pickup.acceptsLoginUrl as genAcceptsLoginUrl
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** 登录页和带凭据的请求都按解析后的 HTTPS 来源判断，包含重定向的每一跳。 */
internal fun Platform.acceptsLoginUrl(url: String): Boolean = NishiRollout.execute(
    domain = NishiDomain.PICKUP,
    native = { url.toHttpUrlOrNull()?.let { acceptsLoginUrlNative(it) } == true },
    generated = { genAcceptsLoginUrl(toGenPlatform(), url) },
)

internal fun Platform.acceptsLoginUrl(url: HttpUrl): Boolean = NishiRollout.execute(
    domain = NishiDomain.PICKUP,
    native = { acceptsLoginUrlNative(url) },
    generated = { genAcceptsLoginUrl(toGenPlatform(), url.toString()) },
)

private fun Platform.acceptsLoginUrlNative(url: HttpUrl): Boolean {
    if (!url.isHttps || url.port != 443 || url.username.isNotEmpty() || url.password.isNotEmpty()) return false
    return when (this) {
        Platform.TAOBAO -> url.host == "taobao.com" || url.host.endsWith(".taobao.com")
        Platform.PDD -> url.host == "mobile.yangkeduo.com"
        Platform.SF -> url.host == "appassets.androidplatform.net" && url.encodedPath == "/assets/sf_geetest.html"
    }
}

private fun Platform.toGenPlatform(): GenPlatform = when (this) {
    Platform.PDD -> GenPlatform.Pdd
    Platform.TAOBAO -> GenPlatform.Taobao
    Platform.SF -> GenPlatform.Sf
}
