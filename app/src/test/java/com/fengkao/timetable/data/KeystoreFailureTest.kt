package com.fengkao.timetable.data

import android.content.SharedPreferences
import com.fengkao.timetable.data.grades.AcademicSessionStore
import com.fengkao.timetable.data.pickup.SessionRepository
import com.fengkao.timetable.data.pickup.storage.CredentialStore
import com.fengkao.timetable.data.pickup.storage.SavedCredential
import com.fengkao.timetable.data.pocket.PocketApi
import com.fengkao.timetable.data.pocket.PocketRecord
import com.fengkao.timetable.data.pocket.PocketRepository
import com.fengkao.timetable.data.pocket.PocketSession
import com.fengkao.timetable.data.pocket.PocketStore
import com.fengkao.timetable.data.water.WaterStore
import com.fengkao.timetable.data.xuexitong.XuexitongStore
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class KeystoreFailureTest {

    @Test
    fun credentialStoreSkipsKeystoreWhenEmptyAndRecoversOnCorruptLoad() {
        var opened = 0
        var resets = 0
        var hasData = false
        val backing = InMemoryPrefs()
        val emptyStore = CredentialStore(
            hasRawData = { hasData },
            openEncryptedPrefs = { opened++; backing },
            resetRawStorage = { resets++; hasData = false; backing.clearAll() },
        )
        assertNull(emptyStore.load("TAOBAO"))
        assertEquals(0, opened)
        assertNull(emptyStore.consumeStorageWarning())

        hasData = true
        var failOpen = true
        val corruptStore = CredentialStore(
            hasRawData = { hasData },
            openEncryptedPrefs = {
                if (failOpen) {
                    failOpen = false
                    throw IllegalStateException("Keystore invalidated")
                }
                backing
            },
            resetRawStorage = { resets++; hasData = false; backing.clearAll() },
        )
        val session = SessionRepository(corruptStore)
        assertTrue(session.credentials.value.isEmpty())
        assertEquals(CredentialStore.STORAGE_INVALIDATED_MESSAGE, session.consumeStorageWarning())
        assertNull(session.consumeStorageWarning())
        assertEquals(1, resets)

        // save() recovers once after a transient Keystore failure.
        failOpen = true
        corruptStore.save(SavedCredential("TAOBAO", "tok", mapOf("unb" to "123"), 42L))
        hasData = true
        assertEquals("tok", corruptStore.load("TAOBAO")?.token)
        assertEquals(2, resets)
    }

    @Test
    fun credentialStoreThrowsOnPermanentSaveFailureAndNeverThrowsOnClear() {
        val store = CredentialStore(
            hasRawData = { true },
            openEncryptedPrefs = { throw IllegalStateException("broken") },
            resetRawStorage = {},
        )
        val saveError = runCatching {
            store.save(SavedCredential("SF", "tok", emptyMap(), 1L))
        }.exceptionOrNull()
        assertTrue(saveError is IllegalStateException)
        store.clear("SF")
    }

    @Test
    fun xuexitongStoreClearsCorruptSecretsAndMarksSessionExpired() {
        val prefs = InMemoryPrefs()
        prefs.edit()
            .putString("phone", "13800001111")
            .putString("password_enc", "bad-cipher")
            .putString("cookies_enc", "bad-cipher")
            .putBoolean("session_expired", false)
            .commit()

        val store = XuexitongStore(
            prefs = prefs,
            encrypt = { throw IllegalStateException("no key") },
            decrypt = { throw IllegalStateException("decrypt failed") },
        )

        assertNull(store.password())
        assertTrue(store.sessionExpired())
        assertFalse(prefs.contains("password_enc"))

        prefs.edit().putBoolean("session_expired", false).commit()
        assertEquals("", store.cookies())
        assertTrue(store.sessionExpired())
        assertFalse(prefs.contains("cookies_enc"))

        prefs.edit().putBoolean("session_expired", false).putString("cookies_enc", "old").commit()
        store.saveCookies("UID=123")
        assertTrue(store.sessionExpired())
        assertFalse(prefs.contains("cookies_enc"))

        val loginError = runCatching {
            val writable = XuexitongStore(
                prefs = prefs,
                encrypt = { plain -> if (plain == "cookie") throw IllegalStateException("no key") else "enc:$plain" },
                decrypt = { it.removePrefix("enc:") },
            )
            writable.saveLogin("13800001111", "pw", "cookie")
        }.exceptionOrNull()
        assertTrue(loginError is IllegalStateException)
    }

    @Test
    fun waterStoreClearsCorruptTokenAndSurfacesInvalidation() {
        val prefs = InMemoryPrefs()
        prefs.edit().putString("token", "corrupt").putString("phone", "13800001111").commit()
        val store = WaterStore(
            prefs = prefs,
            encrypt = { throw IllegalStateException("no key") },
            decrypt = { throw IllegalStateException("decrypt failed") },
        )
        assertEquals("", store.token())
        assertFalse(prefs.contains("token"))
        assertTrue(store.consumeCredentialInvalidated())
        assertFalse(store.consumeCredentialInvalidated())

        val error = runCatching { store.saveLogin("tok", "13800001111") }.exceptionOrNull()
        assertTrue(error is IllegalStateException)
    }

    @Test
    fun pocketStoreAndRepositorySurfaceCorruptRecordInvalidation() {
        val prefs = InMemoryPrefs()
        prefs.edit().putString("record_enc", "corrupt").commit()
        val store = PocketStore(
            prefs = prefs,
            encrypt = { "enc:$it" },
            decrypt = { throw IllegalStateException("decrypt failed") },
        )
        val repo = PocketRepository(PocketApi(okhttp3.OkHttpClient()), store, demo = true)
        assertFalse(repo.loggedIn())
        assertFalse(prefs.contains("record_enc"))
        assertTrue(repo.consumeCredentialInvalidated())
        assertFalse(repo.consumeCredentialInvalidated())

        val session = PocketSession().apply {
            lutToken = "t"
            goId = "1"
            uid = "2"
            schoolGoId = "3"
        }
        store.save(PocketRecord(session, "2024001", "pw", null))
        assertTrue(prefs.contains("record_enc"))
        assertNotNull(prefs.getString("record_enc", null))
    }

    @Test
    fun academicSessionStoreFlagsDecryptAndEncryptFailures() = kotlinx.coroutines.runBlocking {
        var stored: String? = "corrupt-cipher"
        var failEncrypt = false
        val store = AcademicSessionStore(
            context = null,
            readEncrypted = { stored },
            writeEncrypted = { stored = it },
            clearEncrypted = { stored = null },
            encrypt = { plain -> if (failEncrypt) throw IllegalStateException("no key") else "enc:$plain" },
            decrypt = { throw IllegalStateException("bad key") },
        )
        assertNull(store.cookieHeader())
        assertNull(stored)
        assertTrue(store.consumeCredentialInvalidated())
        assertFalse(store.consumeCredentialInvalidated())

        stored = "stale-previous-account-cipher"
        failEncrypt = true
        store.saveCookieHeader("JSESSIONID=new-session")
        assertNull(stored)
        assertTrue(store.consumeCredentialInvalidated())
        assertEquals("JSESSIONID=new-session", store.cookieHeader())
    }

    private class InMemoryPrefs : SharedPreferences {
        private val data = linkedMapOf<String, Any?>()

        fun clearAll() {
            data.clear()
        }

        override fun getAll(): MutableMap<String, *> = data.toMutableMap()
        override fun getString(key: String?, defValue: String?): String? = data[key] as? String ?: defValue
        @Suppress("UNCHECKED_CAST")
        override fun getStringSet(key: String?, defValues: MutableSet<String>?): MutableSet<String>? =
            (data[key] as? Set<String>)?.toMutableSet() ?: defValues
        override fun getInt(key: String?, defValue: Int): Int = data[key] as? Int ?: defValue
        override fun getLong(key: String?, defValue: Long): Long = data[key] as? Long ?: defValue
        override fun getFloat(key: String?, defValue: Float): Float = data[key] as? Float ?: defValue
        override fun getBoolean(key: String?, defValue: Boolean): Boolean = data[key] as? Boolean ?: defValue
        override fun contains(key: String?): Boolean = data.containsKey(key)
        override fun edit(): SharedPreferences.Editor = EditorImpl()
        override fun registerOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
        override fun unregisterOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit

        private inner class EditorImpl : SharedPreferences.Editor {
            private val updates = linkedMapOf<String, Any?>()
            private val removals = linkedSetOf<String>()
            private var clearAll = false

            override fun putString(key: String?, value: String?) = apply { if (key != null) updates[key] = value }
            override fun putStringSet(key: String?, values: MutableSet<String>?) = apply {
                if (key != null) updates[key] = values?.toSet()
            }
            override fun putInt(key: String?, value: Int) = apply { if (key != null) updates[key] = value }
            override fun putLong(key: String?, value: Long) = apply { if (key != null) updates[key] = value }
            override fun putFloat(key: String?, value: Float) = apply { if (key != null) updates[key] = value }
            override fun putBoolean(key: String?, value: Boolean) = apply { if (key != null) updates[key] = value }
            override fun remove(key: String?) = apply { if (key != null) removals.add(key) }
            override fun clear() = apply { clearAll = true }
            override fun commit(): Boolean {
                apply()
                return true
            }
            override fun apply() {
                if (clearAll) data.clear()
                removals.forEach { data.remove(it) }
                updates.forEach { (k, v) ->
                    if (v == null) data.remove(k) else data[k] = v
                }
            }
        }
    }
}
