package com.fengkao.timetable.data.wash

import android.content.Context
import com.fengkao.timetable.data.local.Crypto

/**
 * 洗衣账户的本地凭据。Token 与教务、喝水、学习通互相隔离，并使用
 * Android Keystore 的 AES-GCM 加密后写入独立 SharedPreferences。
 */
class WashStore(context: Context) {
    private val prefs = context.applicationContext
        .getSharedPreferences("wash_account", Context.MODE_PRIVATE)

    @Volatile private var cachedRawToken: String? = null
    @Volatile private var cachedToken: String? = null

    fun token(): String {
        val stored = prefs.getString(KEY_TOKEN, "").orEmpty()
        if (stored.isBlank()) {
            cachedRawToken = null
            cachedToken = null
            return ""
        }
        if (stored == cachedRawToken) {
            cachedToken?.let { return it }
        }
        return runCatching {
            Crypto.decrypt(stored).also {
                cachedRawToken = stored
                cachedToken = it
            }
        }.getOrElse {
            cachedRawToken = null
            cachedToken = null
            prefs.edit().remove(KEY_TOKEN).putBoolean(KEY_CREDENTIAL_INVALIDATED, true).apply()
            ""
        }
    }

    fun consumeCredentialInvalidated(): Boolean {
        val flag = prefs.getBoolean(KEY_CREDENTIAL_INVALIDATED, false)
        if (flag) prefs.edit().remove(KEY_CREDENTIAL_INVALIDATED).apply()
        return flag
    }

    fun phone(): String = prefs.getString(KEY_PHONE, "").orEmpty()

    fun saveSession(token: String, phone: String) {
        val encrypted = runCatching { Crypto.encrypt(token) }.getOrElse { "" }
        check(encrypted.isNotBlank()) { "登录凭据保存失败，请重试" }
        check(prefs.edit().putString(KEY_TOKEN, encrypted).putString(KEY_PHONE, phone).remove(KEY_CREDENTIAL_INVALIDATED).commit()) {
            "登录凭据保存失败，请重试"
        }
        cachedRawToken = encrypted
        cachedToken = token
    }

    private fun pendingKey(account: String): String {
        val digest = java.security.MessageDigest.getInstance("SHA-256").digest(account.toByteArray())
        return "pending." + java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(digest)
    }

    internal fun journal(): WashTradeJournal {
        val account = phone().trim()
        check(account.isNotBlank()) { "无法确认洗衣账户，请重新登录" }
        val key = pendingKey(account)
        return WashTradeJournal(
            read = { prefs.getString(key, null)?.let { Crypto.decrypt(it) } },
            write = { raw ->
                val edit = prefs.edit()
                if (raw == null) edit.remove(key) else edit.putString(key, Crypto.encrypt(raw))
                check(edit.commit()) { "待核对订单保存失败" }
            },
        )
    }

    /** Only used when an unreadable pending entry blocks checkout and the user has manually verified orders. */
    fun clearPendingForCurrentPhone() {
        val account = phone().trim()
        check(account.isNotBlank()) { "无法确认洗衣账户，请重新登录" }
        check(prefs.edit().remove(pendingKey(account)).commit()) { "待核对订单清理失败" }
    }

    fun clear() {
        cachedRawToken = null
        cachedToken = null
        prefs.edit().remove(KEY_TOKEN).remove(KEY_PHONE).remove(KEY_CREDENTIAL_INVALIDATED).apply()
    }

    private companion object {
        const val KEY_TOKEN = "token_enc"
        const val KEY_PHONE = "phone"
        const val KEY_CREDENTIAL_INVALIDATED = "credential_invalidated"
    }
}
