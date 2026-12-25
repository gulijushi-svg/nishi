package com.fengkao.timetable.data.water

import android.content.Context
import android.content.SharedPreferences
import com.fengkao.timetable.data.local.Crypto
import org.json.JSONArray
import org.json.JSONObject

/** Stored separately from teaching-system credentials. */
class WaterStore internal constructor(
    private val prefs: SharedPreferences,
    private val encrypt: (String) -> String = Crypto::encrypt,
    private val decrypt: (String) -> String = Crypto::decrypt,
) {
    constructor(context: Context) : this(
        context.getSharedPreferences("water_account", Context.MODE_PRIVATE),
    )

    @Volatile private var cachedRawToken: String? = null
    @Volatile private var cachedToken: String? = null

    fun token(): String {
        val stored = prefs.getString("token", null) ?: run {
            cachedRawToken = null
            cachedToken = null
            return ""
        }
        if (stored.isBlank()) {
            cachedRawToken = null
            cachedToken = null
            prefs.edit().remove("token").apply()
            return ""
        }
        if (stored == cachedRawToken) {
            cachedToken?.let { return it }
        }
        return runCatching {
            decrypt(stored).also {
                cachedRawToken = stored
                cachedToken = it
            }
        }.getOrElse {
            cachedRawToken = null
            cachedToken = null
            prefs.edit().remove("token").putBoolean(KEY_CREDENTIAL_INVALIDATED, true).apply()
            ""
        }
    }
    fun consumeCredentialInvalidated(): Boolean {
        val flag = prefs.getBoolean(KEY_CREDENTIAL_INVALIDATED, false)
        if (flag) prefs.edit().remove(KEY_CREDENTIAL_INVALIDATED).apply()
        return flag
    }
    fun saveLogin(token: String, phone: String) {
        val encrypted = runCatching { encrypt(token) }.getOrElse {
            throw IllegalStateException("喝水登录信息无法安全保存（系统密钥库不可用），请重试", it)
        }
        val editor = prefs.edit()
            .putString("token", encrypted)
            .putString("phone", phone)
            .remove(KEY_CREDENTIAL_INVALIDATED)
        if (phone != phone()) editor.remove("devices").remove("selected")
        check(editor.commit()) { "登录信息保存失败，请重试" }
        cachedRawToken = encrypted
        cachedToken = token
    }
    fun markControlAttempt() {
        check(prefs.edit().putLong("last_control_attempt", System.currentTimeMillis()).commit()) { "启动状态保存失败" }
    }
    fun controlCooldownRemaining(): Long {
        val last = prefs.getLong("last_control_attempt", 0L)
        if (last <= 0L) return 0L
        val elapsed = System.currentTimeMillis() - last
        return if (elapsed !in 0 until 10_000L) 0L else 10_000L - elapsed
    }
    fun phone(): String = prefs.getString("phone", "").orEmpty()
    fun expire() {
        cachedRawToken = null
        cachedToken = null
        prefs.edit().remove("token").remove(KEY_CREDENTIAL_INVALIDATED).apply()
    }
    fun selectedId(): String = prefs.getString("selected", "").orEmpty()
    fun saveDevices(devices: List<WaterDevice>, selected: String) {
        val array = JSONArray()
        devices.forEach { array.put(JSONObject().put("id", it.id).put("name", it.name)) }
        prefs.edit().putString("devices", array.toString()).putString("selected", selected).apply()
    }
    fun devices(): List<WaterDevice> = runCatching {
        val array = JSONArray(prefs.getString("devices", "[]"))
        (0 until array.length()).map { array.getJSONObject(it).let { device -> WaterDevice(device.getString("id"), device.getString("name")) } }
    }.getOrDefault(emptyList())

    private companion object {
        const val KEY_CREDENTIAL_INVALIDATED = "credential_invalidated"
    }
}
