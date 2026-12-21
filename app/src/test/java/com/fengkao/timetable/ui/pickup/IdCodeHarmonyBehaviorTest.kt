package com.fengkao.timetable.ui.pickup

import com.fengkao.timetable.data.pickup.PlatformRegistry
import com.fengkao.timetable.data.pickup.SessionRepository
import com.fengkao.timetable.data.pickup.model.CodeType
import com.fengkao.timetable.data.pickup.model.Credential
import com.fengkao.timetable.data.pickup.model.ExpressDetail
import com.fengkao.timetable.data.pickup.model.ExpressItem
import com.fengkao.timetable.data.pickup.model.IdentityCode
import com.fengkao.timetable.data.pickup.model.PickupCode
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.PlatformError
import com.fengkao.timetable.data.pickup.platform.api.CapturedRequest
import com.fengkao.timetable.data.pickup.platform.api.PlatformAdapter
import com.fengkao.timetable.data.pickup.platform.taobao.CainiaoOutboundProvider
import com.fengkao.timetable.data.pickup.storage.PickupCredentialStore
import com.fengkao.timetable.data.pickup.storage.SavedCredential
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.MultiFormatReader
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class IdCodeHarmonyBehaviorTest {
    private val sf = Platform.SF
    private val tb = Platform.TAOBAO
    private val pdd = Platform.PDD

    @Test fun qrPayloadEncodableAsCode128DefaultsToBarcodeAndRoundTripsWithoutMutation() {
        val payloads = listOf("XNST0123456789012345", "DEMO SF 01", "A".repeat(80))
        for (payload in payloads) {
            val code = IdentityCode(tb, CodeType.QR, payload, 60_000L)
            assertTrue(canRenderIdentityCode(payload, CodeType.BARCODE))
            assertTrue(canToggleBarcodeFormat(code))
            assertEquals(CodeType.BARCODE, resolveDisplayCodeType(code))
            assertEquals(CodeType.QR, resolveDisplayCodeType(code, preferredBarcode = false))
            assertEquals(CodeType.BARCODE, resolveDisplayCodeType(code, preferredBarcode = true))

            for ((type, expectedFormat) in listOf(
                CodeType.BARCODE to BarcodeFormat.CODE_128,
                CodeType.QR to BarcodeFormat.QR_CODE,
            )) {
                val matrix = identityMatrix(payload, type)
                val pixels = IntArray(matrix.width * matrix.height) {
                    if (matrix[it % matrix.width, it / matrix.width]) 0xFF000000.toInt() else -1
                }
                val decoded = MultiFormatReader().decode(
                    BinaryBitmap(HybridBinarizer(RGBLuminanceSource(matrix.width, matrix.height, pixels))),
                )
                assertEquals(expectedFormat, decoded.barcodeFormat)
                assertEquals(payload, decoded.text)
            }
        }
    }

    @Test fun nonBarcodeQrStaysQrAndNeverTruncatesInvalidBarcodes() {
        for (qrOnly in listOf("示例身份码", "x".repeat(81), "x".repeat(512), "line1\nline2", "bad\u007Fchar")) {
            val code = IdentityCode(tb, CodeType.QR, qrOnly, 60_000L)
            assertTrue(qrOnly, canRenderIdentityCode(qrOnly, CodeType.QR))
            assertFalse(qrOnly, canRenderIdentityCode(qrOnly, CodeType.BARCODE))
            assertFalse(qrOnly, canToggleBarcodeFormat(code))
            assertEquals(CodeType.QR, resolveDisplayCodeType(code))
            assertEquals(CodeType.QR, resolveDisplayCodeType(code, preferredBarcode = true))
            val failed = runCatching { identityMatrix(qrOnly, CodeType.BARCODE) }.isFailure
            assertTrue("Should reject unencodable Code 128 without truncation: $qrOnly", failed)
        }
        for (bad in listOf("", "   ", "Null", " null ", "x".repeat(513))) {
            assertFalse(bad, canRenderIdentityCode(bad, CodeType.QR))
            assertFalse(bad, canRenderIdentityCode(bad, CodeType.BARCODE))
        }
        assertFalse(canRenderIdentityCode("https://example.com/code.png", CodeType.IMAGE_URL))
        val nativeBarcode = IdentityCode(sf, CodeType.BARCODE, "DEMO-SF-NOT-VALID-1", 60_000L)
        assertFalse(canToggleBarcodeFormat(nativeBarcode))
        assertEquals(CodeType.BARCODE, resolveDisplayCodeType(nativeBarcode, preferredBarcode = false))
    }

    @Test fun countdownUsesExpiryCopyInsteadOfRefreshCopy() {
        assertEquals("", formatIdentityCountdown(null))
        assertEquals("", formatIdentityCountdown(0L))
        assertEquals("", formatIdentityCountdown(-5L))
        assertEquals("0:05 后失效", formatIdentityCountdown(5L))
        assertEquals("1:05 后失效", formatIdentityCountdown(65L))
        assertEquals("60:00 后失效", formatIdentityCountdown(3600L))
        for (sec in listOf(1L, 59L, 60L, 180L)) {
            val text = formatIdentityCountdown(sec)
            assertTrue(text.endsWith(" 后失效"))
            assertFalse(text.contains("后刷新"))
        }
    }

    @Test fun fullscreenBarcodeRotatesInPortraitAndKeepsCardHeightStableAcrossFormats() {
        val portraitBar = computeFullscreenCodeLayout(360f, 790f, CodeType.BARCODE, demo = false)
        assertEquals(90f, portraitBar.rotationDegrees, 0f)
        assertTrue(portraitBar.barcodeLengthDp > 360f)
        assertTrue(portraitBar.barcodeLengthDp <= 790f - 150f)
        assertTrue(portraitBar.barcodeHeightDp + 46f <= 360f - 48f)

        val landscapeBar = computeFullscreenCodeLayout(790f, 360f, CodeType.BARCODE, demo = false)
        assertEquals(0f, landscapeBar.rotationDegrees, 0f)
        assertTrue(landscapeBar.barcodeLengthDp > 360f)
        assertTrue(landscapeBar.barcodeLengthDp <= 790f - 48f)

        val portraitQr = computeFullscreenCodeLayout(360f, 790f, CodeType.QR, demo = false)
        assertEquals(0f, portraitQr.rotationDegrees, 0f)
        assertTrue(portraitQr.qrSizeDp + 64f <= 360f)
        assertTrue(portraitQr.qrSizeDp + 196f <= 790f)

        val landscapeQr = computeFullscreenCodeLayout(790f, 360f, CodeType.QR, demo = false)
        assertEquals(0f, landscapeQr.rotationDegrees, 0f)
        assertTrue(landscapeQr.qrSizeDp + 196f <= 360f)

        val demoBar = computeFullscreenCodeLayout(360f, 790f, CodeType.BARCODE, demo = true)
        assertEquals(90f, demoBar.rotationDegrees, 0f)
        assertTrue(demoBar.barcodeLengthDp < portraitBar.barcodeLengthDp)

        for (viewport in listOf(380f, 492f, 650f, 840f)) {
            val cardHeight = computeIdentityCardHeightDp(viewport, pickerRows = 1, fontScale = 1f)
            assertTrue(cardHeight in 244f..296f)
        }
    }

    @Test fun switchingPlatformsRetainsUnexpiredCodesAndKeepsTaobaoAndCainiaoSeparate() = runTest {
        val session = SessionRepository(MemoryCredStore(), backgroundScope)
        session.upsert(Credential(sf, "sf-tok", capturedAt = 100))
        session.upsert(Credential(tb, "tb-tok", capturedAt = 101))
        session.upsert(Credential(pdd, "pdd-tok", capturedAt = 102))

        val sfAdapter = FakeAdapter(sf).apply {
            identity = { IdentityCode(sf, CodeType.BARCODE, "SF-CODE-1", currentTime + 60_000L) }
        }
        val tbAdapter = FakeAdapter(tb).apply {
            identity = { IdentityCode(tb, CodeType.QR, "TB-QR-1", currentTime + 60_000L) }
            outbound = { IdentityCode(tb, CodeType.BARCODE, "CN-OUT-1", currentTime + 60_000L) }
        }
        val pddAdapter = FakeAdapter(pdd).apply {
            identity = { IdentityCode(pdd, CodeType.BARCODE, "PDD-CODE-1", currentTime + 60_000L) }
        }
        val vm = IdCodeViewModel(registry(sfAdapter, tbAdapter, pddAdapter), session) { currentTime }
        val visible = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertEquals("SF-CODE-1", vm.state.value.code?.content)
        assertEquals(1, sfAdapter.identityRequests)

        vm.select(IdentityEntry.TAOBAO)
        runCurrent()
        assertEquals("TB-QR-1", vm.state.value.code?.content)
        assertEquals(CodeType.QR, vm.state.value.code?.type)
        assertEquals(1, tbAdapter.identityRequests)

        vm.select(IdentityEntry.CAINIAO)
        runCurrent()
        assertEquals("CN-OUT-1", vm.state.value.code?.content)
        assertEquals(1, tbAdapter.outboundRequests)

        vm.select(IdentityEntry.PDD)
        runCurrent()
        assertEquals("PDD-CODE-1", vm.state.value.code?.content)
        assertEquals(1, pddAdapter.identityRequests)

        advanceTimeBy(10_000L)
        vm.select(IdentityEntry.TAOBAO)
        runCurrent()
        assertEquals("TB-QR-1", vm.state.value.code?.content)
        assertEquals(1, tbAdapter.identityRequests)

        vm.select(IdentityEntry.CAINIAO)
        runCurrent()
        assertEquals("CN-OUT-1", vm.state.value.code?.content)
        assertEquals(1, tbAdapter.outboundRequests)

        vm.select(IdentityEntry.SF)
        runCurrent()
        assertEquals("SF-CODE-1", vm.state.value.code?.content)
        assertEquals(1, sfAdapter.identityRequests)

        vm.select(IdentityEntry.PDD)
        runCurrent()
        assertEquals("PDD-CODE-1", vm.state.value.code?.content)
        assertEquals(1, pddAdapter.identityRequests)

        visible.cancelAndJoin()
    }

    @Test fun foregroundExpiryClearsOldCodeBeforeRefetchAndBackgroundExpiryRefetchesOnResume() = runTest {
        val session = SessionRepository(MemoryCredStore(), backgroundScope)
        session.upsert(Credential(tb, "tb-tok", capturedAt = 100))
        var seq = 0
        val adapter = FakeAdapter(tb).apply {
            identity = {
                val n = ++seq
                if (n == 3) delay(500L)
                IdentityCode(tb, CodeType.QR, "TB-$n", currentTime + 1_200L)
            }
        }
        val vm = IdCodeViewModel(registry(adapter), session) { currentTime }
        var visible = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertEquals("TB-1", vm.state.value.code?.content)
        assertEquals(1, adapter.identityRequests)

        // Leave and return before expiry: reuses unexpired code without refetching.
        advanceTimeBy(500L)
        visible.cancelAndJoin()
        assertNull(vm.state.value.code)
        advanceTimeBy(300L)
        visible = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertEquals("TB-1", vm.state.value.code?.content)
        assertEquals(1, adapter.identityRequests)

        // Expire in background: discards old code with zero background requests, fetches once on return.
        visible.cancelAndJoin()
        advanceTimeBy(500L)
        assertEquals(1, adapter.identityRequests)
        visible = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertEquals("TB-2", vm.state.value.code?.content)
        assertEquals(2, adapter.identityRequests)

        // Expire in foreground: immediately clears old code while replacement fetch is in-flight.
        advanceTimeBy(1_200L)
        runCurrent()
        assertNull(vm.state.value.code)
        assertTrue(vm.state.value.loading)
        assertEquals(3, adapter.identityRequests)
        advanceTimeBy(500L)
        runCurrent()
        assertEquals("TB-3", vm.state.value.code?.content)
        assertFalse(vm.state.value.loading)

        visible.cancelAndJoin()
    }

    @Test fun manualRefreshFailureRetainsUnexpiredCodeUntilDeadlineAndReloginClearsIt() = runTest {
        val session = SessionRepository(MemoryCredStore(), backgroundScope)
        session.upsert(Credential(tb, "tb-tok", capturedAt = 100))
        val adapter = FakeAdapter(tb).apply {
            identity = { IdentityCode(tb, CodeType.QR, "TB-KEEP", currentTime + 2_000L) }
        }
        val vm = IdCodeViewModel(registry(adapter), session) { currentTime }
        val visible = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertEquals("TB-KEEP", vm.state.value.code?.content)

        // Transient failure keeps unexpired code and emits refresh failure notice.
        adapter.identity = { delay(400L); throw IOException("offline") }
        vm.refresh()
        runCurrent()
        assertTrue(vm.state.value.loading)
        assertEquals("TB-KEEP", vm.state.value.code?.content)
        advanceTimeBy(400L)
        runCurrent()
        assertFalse(vm.state.value.loading)
        assertEquals("TB-KEEP", vm.state.value.code?.content)
        assertNotNull(vm.state.value.error)
        assertEquals(1L, vm.state.value.refreshNoticeId)

        // Invalid / already-expired server payload also retains still-valid old code.
        adapter.identity = { IdentityCode(tb, CodeType.QR, "TB-EXPIRED", currentTime - 1L) }
        vm.refresh()
        runCurrent()
        assertEquals("TB-KEEP", vm.state.value.code?.content)
        assertEquals(2L, vm.state.value.refreshNoticeId)
        assertTrue(vm.state.value.error.orEmpty().contains("过期"))

        // If old code expires mid-refresh, it is immediately cleared and never restored on failure.
        adapter.identity = { delay(2_000L); throw IOException("still offline") }
        vm.refresh()
        runCurrent()
        assertEquals("TB-KEEP", vm.state.value.code?.content)
        advanceTimeBy(1_600L)
        runCurrent()
        assertNull(vm.state.value.code)
        assertTrue(vm.state.value.loading)
        advanceTimeBy(400L)
        runCurrent()
        assertNull(vm.state.value.code)
        assertFalse(vm.state.value.loading)
        assertNotNull(vm.state.value.error)

        // Recover with a fresh code, then verify NeedRelogin drops it immediately and demands relogin.
        adapter.identity = { IdentityCode(tb, CodeType.QR, "TB-AUTH", currentTime + 60_000L) }
        vm.refresh()
        runCurrent()
        assertEquals("TB-AUTH", vm.state.value.code?.content)

        adapter.identity = { throw PlatformError.NeedRelogin(tb) }
        vm.refresh()
        runCurrent()
        assertNull(vm.state.value.code)
        assertFalse(vm.state.value.loggedIn)
        assertTrue(session.loginStates.value.getValue(tb).needRelogin)
        assertTrue(vm.state.value.error.orEmpty().contains("重新登录"))

        visible.cancelAndJoin()
    }

    @Test fun accountSwitchLogoutAndInvalidationEvictBothTaobaoAndCainiaoCachedCodes() = runTest {
        val session = SessionRepository(MemoryCredStore(), backgroundScope)
        val sfCred = Credential(sf, "sf-1", capturedAt = 100)
        val tbCred1 = Credential(tb, "tb-1", capturedAt = 101)
        session.upsert(sfCred)
        session.upsert(tbCred1)

        var tbVer = 0
        var cnVer = 0
        val sfAdapter = FakeAdapter(sf).apply {
            identity = { IdentityCode(sf, CodeType.BARCODE, "SF-STAY", currentTime + 60_000L) }
        }
        val tbAdapter = FakeAdapter(tb).apply {
            identity = { IdentityCode(tb, CodeType.QR, "TB-${++tbVer}", currentTime + 60_000L) }
            outbound = { IdentityCode(tb, CodeType.BARCODE, "CN-${++cnVer}", currentTime + 60_000L) }
        }
        val vm = IdCodeViewModel(registry(sfAdapter, tbAdapter), session) { currentTime }
        val visible = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertEquals("SF-STAY", vm.state.value.code?.content)

        vm.select(IdentityEntry.TAOBAO)
        runCurrent()
        assertEquals("TB-1", vm.state.value.code?.content)

        vm.select(IdentityEntry.CAINIAO)
        runCurrent()
        assertEquals("CN-1", vm.state.value.code?.content)

        // Switch away to SF, then replace Taobao account: both TB-1 and CN-1 must be evicted.
        vm.select(IdentityEntry.SF)
        runCurrent()
        session.upsert(Credential(tb, "tb-2", capturedAt = 200))
        runCurrent()

        vm.select(IdentityEntry.TAOBAO)
        runCurrent()
        assertEquals("TB-2", vm.state.value.code?.content)
        assertEquals(2, tbAdapter.identityRequests)

        vm.select(IdentityEntry.CAINIAO)
        runCurrent()
        assertEquals("CN-2", vm.state.value.code?.content)
        assertEquals(2, tbAdapter.outboundRequests)

        // SF cache stays intact across Taobao account change.
        vm.select(IdentityEntry.SF)
        runCurrent()
        assertEquals("SF-STAY", vm.state.value.code?.content)
        assertEquals(1, sfAdapter.identityRequests)

        // Logout clears both Taobao and Cainiao caches.
        session.clear(tb)
        runCurrent()
        vm.select(IdentityEntry.TAOBAO)
        runCurrent()
        assertNull(vm.state.value.code)
        assertFalse(vm.state.value.loggedIn)
        vm.select(IdentityEntry.CAINIAO)
        runCurrent()
        assertNull(vm.state.value.code)
        assertFalse(vm.state.value.loggedIn)

        // Marking SF session invalid drops SF's cached code too.
        val currentSf = session.credentials.value.getValue(sf)
        session.markChecked(currentSf, false)
        runCurrent()
        vm.select(IdentityEntry.SF)
        runCurrent()
        assertNull(vm.state.value.code)
        assertFalse(vm.state.value.loggedIn)

        visible.cancelAndJoin()
    }

    private fun registry(vararg adapters: FakeAdapter) =
        PlatformRegistry(adapters.associateBy { it.platform })

    private class MemoryCredStore : PickupCredentialStore {
        private val items = mutableMapOf<String, SavedCredential>()
        override fun save(cred: SavedCredential) { items[cred.platform] = cred }
        override fun load(platform: String): SavedCredential? = items[platform]
        override fun clear(platform: String) { items.remove(platform) }
    }

    private class FakeAdapter(override val platform: Platform) : PlatformAdapter, CainiaoOutboundProvider {
        var identityRequests = 0
        var outboundRequests = 0
        var identity: suspend () -> IdentityCode = { error("unexpected identity") }
        var outbound: suspend () -> IdentityCode = { error("unexpected outbound") }

        override suspend fun fetchIdentityCode(cred: Credential): IdentityCode {
            identityRequests++
            return identity()
        }

        override suspend fun fetchCainiaoOutbound(cred: Credential): IdentityCode {
            outboundRequests++
            return outbound()
        }

        override suspend fun checkAlive(cred: Credential) = true
        override suspend fun fetchExpressList(cred: Credential, page: Int): List<ExpressItem> = emptyList()
        override suspend fun fetchPickupCode(cred: Credential, expressId: String): PickupCode? = null
        override suspend fun fetchDetail(cred: Credential, item: ExpressItem): ExpressDetail? = null
        override suspend fun sendSmsCode(phone: String) = error("offline")
        override suspend fun loginWithSmsCode(phone: String, smsCode: String): Credential = error("offline")
        override fun loginUrl(): String = error("offline")
        override fun detectLoginSuccess(req: CapturedRequest, cookies: Map<String, String>): Credential? = null
    }
}
