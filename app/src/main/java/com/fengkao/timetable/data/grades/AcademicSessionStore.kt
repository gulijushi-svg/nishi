package com.fengkao.timetable.data.grades

import android.content.Context
import android.webkit.CookieManager
import com.fengkao.timetable.data.local.Crypto
import com.fengkao.timetable.data.local.DEFAULT_BASE_URL
import com.fengkao.timetable.data.local.SettingsStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** WebView 与 OkHttp 共用的教务 Cookie；落盘部分使用 Android Keystore 加密。 */
open class AcademicSessionStore(
    context: Context?,
    private val settings: SettingsStore?,
) {
    @Suppress("unused")
    private val appContext = context?.applicationContext

    @Volatile
    private var memoryCookieHeader: String? = null

    open suspend fun cookieHeader(): String? {
        memoryCookieHeader?.let { return it }
        val store = settings ?: return null
        val encrypted = store.academicCookies() ?: return null
        val decrypted = runCatching { Crypto.decrypt(encrypted) }.getOrNull() ?: return null
        val normalized = normalizeCookieHeader(decrypted)
        memoryCookieHeader = normalized
        return normalized
    }

    open suspend fun saveCookieHeader(raw: String?) {
        val normalized = normalizeCookieHeader(raw)
        memoryCookieHeader = normalized
        val store = settings ?: return
        if (normalized == null) {
            store.clearAcademicCookies()
            return
        }
        val encrypted = runCatching { Crypto.encrypt(normalized) }.getOrNull() ?: return
        store.saveAcademicCookies(encrypted)
    }

    suspend fun captureFromWebView(url: String = DEFAULT_JWGLXT_URL) = withContext(Dispatchers.Main) {
        val cm = CookieManager.getInstance()
        runCatching { cm.flush() }
        val merged = listOf(
            DEFAULT_BASE_URL,
            DEFAULT_JWGLXT_URL,
            url,
        ).distinct()
            .mapNotNull { target -> runCatching { cm.getCookie(target) }.getOrNull() }
            .filter { it.isNotBlank() }
            .joinToString("; ")
        if (merged.isNotBlank()) {
            saveCookieHeader(merged)
        }
    }

    /** Only full sign-out clears shared browser storage. Expired HTTP sessions must not log out other services. */
    suspend fun clearWebData() {
        clear()
        withContext(Dispatchers.Main) {
            runCatching {
                android.webkit.WebStorage.getInstance().deleteAllData()
                val cookies = CookieManager.getInstance()
                kotlinx.coroutines.withTimeoutOrNull(5_000) {
                    kotlinx.coroutines.suspendCancellableCoroutine<Unit> { waiting ->
                        cookies.removeAllCookies {
                            cookies.flush()
                            if (waiting.isActive) waiting.resumeWith(Result.success(Unit))
                        }
                    }
                }
            }
        }
    }

    open suspend fun clear() {
        memoryCookieHeader = null
        settings?.clearAcademicCookies()
    }

    companion object {
        const val DEFAULT_JWGLXT_URL = "https://jwgl.zznu.edu.cn/jwglxt/"

        internal fun normalizeCookieHeader(raw: String?): String? {
            if (raw.isNullOrBlank()) return null
            val map = linkedMapOf<String, String>()
            raw.split(';').forEach { part ->
                val trimmed = part.trim()
                if (trimmed.isEmpty()) return@forEach
                val eq = trimmed.indexOf('=')
                if (eq <= 0) return@forEach
                val name = trimmed.substring(0, eq).trim()
                val value = trimmed.substring(eq + 1).trim()
                if (name.isEmpty() || value.isEmpty() || value.equals("deleteMe", ignoreCase = true)) {
                    map.remove(name)
                } else {
                    map[name] = value
                }
            }
            return map.entries.joinToString("; ") { "${it.key}=${it.value}" }.takeIf { it.isNotEmpty() }
        }
    }
}
