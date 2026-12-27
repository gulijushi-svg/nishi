package com.fengkao.timetable.data.grades

import android.content.Context
import android.webkit.CookieManager
import com.fengkao.timetable.data.local.Crypto
import com.fengkao.timetable.data.local.DEFAULT_BASE_URL
import com.fengkao.timetable.data.local.SettingsStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** WebView 与 OkHttp 共用的教务 Cookie；落盘部分使用 Android Keystore 加密。 */
open class AcademicSessionStore internal constructor(
    context: Context?,
    private val readEncrypted: suspend () -> String?,
    private val writeEncrypted: suspend (String) -> Unit,
    private val clearEncrypted: suspend () -> Unit,
    private val encrypt: (String) -> String = Crypto::encrypt,
    private val decrypt: (String) -> String = Crypto::decrypt,
) {
    constructor(context: Context?, settings: SettingsStore?) : this(
        context = context,
        readEncrypted = { settings?.academicCookies() },
        writeEncrypted = { value -> settings?.saveAcademicCookies(value) },
        clearEncrypted = { settings?.clearAcademicCookies() },
    )

    @Suppress("unused")
    private val appContext = context?.applicationContext

    @Volatile
    private var memoryCookieHeader: String? = null

    @Volatile
    private var invalidated = false

    fun consumeCredentialInvalidated(): Boolean = invalidated.also { invalidated = false }

    open suspend fun cookieHeader(): String? {
        memoryCookieHeader?.let { return it }
        val encrypted = readEncrypted() ?: return null
        if (encrypted.isBlank()) {
            clearEncrypted()
            return null
        }
        val decrypted = runCatching { decrypt(encrypted) }.getOrNull() ?: run {
            clearEncrypted()
            invalidated = true
            return null
        }
        val normalized = normalizeCookieHeader(decrypted)
        memoryCookieHeader = normalized
        return normalized
    }

    open suspend fun saveCookieHeader(raw: String?) {
        val normalized = normalizeCookieHeader(raw)
        memoryCookieHeader = normalized
        if (normalized == null) {
            clearEncrypted()
            return
        }
        val encrypted = runCatching { encrypt(normalized) }.getOrNull() ?: run {
            clearEncrypted()
            invalidated = true
            return
        }
        writeEncrypted(encrypted)
    }

    suspend fun captureFromWebView(url: String = DEFAULT_JWGLXT_URL) {
        val (cm, merged) = withContext(Dispatchers.Main) {
            val manager = CookieManager.getInstance()
            val joined = listOf(
                DEFAULT_BASE_URL,
                DEFAULT_JWGLXT_URL,
                url,
            ).distinct()
                .mapNotNull { target -> runCatching { manager.getCookie(target) }.getOrNull() }
                .filter { it.isNotBlank() }
                .joinToString("; ")
            manager to joined
        }
        withContext(Dispatchers.IO) {
            runCatching { cm.flush() }
            if (merged.isNotBlank()) {
                saveCookieHeader(merged)
            }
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
        clearEncrypted()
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
