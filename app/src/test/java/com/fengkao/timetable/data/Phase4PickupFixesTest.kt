package com.fengkao.timetable.data

import android.content.SharedPreferences
import com.fengkao.timetable.data.pickup.SessionRepository
import com.fengkao.timetable.data.pickup.model.CodeType
import com.fengkao.timetable.data.pickup.model.Credential
import com.fengkao.timetable.data.pickup.model.ExpressItem
import com.fengkao.timetable.data.pickup.model.IdentityCode
import com.fengkao.timetable.data.pickup.model.PickupCode
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.PlatformError
import com.fengkao.timetable.data.pickup.platform.api.CapturedRequest
import com.fengkao.timetable.data.pickup.platform.api.LoginMode
import com.fengkao.timetable.data.pickup.platform.api.PlatformAdapter
import com.fengkao.timetable.data.pickup.platform.sf.SfAdapter
import com.fengkao.timetable.data.pickup.platform.taobao.TaobaoCookieStore
import com.fengkao.timetable.data.pickup.platform.taobao.TaobaoMtopClient
import com.fengkao.timetable.data.pickup.sms.SmsCodeExtractor
import com.fengkao.timetable.data.pickup.storage.CredentialStore
import com.fengkao.timetable.data.pickup.storage.PickupCredentialStore
import com.fengkao.timetable.data.pickup.storage.SavedCredential
import com.fengkao.timetable.ui.pickup.identityMatrix
import java.io.IOException
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

@kotlinx.coroutines.ExperimentalCoroutinesApi
class Phase4PickupFixesTest {

    @Test
    fun smsExtractorSkipsHotlinesDatesAndUnusableSegmentedMatches() {
        val now = 1_735_000_000_000L
        assertNull(SmsCodeExtractor.extract("【顺丰】您的包裹有问题请联系客服 400-811-1111 处理", now))
        assertNull(SmsCodeExtractor.extract("【菜鸟驿站】您的包裹预计 26-12-25 送达驿站", now))
        assertNull(SmsCodeExtractor.extract("【圆通】包裹于 2026-12-25 入库", now))

        val picked = SmsCodeExtractor.extract("【中通】包裹将于 26-12-25 到站，请至菜鸟驿站 5-2-1088 领取", now)
        assertNotNull(picked)
        assertEquals("5-2-1088", picked?.code)
    }

    @Test
    fun smsRetainedAllowsSmallForwardClockSkew() {
        val now = 1_735_000_000_000L
        val slightFuture = SmsCodeExtractor.SmsPickup("a|菜鸟驿站|1", "1-2-3456", "", "菜鸟驿站", null, now + 120_000L)
        val farFuture = SmsCodeExtractor.SmsPickup("b|菜鸟驿站|1", "2-3-4567", "", "菜鸟驿站", null, now + 600_000L)
        val kept = SmsCodeExtractor.retained(listOf(slightFuture, farFuture), now)
        assertEquals(listOf(slightFuture.id), kept.map { it.id })
    }

    @Test
    fun credentialStoreIsolatesSingleKeyJsonErrorAndSkipsEmptyClear() {
        var opened = 0
        var resets = 0
        var hasData = false
        val prefs = MemPrefs()
        val store = CredentialStore(
            hasRawData = { hasData },
            openEncryptedPrefs = { opened++; prefs },
            resetRawStorage = { resets++; hasData = false; prefs.clearAll() },
        )
        store.clear("SF")
        assertEquals(0, opened)

        hasData = true
        store.save(SavedCredential("TAOBAO", "tb-tok", mapOf("unb" to "123"), 10L))
        prefs.edit().putString("SF", "{not-json").commit()

        assertNull(store.load("SF"))
        assertEquals(0, resets)
        assertNull(store.consumeStorageWarning())
        assertEquals("tb-tok", store.load("TAOBAO")?.token)
        assertNull(prefs.getString("SF", null))
    }

    @Test
    fun sessionRepositoryHandlesQuietSaveFailureAndOfflineVerifyRetry() = runTest {
        var failSaves = false
        var checkCalls = 0
        val backing = object : PickupCredentialStore {
            private val map = mutableMapOf<String, SavedCredential>()
            override fun save(cred: SavedCredential) {
                if (failSaves) throw IllegalStateException("keystore busy")
                map[cred.platform] = cred
            }
            override fun load(platform: String): SavedCredential? = map[platform]
            override fun clear(platform: String) {
                map.remove(platform)
            }
        }
        backing.save(SavedCredential("SF", "old-sf", mapOf("mimp" to "1"), 1L))
        backing.save(SavedCredential("PDD", "old-pdd", emptyMap(), 2L))
        val repo = SessionRepository(backing, this)

        failSaves = true
        repo.updateTokenQuietly(Platform.SF, "old-sf", "new-sf")
        assertEquals("old-sf", repo.credentials.value[Platform.SF]?.token)

        val offlineAdapter = object : PlatformAdapter {
            override val platform = Platform.SF
            override val loginMode = LoginMode.PHONE_CODE
            override fun loginUrl() = ""
            override suspend fun sendSmsCode(phone: String) = Unit
            override suspend fun loginWithSmsCode(phone: String, smsCode: String) =
                Credential(platform, "tok", emptyMap(), 0L)
            override fun detectLoginSuccess(req: CapturedRequest, cookies: Map<String, String>) = null
            override suspend fun checkAlive(cred: Credential): Boolean {
                checkCalls++
                throw PlatformError.NetworkError(platform, IOException("offline"))
            }
            override suspend fun fetchIdentityCode(cred: Credential) = IdentityCode(platform, CodeType.QR, "x")
            override suspend fun fetchExpressList(cred: Credential, page: Int) = emptyList<ExpressItem>()
            override suspend fun fetchPickupCode(cred: Credential, expressId: String): PickupCode? = null
        }
        val pddOffline = object : PlatformAdapter by offlineAdapter {
            override val platform = Platform.PDD
        }
        val adapters = mapOf(Platform.SF to offlineAdapter, Platform.PDD to pddOffline)
        repo.verifyAll(adapters)
        advanceUntilIdle()
        assertEquals(2, checkCalls)

        // All checks failed transiently, so lastVerifyAt was not locked out for 10 min.
        repo.verifyAll(adapters)
        advanceUntilIdle()
        assertEquals(4, checkCalls)
    }

    @Test
    fun sfFindTracksContinuesPastEmptySiblings() {
        val adapter = SfAdapter()
        val payload = Json.parseToJsonElement(
            """
            {
              "meta": {"empty": []},
              "nested": {
                "ignored": [{"foo": "bar"}],
                "routes": [{"acceptTime": "2026-12-25 10:00:00", "remark": "已到达驿站"}]
              }
            }
            """.trimIndent(),
        )
        val found = adapter.findTracks(payload)
        assertEquals(1, found.size)
        assertTrue(found.first().toString().contains("已到达驿站"))
    }

    @Test
    fun taobaoSetCookieParsingIgnoresDeletedExpiredAndUsesLastValid() {
        val now = 1_735_000_000_000L
        val lines = listOf(
            "_m_h5_tk=first_123; Path=/",
            "_m_h5_tk=deleted; Max-Age=0; Path=/",
            "_m_h5_tk=second_456; Path=/",
            "_m_h5_tk=stale_789; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/",
        )
        assertNull(TaobaoMtopClient.extractSetCookieValue(lines, "_m_h5_tk", now))

        val validLines = listOf(
            "_m_h5_tk=expired; Max-Age=0; Path=/",
            "_m_h5_tk=fresh_999; Path=/",
        )
        assertEquals("fresh_999", TaobaoMtopClient.extractSetCookieValue(validLines, "_m_h5_tk", now))

        val store = TaobaoCookieStore(mapOf("a" to "1", "b" to "2"))
        store.store(listOf("a=old; Max-Age=0", "b=updated; Path=/"))
        assertNull(store["a"])
        assertEquals("updated", store["b"])
    }

    @Test
    fun qrIdentityMatrixEncodesAtCompactIntegerScaledResolution() {
        val matrix = identityMatrix("https://example.com/code/12345", CodeType.QR)
        assertTrue("width=${matrix.width}", matrix.width in 80..400 && matrix.width % 4 == 0)
        assertEquals(matrix.width, matrix.height)
    }

    @Test
    fun sessionRepositoryVerifyAllRunsInParallel() = runTest {
        val backing = object : PickupCredentialStore {
            private val map = mutableMapOf<String, SavedCredential>()
            override fun save(cred: SavedCredential) { map[cred.platform] = cred }
            override fun load(platform: String): SavedCredential? = map[platform]
            override fun clear(platform: String) { map.remove(platform) }
        }
        backing.save(SavedCredential("SF", "s", emptyMap(), 1L))
        backing.save(SavedCredential("TAOBAO", "t", emptyMap(), 2L))
        val repo = SessionRepository(backing, this)
        var maxInFlight = 0
        var inFlight = 0
        fun adapter(p: Platform) = object : PlatformAdapter {
            override val platform = p
            override val loginMode = LoginMode.PHONE_CODE
            override fun loginUrl() = ""
            override suspend fun sendSmsCode(phone: String) = Unit
            override suspend fun loginWithSmsCode(phone: String, smsCode: String) =
                Credential(p, "tok", emptyMap(), 0L)
            override fun detectLoginSuccess(req: CapturedRequest, cookies: Map<String, String>) = null
            override suspend fun checkAlive(cred: Credential): Boolean {
                inFlight++
                if (inFlight > maxInFlight) maxInFlight = inFlight
                delay(50)
                inFlight--
                return true
            }
            override suspend fun fetchIdentityCode(cred: Credential) = IdentityCode(p, CodeType.QR, "x")
            override suspend fun fetchExpressList(cred: Credential, page: Int) = emptyList<ExpressItem>()
            override suspend fun fetchPickupCode(cred: Credential, expressId: String): PickupCode? = null
        }
        repo.verifyAll(mapOf(Platform.SF to adapter(Platform.SF), Platform.TAOBAO to adapter(Platform.TAOBAO)))
        advanceUntilIdle()
        assertEquals(2, maxInFlight)
    }

    private class MemPrefs : SharedPreferences {
        private val data = linkedMapOf<String, Any?>()
        fun clearAll() = data.clear()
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
        override fun edit(): SharedPreferences.Editor = object : SharedPreferences.Editor {
            private val updates = linkedMapOf<String, Any?>()
            private val removals = linkedSetOf<String>()
            private var clearAll = false
            override fun putString(k: String?, v: String?) = apply { if (k != null) updates[k] = v }
            override fun putStringSet(k: String?, v: MutableSet<String>?) = apply { if (k != null) updates[k] = v?.toSet() }
            override fun putInt(k: String?, v: Int) = apply { if (k != null) updates[k] = v }
            override fun putLong(k: String?, v: Long) = apply { if (k != null) updates[k] = v }
            override fun putFloat(k: String?, v: Float) = apply { if (k != null) updates[k] = v }
            override fun putBoolean(k: String?, v: Boolean) = apply { if (k != null) updates[k] = v }
            override fun remove(k: String?) = apply { if (k != null) removals.add(k) }
            override fun clear() = apply { clearAll = true }
            override fun commit(): Boolean { apply(); return true }
            override fun apply() {
                if (clearAll) data.clear()
                removals.forEach(data::remove)
                updates.forEach { (k, v) -> if (v == null) data.remove(k) else data[k] = v }
            }
        }
        override fun registerOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
        override fun unregisterOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
    }
}
