package com.fengkao.timetable.data.pickup.storage

import android.content.Context
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import org.json.JSONObject

/**
 * 凭据加密落盘（README §3.2 :core:storage）。
 * Keystore 主密钥 + EncryptedSharedPreferences；值序列化为 JSON（token + extra）。
 */
class CredentialStore(private val context: Context) : PickupCredentialStore {

    private val prefs by lazy {
        EncryptedSharedPreferences.create(
            context,
            "agg_credentials",
            MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    override fun save(cred: SavedCredential) {
        val json = JSONObject().apply {
            put("token", cred.token)
            put("capturedAt", cred.capturedAt)
            val extra = JSONObject()
            cred.extra.forEach { (k, v) -> extra.put(k, v) }
            put("extra", extra)
        }
        prefs.edit().putString(cred.platform, json.toString()).apply()
    }

    override fun load(platform: String): SavedCredential? = try {
        // 首次使用前，首页读取账号数无需初始化 Keystore 或创建密钥。
        if (context.getSharedPreferences("agg_credentials", Context.MODE_PRIVATE).all.isEmpty()) return null
        val raw = prefs.getString(platform, null) ?: return null
        val json = JSONObject(raw)
        val extraJson = json.optJSONObject("extra") ?: JSONObject()
        val extra = buildMap { for (k in extraJson.keys()) put(k, extraJson.getString(k)) }
        SavedCredential(
            platform = platform,
            token = json.getString("token"),
            extra = extra,
            capturedAt = json.getLong("capturedAt"),
        )
    } catch (e: Exception) {
        null
    }

    override fun clear(platform: String) {
        prefs.edit().remove(platform).apply()
    }
}

data class SavedCredential(
    val platform: String,
    val token: String,
    val extra: Map<String, String>,
    val capturedAt: Long,
)

interface PickupCredentialStore {
    fun save(cred: SavedCredential)
    fun load(platform: String): SavedCredential?
    fun clear(platform: String)
}
