package com.fengkao.timetable.data.pickup.storage

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import org.json.JSONObject

/**
 * 凭据加密落盘（README §3.2 :core:storage）。
 * Keystore 主密钥 + EncryptedSharedPreferences；值序列化为 JSON（token + extra）。
 */
class CredentialStore internal constructor(
    private val hasRawData: () -> Boolean,
    private val openEncryptedPrefs: () -> SharedPreferences,
    private val resetRawStorage: () -> Unit,
) : PickupCredentialStore {

    constructor(context: Context) : this(
        hasRawData = {
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).all.isNotEmpty()
        },
        openEncryptedPrefs = {
            EncryptedSharedPreferences.create(
                context,
                PREFS_NAME,
                MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
            )
        },
        resetRawStorage = {
            context.deleteSharedPreferences(PREFS_NAME)
        },
    )

    private var cachedPrefs: SharedPreferences? = null
    private var storageWarning: String? = null

    private fun prefs(): SharedPreferences = cachedPrefs ?: openEncryptedPrefs().also { cachedPrefs = it }

    private fun recoverStorage() {
        cachedPrefs = null
        runCatching { resetRawStorage() }
    }

    @Synchronized
    override fun save(cred: SavedCredential) {
        val json = JSONObject().apply {
            put("token", cred.token)
            put("capturedAt", cred.capturedAt)
            val extra = JSONObject()
            cred.extra.forEach { (k, v) -> extra.put(k, v) }
            put("extra", extra)
        }.toString()
        val committed = try {
            prefs().edit().putString(cred.platform, json).commit()
        } catch (_: Exception) {
            recoverStorage()
            try {
                prefs().edit().putString(cred.platform, json).commit()
            } catch (retryError: Exception) {
                throw IllegalStateException("保存快递凭据失败", retryError)
            }
        }
        check(committed) { "保存快递凭据失败" }
        storageWarning = null
    }

    @Synchronized
    override fun load(platform: String): SavedCredential? = try {
        // 首次使用前，首页读取账号数无需初始化 Keystore 或创建密钥。
        if (!hasRawData()) return null
        val raw = prefs().getString(platform, null) ?: return null
        try {
            val json = JSONObject(raw)
            val extraJson = json.optJSONObject("extra") ?: JSONObject()
            val extra = buildMap { for (k in extraJson.keys()) put(k, extraJson.getString(k)) }
            SavedCredential(
                platform = platform,
                token = json.getString("token"),
                extra = extra,
                capturedAt = json.getLong("capturedAt"),
            )
        } catch (_: org.json.JSONException) {
            // 仅移除损坏的单个平台记录，避免误清其它平台正常凭据
            runCatching { prefs().edit().remove(platform).commit() }
            null
        }
    } catch (_: Exception) {
        storageWarning = STORAGE_INVALIDATED_MESSAGE
        recoverStorage()
        null
    }

    @Synchronized
    override fun clear(platform: String) {
        if (!hasRawData()) return
        try {
            prefs().edit().remove(platform).commit()
        } catch (_: Exception) {
            recoverStorage()
        }
    }

    @Synchronized
    override fun consumeStorageWarning(): String? = storageWarning.also { storageWarning = null }

    companion object {
        private const val PREFS_NAME = "agg_credentials"
        internal const val STORAGE_INVALIDATED_MESSAGE = "本机密钥变更，已保存的快递登录已失效，请重新登录"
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
    fun consumeStorageWarning(): String? = null
}
