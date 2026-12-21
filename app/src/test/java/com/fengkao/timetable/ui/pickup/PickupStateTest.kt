package com.fengkao.timetable.ui.pickup

import com.fengkao.timetable.data.pickup.StationLease
import androidx.lifecycle.viewModelScope
import com.fengkao.timetable.data.pickup.PlatformRegistry
import com.fengkao.timetable.data.pickup.SessionRepository
import com.fengkao.timetable.data.pickup.model.*
import com.fengkao.timetable.data.pickup.platform.api.CapturedRequest
import com.fengkao.timetable.data.pickup.platform.api.PlatformAdapter
import com.fengkao.timetable.data.pickup.platform.taobao.CainiaoOutboundProvider
import com.fengkao.timetable.data.pickup.sms.SmsCodeExtractor
import com.fengkao.timetable.data.pickup.sms.SmsCodeExtractor.SmsPickup
import com.fengkao.timetable.data.pickup.storage.ExpressLocalStore
import com.fengkao.timetable.data.pickup.storage.PickupCredentialStore
import com.fengkao.timetable.data.pickup.storage.SavedCredential
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.MultiFormatReader
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import kotlinx.coroutines.*
import kotlinx.coroutines.test.*
import org.junit.Assert.*
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class PickupStateTest {
    private val sf = Platform.SF
    private val tb = Platform.TAOBAO
    private val pdd = Platform.PDD
    private val first = Credential(sf, "fake-a", capturedAt = 100)
    private val other = Credential(sf, "fake-b", capturedAt = 200)

    @Test fun oldSessionCannotOverwriteNewLoginOrReappearAfterLogout() {
        val memory = MemoryStore()
        val session = SessionRepository(memory)
        session.upsert(first)
        session.upsert(other)
        session.updateTokenQuietly(sf, first.token, "stale")
        session.rememberSfSegment(first, "1234567890")
        session.markChecked(first, false)
        assertEquals(other, session.credentials.value[sf])
        assertTrue(session.loginStates.value.getValue(sf).loggedIn)
        assertEquals(other, SessionRepository(memory).credentials.value[sf])
        session.clear(sf)
        session.updateTokenQuietly(sf, other.token, "stale")
        session.rememberSfSegment(other, "1234567890")
        assertTrue(session.credentials.value.isEmpty())
        assertTrue(SessionRepository(memory).credentials.value.isEmpty())
        assertFalse(session.loginStates.value.getValue(sf).loggedIn)
    }

    @Test fun concurrentRenewalKeepsTheNewestCookieAndSegment() {
        val session = SessionRepository(MemoryStore())
        session.upsert(first)
        session.updateTokenQuietly(sf, first.token, "fresh")
        session.updateTokenQuietly(sf, first.token, "late")
        session.rememberSfSegment(first, "1234567890")
        val renewed = session.credentials.value.getValue(sf)
        assertEquals("fresh", renewed.token)
        assertEquals("1234567890", renewed.extra["staticSeg"])
        assertEquals(first.capturedAt, renewed.capturedAt)
        session.upsert(first)
        assertFalse(session.isCurrent(first))
    }

    @Test fun networkFailureIsNotALogoutAndStaleProbeCannotUndoLogout() = runTest {
        val session = SessionRepository(MemoryStore(), backgroundScope)
        val via = Adapter(sf)
        session.upsert(first)
        via.probe = { throw IOException() }
        session.verifyAll(mapOf(sf to via))
        runCurrent()
        assertTrue(session.loginStates.value.getValue(sf).loggedIn)
        via.probe = { delay(500); true }
        session.verifyAll(mapOf(sf to via), force = true)
        runCurrent()
        session.clear(sf)
        advanceTimeBy(501)
        assertFalse(session.loginStates.value.getValue(sf).loggedIn)
    }

    @Test fun expiredCodeIsRemovedAndFailedRenewalDoesNotLoop() = runTest {
        val session = SessionRepository(MemoryStore(), backgroundScope)
        session.upsert(first)
        val via = Adapter(sf)
        var count = 0
        via.identity = {
            if (++count > 1) throw IOException("private diagnostic")
            IdentityCode(sf, CodeType.BARCODE, "TEST-A", currentTime + 1500)
        }
        val vm = IdCodeViewModel(registry(via), session) { currentTime }
        val visible = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertEquals(2L, vm.state.value.seconds)
        advanceTimeBy(1499)
        assertEquals(1, count)
        assertNotNull(vm.state.value.code)
        advanceTimeBy(60_000)
        assertEquals(2, count)
        assertNull(vm.state.value.code)
        assertFalse(vm.state.value.error.orEmpty().contains("private diagnostic"))
        vm.refresh()
        runCurrent()
        assertEquals(3, count)
        visible.cancelAndJoin()
        advanceTimeBy(120_000)
        assertEquals(3, count)
    }

    @Test fun onlyFetchesSelectedAccountAndDropsCodeOnLogoutOrBackground() = runTest {
        val session = SessionRepository(MemoryStore(), backgroundScope)
        session.upsert(first)
        session.upsert(Credential(tb, "fake-tb", capturedAt = 102))
        val slow = Adapter(sf)
        val fast = Adapter(tb)
        slow.identity = { withContext(NonCancellable) { delay(100) }; IdentityCode(sf, CodeType.BARCODE, "old") }
        fast.identity = { IdentityCode(tb, CodeType.QR, "new") }
        val vm = IdCodeViewModel(registry(slow, fast), session) { currentTime }
        val visible = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertEquals(0, fast.identityRequests)
        vm.select(tb)
        advanceTimeBy(120)
        assertEquals("new", vm.state.value.code?.content)
        assertEquals(1, fast.identityRequests)
        session.clear(tb)
        runCurrent()
        assertNull(vm.state.value.code)
        assertFalse(vm.state.value.loggedIn)
        session.upsert(Credential(tb, "fake-next", capturedAt = 105))
        runCurrent()
        assertEquals(2, fast.identityRequests)
        visible.cancelAndJoin()
        assertNull(vm.state.value.code)
        advanceTimeBy(200_000)
        assertEquals(2, fast.identityRequests)
    }

    @Test fun returningFromLoginOpensTheNewlyConnectedPlatformAndPreservesManualChoice() = runTest {
        val session = SessionRepository(MemoryStore(), backgroundScope)
        val via = Adapter(pdd).apply { identity = { IdentityCode(pdd, CodeType.BARCODE, "PDD-TEST") } }
        val second = Adapter(tb).apply { identity = { IdentityCode(tb, CodeType.QR, "TB-TEST") } }
        val vm = IdCodeViewModel(registry(via, second), session) { currentTime }
        var visible = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertNull(vm.state.value.code)
        visible.cancelAndJoin()
        session.upsert(Credential(pdd, "fake-pdd", capturedAt = 100))
        visible = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertEquals(pdd, vm.state.value.selected)
        assertEquals("PDD-TEST", vm.state.value.code?.content)
        visible.cancelAndJoin()
        session.upsert(Credential(tb, "fake-tb", capturedAt = 102))
        visible = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertEquals(tb, vm.state.value.selected)
        assertEquals("TB-TEST", vm.state.value.code?.content)
        vm.select(pdd)
        runCurrent()
        visible.cancelAndJoin()
        backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertEquals(pdd, vm.state.value.selected)
    }

    @Test fun cainiaoRequiresExplicitChoiceAndSharesOnlyTheLogin() = runTest {
        val session = SessionRepository(MemoryStore(), backgroundScope)
        session.upsert(Credential(tb, "fake", capturedAt = 100))
        var outboundCalls = 0
        val via = Adapter(tb).apply {
            identity = { throw PlatformError.NeedActivate(tb, "private server response") }
            outbound = { credential ->
                assertEquals(tb, credential.platform)
                outboundCalls++
                IdentityCode(tb, CodeType.BARCODE, "OUT-TEST-1", currentTime + 3000)
            }
        }
        val vm = IdCodeViewModel(registry(via), session) { currentTime }
        val visible = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertTrue(vm.state.value.needsActivation)
        assertTrue(vm.state.value.loggedIn)
        assertFalse(vm.state.value.error.orEmpty().contains("private"))
        assertEquals(0, outboundCalls)
        vm.select(IdentityEntry.CAINIAO)
        runCurrent()
        assertEquals("OUT-TEST-1", vm.state.value.code?.content)
        assertFalse(vm.state.value.needsActivation)
        assertEquals(1, outboundCalls)
        visible.cancelAndJoin()
        assertNull(vm.state.value.code)
        // Code expires while hidden: never re-fetches in background, then re-fetches once on return.
        advanceTimeBy(3_000)
        assertEquals(1, outboundCalls)
        via.outbound = { throw PlatformError.NeedActivate(tb, "private") }
        val next = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertEquals(IdentityEntry.CAINIAO, vm.state.value.entry)
        assertTrue(vm.state.value.needsActivation)
        assertTrue(session.loginStates.value.getValue(tb).loggedIn)
        assertNull(vm.state.value.code)
        next.cancelAndJoin()
        via.outbound = { IdentityCode(tb, CodeType.BARCODE, "AFTER-BIND-2") }
        backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertEquals("AFTER-BIND-2", vm.state.value.code?.content)
        vm.select(tb)
        runCurrent()
        assertEquals(IdentityEntry.TAOBAO, vm.state.value.entry)
        assertNull(vm.state.value.code)
        assertEquals(2, via.identityRequests)
    }

    @Test fun lateTaobaoResponseCannotReplaceCainiaoBarcodeOnTheSameAccount() = runTest {
        val session = SessionRepository(MemoryStore(), backgroundScope)
        session.upsert(Credential(tb, "fake", capturedAt = 100))
        val via = Adapter(tb).apply {
            identity = { withContext(NonCancellable) { delay(90) }; IdentityCode(tb, CodeType.QR, "OLD-001") }
            outbound = { IdentityCode(tb, CodeType.BARCODE, "NEW-001") }
        }
        val vm = IdCodeViewModel(registry(via), session) { currentTime }
        backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        vm.select(IdentityEntry.CAINIAO)
        advanceTimeBy(100)
        assertEquals("NEW-001", vm.state.value.code?.content)
        assertEquals(CodeType.BARCODE, vm.state.value.code?.type)
        session.clear(tb)
        runCurrent()
        assertNull(vm.state.value.code)
        assertFalse(vm.state.value.loggedIn)
    }

    @Test fun selectedCainiaoDoesNotFallBackToAnotherAccountAfterCancelOrSessionExpiry() = runTest {
        val session = SessionRepository(MemoryStore(), backgroundScope)
        session.upsert(first)
        val sfService = Adapter(sf)
        val station = Adapter(tb).apply { outbound = { throw PlatformError.NeedRelogin(tb) } }
        val vm = IdCodeViewModel(registry(sfService, station), session) { currentTime }
        vm.select(IdentityEntry.CAINIAO)
        var visible = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertEquals(IdentityEntry.CAINIAO, vm.state.value.entry)
        assertFalse(vm.state.value.loggedIn)
        visible.cancelAndJoin()
        session.upsert(Credential(tb, "new", capturedAt = 300))
        repeat(2) {
            visible = backgroundScope.launch { vm.showWhileVisible() }
            runCurrent()
            assertEquals(IdentityEntry.CAINIAO, vm.state.value.entry)
            assertFalse(vm.state.value.loggedIn)
            assertTrue(session.loginStates.value.getValue(tb).needRelogin)
            assertFalse(vm.state.value.needsActivation)
            visible.cancelAndJoin()
        }
        assertEquals(0, sfService.identityRequests)
    }

    @Test fun explicitAccountButtonTakesPrecedenceAndRestoresOnlyTheSelectedTab() = runTest {
        val session = SessionRepository(MemoryStore(), backgroundScope)
        session.upsert(Credential(tb, "unpublished", capturedAt = 100))
        val saved = androidx.lifecycle.SavedStateHandle()
        var count = 0
        val station = Adapter(tb).apply {
            outbound = { IdentityCode(tb, CodeType.BARCODE, "SAMPLE-${++count}", currentTime + 60_000) }
        }
        val via = Adapter(sf)
        val registry = registry(station, via)
        val firstVm = IdCodeViewModel(registry, session, saved) { currentTime }
        session.upsert(other)
        firstVm.openCainiao()
        assertEquals(0, count)
        val visible = backgroundScope.launch { firstVm.showWhileVisible() }
        runCurrent()
        assertEquals("SAMPLE-1", firstVm.state.value.code?.content)
        visible.cancelAndJoin()
        assertNull(firstVm.state.value.code)
        assertEquals(setOf("identityEntry"), saved.keys())
        assertEquals("CAINIAO", saved.get<String>("identityEntry"))
        val restored = IdCodeViewModel(registry, session, saved) { currentTime }
        assertNull(restored.state.value.code)
        backgroundScope.launch { restored.showWhileVisible() }
        runCurrent()
        assertEquals(IdentityEntry.CAINIAO, restored.state.value.entry)
        assertEquals("SAMPLE-2", restored.state.value.code?.content)
        assertEquals(0, via.identityRequests)
        assertEquals(0, station.identityRequests)
    }

    @Test fun explicitlyChosenStationCanOpenItsOfficialPageOnlyOnceWithoutRetryLoops() = runTest {
        val session = SessionRepository(MemoryStore(), backgroundScope)
        session.upsert(Credential(tb, "unpublished", capturedAt = 100))
        val station = Adapter(tb)
        val vm = IdCodeViewModel(registry(station), session) { currentTime }
        for (action in StationRequirement.entries) {
            station.outbound = { throw PlatformError.NeedActivate(tb, "private", action) }
            vm.openCainiao()
            val visible = backgroundScope.launch { vm.showWhileVisible() }
            runCurrent()
            val auto = action == StationRequirement.VERIFICATION || action == StationRequirement.CHECK_WEB
            assertEquals(auto, vm.consumeStationWeb())
            assertFalse(vm.consumeStationWeb())
            vm.returnFromStationWeb()
            runCurrent()
            assertEquals(IdentityEntry.CAINIAO, vm.state.value.entry)
            assertEquals(action, vm.state.value.requirement)
            assertFalse(vm.consumeStationWeb())
            assertNull(vm.state.value.code)
            visible.cancelAndJoin()
            val resumed = backgroundScope.launch { vm.showWhileVisible() }
            runCurrent()
            assertFalse(vm.consumeStationWeb())
            resumed.cancelAndJoin()
        }
    }

    @Test fun stationWebOfferNeverFollowsAnotherAccountOrAutomaticCodeRenewal() = runTest {
        val session = SessionRepository(MemoryStore(), backgroundScope)
        session.upsert(Credential(tb, "first", capturedAt = 100))
        var ready = false
        val station = Adapter(tb).apply {
            outbound = {
                if (!ready) throw PlatformError.NeedActivate(tb, "private", StationRequirement.CHECK_WEB)
                IdentityCode(tb, CodeType.BARCODE, "SAMPLE-1", currentTime + 1000L)
            }
        }
        val vm = IdCodeViewModel(registry(station), session) { currentTime }
        vm.openCainiao()
        session.upsert(Credential(tb, "second", capturedAt = 101))
        val visible = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertFalse(vm.consumeStationWeb())
        visible.cancelAndJoin()
        ready = true
        vm.openCainiao()
        backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertEquals("SAMPLE-1", vm.state.value.code?.content)
        assertFalse(vm.consumeStationWeb())
        ready = false
        advanceTimeBy(1_000)
        runCurrent()
        assertNull(vm.state.value.code)
        assertFalse(vm.consumeStationWeb())
    }

    @Test fun officialRequirementDoesNotInvalidateTaobaoOrLeakTheOriginalResponse() = runTest {
        val session = SessionRepository(MemoryStore(), backgroundScope)
        session.upsert(Credential(tb, "unpublished", capturedAt = 100))
        val station = Adapter(tb)
        val vm = IdCodeViewModel(registry(station), session) { currentTime }
        vm.openCainiao()
        val titles = mutableSetOf<String>()
        StationRequirement.entries.forEach { requirement ->
            station.outbound = { throw PlatformError.NeedActivate(tb, "private", requirement) }
            val visible = backgroundScope.launch { vm.showWhileVisible() }
            runCurrent()
            val state = vm.state.value
            assertEquals(requirement, state.requirement)
            assertTrue(state.needsActivation)
            assertTrue(state.loggedIn)
            assertNull(state.code)
            assertFalse(state.error.orEmpty().contains("private"))
            assertTrue(session.loginStates.value.getValue(tb).loggedIn)
            titles.add(state.title)
            visible.cancelAndJoin()
        }
        assertEquals(StationRequirement.entries.size, titles.size)
        station.outbound = { throw PlatformError.ParseFailed(tb, "private") }
        backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertFalse(vm.state.value.needsActivation)
        assertNull(vm.state.value.code)
        assertTrue(vm.state.value.loggedIn)
    }

    @Test fun smsRecipientChangeRequiresANewCodeWithoutPrintingTheWholePhone() {
        val phone = "10000001234"
        val pending = MineUiState(smsSentTo = phone)
        assertNull(MineUiState().taobaoSmsHint(phone))
        assertFalse(pending.taobaoSmsHint(phone).orEmpty().contains(phone))
        assertTrue(pending.taobaoSmsHint(phone).orEmpty().contains("1234"))
        val other = "10000005678"
        assertEquals("手机号已更改，请重新获取验证码", pending.taobaoSmsHint(other))
        assertFalse(pending.canSubmitSms(tb, other, "4321"))
    }

    @Test fun onlyUnambiguousLocalLoginPhoneGetsAFourDigitHint() {
        assertEquals("1234", taobaoMobileSuffix(" 10000001234 "))
        for (phone in listOf(null, "", "100****1234", "1000000123", "+8610000001234", "10000001234 extra")) {
            assertNull(taobaoMobileSuffix(phone))
        }
    }

    @Test fun parcelListExplainsWhenStationNeedsAuthorizationWithoutInvalidatingLogin() = withMain {
        val memory = MemoryStore()
        val session = SessionRepository(memory, backgroundScope)
        session.upsert(Credential(tb, "unpublished", capturedAt = 100))
        val via = Adapter(tb).apply { list = { throw PlatformError.NeedActivate(tb, "private") } }
        val vm = ExpressViewModel(registry(via), session, memory)
        try {
            runCurrent()
            vm.refresh(force = true)
            runCurrent()
            assertTrue(session.loginStates.value.getValue(tb).loggedIn)
            assertEquals("菜鸟需要本人确认，请到「身份码 → 菜鸟」查看", vm.ui.value.error)
            assertFalse(vm.ui.value.error.orEmpty().contains("private"))
        } finally { vm.viewModelScope.cancel() }
    }

    @Test fun deniedListClearsAnOpenParcelAndDoesNotExposeTheOldCode() = withMain {
        val memory = MemoryStore()
        val session = SessionRepository(memory, backgroundScope)
        session.upsert(Credential(tb, "unpublished", capturedAt = 100))
        val item = parcel("SF123456789012").copy(platform = tb, pickupCode = "A-10-0001")
        val via = Adapter(tb).apply { list = { listOf(item) } }
        val vm = ExpressViewModel(registry(via), session, memory)
        try {
            runCurrent()
            vm.loadDetail(vm.ui.value.stations.single().items.single())
            runCurrent()
            assertNotNull(vm.ui.value.detailFor)
            via.list = { throw PlatformError.NeedActivate(tb, "private") }
            vm.refresh(force = true)
            runCurrent()
            assertTrue(vm.ui.value.stations.isEmpty())
            assertNull(vm.ui.value.detailFor)
            assertNull(vm.ui.value.searchResult)
            assertTrue(session.loginStates.value.getValue(tb).loggedIn)
        } finally { vm.viewModelScope.cancel() }
    }

    @Test fun crossLookupStopsAfterStationRequestsAuthorizationWithoutIncorrectRateLimit() = withMain {
        val memory = MemoryStore()
        val session = SessionRepository(memory, backgroundScope)
        session.upsert(first)
        session.upsert(Credential(tb, "unpublished", capturedAt = 101))
        val source = Adapter(sf).apply { list = { listOf(parcel("SF123456789012"), parcel("SF123456789013")) } }
        val extra = Adapter(tb).apply { queryError = PlatformError.NeedActivate(tb, "private") }
        val vm = ExpressViewModel(registry(source, extra), session, memory)
        try {
            runCurrent()
            vm.setCrossLookup(true)
            runCurrent()
            assertEquals(1, extra.queries)
            assertEquals("菜鸟需要本人确认，请到「身份码 → 菜鸟」查看", vm.ui.value.partialError)
            assertTrue(session.loginStates.value.getValue(tb).loggedIn)
            assertTrue(vm.ui.value.stations.single().items.all { it.pickupCode == null })
        } finally { vm.viewModelScope.cancel() }
    }

    @Test fun officialStationAppPrecedesExternalWebAndNeverOffersCustomUrisToOtherApps() {
        for (page in StationPage.entries) {
            val expected = page.appLinks().map { it to page.appPackage } +
                listOf(page.webpage to page.appPackage, "launcher" to page.appPackage, page.webpage to null)
            for (successAt in 0..expected.size) {
                val actual = mutableListOf<Pair<String, String?>>()
                val result = page.openWith(
                    openLink = { link, target ->
                        actual.add(link to target)
                        actual.lastIndex == successAt
                    },
                    openApp = { name ->
                        actual.add("launcher" to name)
                        actual.lastIndex == successAt
                    },
                )
                assertEquals(successAt < expected.size, result)
                assertEquals(expected.take(successAt + 1), actual)
                assertTrue(actual.all { (uri, target) -> target == page.appPackage || uri == page.webpage })
            }
        }
    }

    @Test fun stationDestinationsAreFixedAndDoNotContainUserParameters() {
        val tbPage = StationPage.TAOBAO
        assertEquals("com.taobao.taobao", tbPage.appPackage)
        for (link in tbPage.appLinks()) {
            val uri = java.net.URI(link)
            assertTrue(uri.scheme in setOf("taobao", "tbopen"))
            assertEquals("m.taobao.com", uri.host)
            assertEquals("h5Url=${tbPage.webpage}", uri.query)
        }
        assertEquals("com.cainiao.wireless", StationPage.CAINIAO.appPackage)
        assertTrue(StationPage.CAINIAO.appLinks().all { java.net.URI(it).query == null })
        for (page in StationPage.entries) {
            val uri = java.net.URI(page.webpage)
            assertEquals("https", uri.scheme)
            assertTrue(uri.host in setOf("pages-fast.m.taobao.com", "page.cainiao.com"))
            assertNull(uri.userInfo)
            assertNull(uri.query)
        }
    }

    @Test fun rejectsAlreadyExpiredCodesAndRequiresLoginAfterInvalidation() = runTest {
        val session = SessionRepository(MemoryStore(), backgroundScope)
        session.upsert(first)
        val via = Adapter(sf)
        via.identity = { IdentityCode(sf, CodeType.BARCODE, "expired", currentTime) }
        val vm = IdCodeViewModel(registry(via), session) { currentTime }
        backgroundScope.launch { vm.showWhileVisible() }
        advanceTimeBy(5000)
        assertNull(vm.state.value.code)
        assertEquals(1, via.identityRequests)
        via.identity = { throw PlatformError.NeedRelogin(sf) }
        vm.refresh()
        runCurrent()
        assertFalse(vm.state.value.loggedIn)
        assertTrue(session.loginStates.value.getValue(sf).needRelogin)
        assertEquals(2, via.identityRequests)
    }

    @Test fun generatedCodesRoundTripAtTheirNativeSymbology() {
        for ((type, format) in listOf(CodeType.QR to BarcodeFormat.QR_CODE, CodeType.BARCODE to BarcodeFormat.CODE_128)) {
            val payload = "DEMO-123456789"
            val matrix = identityMatrix(payload, type)
            val pixels = IntArray(matrix.width * matrix.height) {
                if (matrix[it % matrix.width, it / matrix.width]) 0xFF000000.toInt() else -1
            }
            val bitmap = BinaryBitmap(HybridBinarizer(RGBLuminanceSource(matrix.width, matrix.height, pixels)))
            val result = MultiFormatReader().decode(bitmap)
            assertEquals(format, result.barcodeFormat)
            assertEquals(payload, result.text)
        }
    }

    @Test fun localScanWorksOfflineAndNeverMatchesOnFourDigitsAlone() = withMain {
        val memory = MemoryStore()
        val vm = ExpressViewModel(registry(), SessionRepository(memory, backgroundScope), memory)
        try {
            memory.nextSms = requireNotNull(SmsCodeExtractor.extract("运单号YT123456781234 取件码 12-1234", 1))
            runCurrent()
            assertEquals(1, memory.scans)
            assertEquals(1, vm.ui.value.smsPickups.size)
            vm.lookupByTrackingNo("YT999999991234")
            runCurrent()
            assertNull(vm.ui.value.searchResult)
            vm.lookupByTrackingNo("YT123456781234")
            assertEquals("12-1234", vm.ui.value.searchResult?.code)
            vm.lookupByTrackingNo("13800138000")
            assertNull(vm.ui.value.lastSearchedNo)
            assertNull(vm.ui.value.searchResult)
        } finally {
            vm.viewModelScope.cancel()
        }
    }

    @Test fun replacingAccountCancelsOldListAndClearsSearchDetailsAndTracking() = withMain {
        val memory = MemoryStore()
        val session = SessionRepository(memory, backgroundScope)
        session.upsert(first)
        val via = Adapter(sf)
        via.list = { cred ->
            if (cred.token == first.token) withContext(NonCancellable) { delay(400) }
            listOf(parcel(cred.token))
        }
        val vm = ExpressViewModel(registry(via), session, memory)
        try {
            runCurrent()
            session.upsert(other)
            runCurrent()
            assertEquals("fake-b", vm.ui.value.stations.single().items.single().id)
            advanceTimeBy(500)
            assertEquals("fake-b", vm.ui.value.stations.single().items.single().id)
            vm.loadDetail(parcel("fake-b"))
            vm.lookupByTrackingNo("YT123456789012")
            runCurrent()
            assertNull(vm.ui.value.searchResult)
            assertEquals(0, via.queries)
            vm.lookupByTrackingNo("SF123456789012")
            runCurrent()
            assertEquals(1, via.queries)
            assertEquals("1009", vm.ui.value.searchResult?.code)
            assertTrue(memory.read("tracked_nos").isNotEmpty())
            session.clear(sf)
            runCurrent()
            assertNull(vm.ui.value.searchResult)
            assertNull(vm.ui.value.detailFor)
            assertTrue(vm.ui.value.stations.isEmpty())
            assertTrue(memory.read("tracked_nos").isEmpty())
        } finally {
            vm.viewModelScope.cancel()
        }
    }

    @Test fun detailsCannotArriveOverAnotherPackageOrAfterDismissal() = withMain {
        val memory = MemoryStore()
        val session = SessionRepository(memory, backgroundScope)
        session.upsert(first)
        val via = Adapter(sf)
        via.detail = { item ->
            if (item.id != "second") withContext(NonCancellable) { delay(200) }
            ExpressDetail(item.id)
        }
        val vm = ExpressViewModel(registry(via), session, memory)
        try {
            vm.loadDetail(parcel("first"))
            runCurrent()
            vm.loadDetail(parcel("second"))
            advanceTimeBy(300)
            assertEquals("second", vm.ui.value.detail?.trackingNo)
            vm.loadDetail(parcel("third"))
            runCurrent()
            vm.dismissDetail()
            advanceTimeBy(300)
            assertNull(vm.ui.value.detail)
            assertNull(vm.ui.value.detailFor)
        } finally {
            vm.viewModelScope.cancel()
        }
    }

    @Test fun noCrossPlatformRequestWithoutOptInAndNoLostNumberlessParcels() = withMain {
        val memory = MemoryStore()
        val session = SessionRepository(memory, backgroundScope)
        session.upsert(first)
        session.upsert(Credential(pdd, "fake-pdd", capturedAt = 104))
        val via = Adapter(sf)
        via.list = { listOf(parcel("SF123456789012"), parcel("local").copy(trackingNo = null)) }
        val extra = Adapter(pdd)
        val vm = ExpressViewModel(registry(via, extra), session, memory)
        try {
            runCurrent()
            assertEquals(2, vm.ui.value.stations.single().items.size)
            assertEquals(0, extra.queries)
            vm.setCrossLookup(true)
            runCurrent()
            assertEquals(1, extra.queries)
            assertEquals("1009", vm.ui.value.stations.single().items.first().pickupCode)
            vm.setCrossLookup(false)
            runCurrent()
            assertEquals(1, extra.queries)
        } finally {
            vm.viewModelScope.cancel()
        }
    }

    @Test fun neverAttachesAnotherWaybillAndStopsLookupOnRateLimit() = withMain {
        val memory = MemoryStore()
        val session = SessionRepository(memory, backgroundScope)
        session.upsert(first)
        session.upsert(Credential(pdd, "fake-pdd", capturedAt = 104))
        val via = Adapter(sf)
        via.list = { listOf(parcel("SF123456789012"), parcel("SF123456789013"), parcel("SF123456****")) }
        val extra = Adapter(pdd)
        extra.responseNo = "SF123456789099"
        val vm = ExpressViewModel(registry(via, extra), session, memory)
        try {
            runCurrent()
            vm.setCrossLookup(true)
            runCurrent()
            assertEquals(2, extra.queries)
            assertTrue(vm.ui.value.stations.single().items.all { it.pickupCode == null })
            extra.queryError = PlatformError.RateLimited(pdd)
            vm.refresh(force = true)
            runCurrent()
            assertEquals(3, extra.queries)
            assertTrue(vm.ui.value.stations.single().items.all { it.pickupCode == null })
        } finally { vm.viewModelScope.cancel() }
    }

    @Test fun lookupIgnoresForeignResultsAndDoesNotStartTrackingThem() = withMain {
        val memory = MemoryStore()
        val session = SessionRepository(memory, backgroundScope)
        session.upsert(Credential(tb, "fake-tb", capturedAt = 104))
        session.upsert(Credential(pdd, "fake-pdd", capturedAt = 105))
        val via = Adapter(tb).apply { responseNo = "YT123456789099" }
        val extra = Adapter(pdd).apply { responseNo = "YT123456789098" }
        val vm = ExpressViewModel(registry(via, extra), session, memory)
        try {
            runCurrent()
            vm.lookupByTrackingNo("YT123456789012")
            runCurrent()
            assertNull(vm.ui.value.searchResult)
            assertTrue(vm.ui.value.stations.isEmpty())
            assertTrue(memory.read("tracked_nos").isEmpty())
            assertEquals(1, via.queries)
            assertEquals(1, extra.queries)
        } finally { vm.viewModelScope.cancel() }
    }

    @Test fun loginRequiresTheRightPhoneAndPlatform() {
        val state = MineUiState(smsSentTo = "13800000000", sfSmsSentTo = "13900000000")
        assertTrue(state.canSubmitSms(tb, state.smsSentTo, "0123"))
        assertFalse(state.canSubmitSms(tb, state.smsSentTo, "123456"))
        assertFalse(state.canSubmitSms(tb, state.smsSentTo, "123x"))
        assertTrue(state.canSubmitSms(sf, state.sfSmsSentTo, "123456"))
        assertFalse(state.canSubmitSms(tb, state.sfSmsSentTo, "0123"))
        assertFalse(state.canSubmitSms(sf, state.smsSentTo, "123456"))
        assertFalse(state.canSubmitSms(pdd, state.smsSentTo, "123456"))
        assertFalse(state.canSubmitSms(tb, state.smsSentTo, "  "))
        assertFalse(state.copy(busy = true).canSubmitSms(tb, state.smsSentTo, "0123"))
        assertFalse(MineUiState().canSubmitSms(tb, "", "123456"))
    }

    @Test fun pastingPickupIsLocalEvenWhenLoggedInAndDeletingClearsItsResult() = withMain {
        val memory = MemoryStore()
        val session = SessionRepository(memory, backgroundScope)
        session.upsert(first)
        val via = Adapter(sf)
        val vm = ExpressViewModel(registry(via), session, memory)
        try {
            runCurrent()
            val row = requireNotNull(SmsCodeExtractor.extract("运单号SF123456789012 取件码：A-12-0345", 5))
            assertEquals("已加入本机待取件", vm.addLocalPickup(row))
            assertEquals("待取件中已存在", vm.addLocalPickup(row))
            assertEquals(1, vm.ui.value.smsPickups.size)
            vm.lookupByTrackingNo("SF123456789012")
            assertEquals(row.code, vm.ui.value.searchResult?.code)
            vm.deleteSmsPickup(row.id)
            assertNull(vm.ui.value.searchResult)
            assertTrue(vm.ui.value.smsPickups.isEmpty())
            vm.lookupByTrackingNo("运单号SF123456789012 验证码654321")
            runCurrent()
            assertEquals(0, via.queries)
            assertNull(vm.ui.value.lastSearchedNo)
        } finally { vm.viewModelScope.cancel() }
    }

    @Test fun maskedPlatformCodeCannotHideTheOnlyRealLocalCodeOrResurfaceAfterPickup() = withMain {
        val memory = MemoryStore()
        val session = SessionRepository(memory, backgroundScope)
        session.upsert(first)
        val via = Adapter(sf)
        val no = "SF123456789012"
        val row = requireNotNull(SmsCodeExtractor.extract("顺丰运单号 $no 取件码 5-23-4806", 1))
        memory.nextSms = row
        via.list = { listOf(parcel(no).copy(pickupCode = "5-**-4806")) }
        val vm = ExpressViewModel(registry(via), session, memory)
        try {
            runCurrent()
            assertNull(vm.ui.value.stations.single().items.single().pickupCode)
            assertEquals(row, vm.ui.value.smsPickups.single())
            vm.lookupByTrackingNo(no)
            assertEquals(row.code, vm.ui.value.searchResult?.code)
            vm.markSmsPicked(row.id)
            assertNull(vm.ui.value.searchResult)
            assertTrue(vm.ui.value.stations.isEmpty())
            assertTrue(vm.ui.value.smsPickups.isEmpty())
            via.list = { listOf(parcel(no).copy(pickupCode = row.code)) }
            vm.refresh(force = true)
            runCurrent()
            assertNull(vm.ui.value.picked.single().items.single().pickupCode)
            vm.lookupByTrackingNo(no)
            runCurrent()
            assertNull(vm.ui.value.searchResult)
            assertTrue(vm.ui.value.searchNotice.orEmpty().contains("已签收"))
            assertEquals(0, via.queries)
        } finally { vm.viewModelScope.cancel() }
    }

    @Test fun signedParcelDisappearsFromAllActiveRowsBeforeTheSlowPlatformFinishes() = withMain {
        val memory = MemoryStore()
        val session = SessionRepository(memory, backgroundScope)
        session.upsert(first)
        session.upsert(Credential(pdd, "fake-pdd", capturedAt = 105))
        val no = "SF123456789012"
        val slow = Adapter(pdd)
        val fast = Adapter(sf)
        fast.list = { listOf(parcel(no).copy(pickupCode = "5-23-4806")) }
        slow.list = { listOf(parcel("YT123456789012").copy(platform = pdd)) }
        val vm = ExpressViewModel(registry(fast, slow), session, memory)
        try {
            runCurrent()
            assertEquals(2, vm.ui.value.stations.single().items.size)
            memory.nextSms = SmsCodeExtractor.extract("运单号 $no 取件码 5-23-4806", 1)
            fast.list = { listOf(parcel(no).copy(status = ExpressStatus.PICKED, pickupCode = "5-23-4806")) }
            slow.list = { delay(5_000); emptyList() }
            vm.refresh(force = true)
            vm.lookupByTrackingNo(no)
            assertEquals("5-23-4806", vm.ui.value.searchResult?.code)
            runCurrent()
            assertTrue(vm.ui.value.loading)
            assertNull(vm.ui.value.searchResult)
            assertEquals("YT123456789012", vm.ui.value.stations.single().items.single().trackingNo)
            assertTrue(vm.ui.value.smsPickups.isEmpty())
            assertNull(vm.ui.value.picked.single().items.single().pickupCode)
            advanceTimeBy(5_001)
            assertTrue(vm.ui.value.stations.isEmpty())
            assertFalse(vm.ui.value.loading)
        } finally { vm.viewModelScope.cancel() }
    }

    @Test fun localPickupBeforeOnlineSyncAlsoClosesLaterCopiesOfTheWaybill() = withMain {
        val memory = MemoryStore()
        val session = SessionRepository(memory, backgroundScope)
        val via = Adapter(sf)
        val no = "SF123456789012"
        val row = requireNotNull(SmsCodeExtractor.extract("顺丰运单号 $no 取件码 5-23-4806", 1))
        memory.nextSms = row
        val vm = ExpressViewModel(registry(via), session, memory)
        try {
            runCurrent()
            vm.markSmsPicked(row.id)
            assertTrue(memory.read("picked_overrides").isEmpty())
            via.list = { listOf(parcel(no).copy(pickupCode = row.code)) }
            session.upsert(first)
            runCurrent()
            assertTrue(vm.ui.value.stations.isEmpty())
            assertNull(vm.ui.value.picked.single().items.single().pickupCode)
            assertTrue(vm.ui.value.smsPickups.isEmpty())
            vm.lookupByTrackingNo(no)
            assertNull(vm.ui.value.searchResult)
            assertEquals(0, via.queries)
        } finally { vm.viewModelScope.cancel() }
    }

    @Test fun markingATrackedParcelAsPickedStopsFurtherTracking() = withMain {
        val memory = MemoryStore()
        val session = SessionRepository(memory, backgroundScope)
        session.upsert(first)
        val via = Adapter(sf)
        val no = "SF123456789012"
        val vm = ExpressViewModel(registry(via), session, memory)
        try {
            runCurrent()
            vm.lookupByTrackingNo(no)
            runCurrent()
            assertEquals(1, via.queries)
            assertTrue(memory.read("tracked_nos").isNotEmpty())
            vm.markPicked(vm.ui.value.stations.single().items.single())
            assertTrue(memory.read("tracked_nos").isEmpty())
            vm.refresh(force = true)
            runCurrent()
            assertEquals(1, via.queries)
            assertTrue(vm.ui.value.stations.isEmpty())
            assertNull(vm.ui.value.searchResult)
        } finally { vm.viewModelScope.cancel() }
    }

    @Test fun trackingStopsForThisRefreshAfterAProviderRateLimit() = withMain {
        val memory = MemoryStore()
        val session = SessionRepository(memory, backgroundScope)
        session.upsert(first)
        val via = Adapter(sf)
        val vm = ExpressViewModel(registry(via), session, memory)
        try {
            runCurrent()
            for (no in listOf("SF123456789012", "SF123456789013")) {
                vm.lookupByTrackingNo(no)
                runCurrent()
            }
            assertEquals(2, via.queries)
            via.queryError = PlatformError.RateLimited(sf)
            vm.refresh(force = true)
            runCurrent()
            assertEquals(3, via.queries)
            assertTrue(vm.ui.value.error.orEmpty().contains("频繁"))
            assertTrue(vm.ui.value.stations.isEmpty())
            assertTrue(session.loginStates.value.getValue(sf).loggedIn)
            via.queryError = PlatformError.NeedRelogin(sf)
            vm.refresh(force = true)
            runCurrent()
            assertEquals(4, via.queries)
            assertTrue(session.loginStates.value.getValue(sf).needRelogin)
        } finally { vm.viewModelScope.cancel() }
    }

    @Test fun signedAndTimedOutPackagesNeverOfferAnActiveCode() = withMain {
        val memory = MemoryStore()
        val session = SessionRepository(memory, backgroundScope)
        session.upsert(first)
        val via = Adapter(sf)
        val no = "SF123456789012"
        via.list = { listOf(parcel(no).copy(status = ExpressStatus.PICKED, pickupCode = "1234"),
            parcel("SF123456789013").copy(status = ExpressStatus.TIMEOUT, pickupCode = "5678")) }
        val vm = ExpressViewModel(registry(via), session, memory)
        try {
            runCurrent()
            assertEquals(2, vm.ui.value.picked.single().items.size)
            assertTrue(vm.ui.value.picked.single().items.all { it.pickupCode == null })
            assertTrue(vm.ui.value.stations.isEmpty())
            vm.lookupByTrackingNo(no)
            runCurrent()
            assertNull(vm.ui.value.searchResult)
            assertEquals(0, via.queries)
        } finally { vm.viewModelScope.cancel() }
    }

    @Test fun campusSfNeverUsesLegacyLookupOrPhoneSuffix() = withMain {
        val memory = MemoryStore()
        val session = SessionRepository(memory, backgroundScope)
        session.upsert(first.copy(extra = mapOf("mimp" to "1")))
        val via = Adapter(sf)
        val vm = ExpressViewModel(registry(via), session, memory)
        try {
            runCurrent()
            vm.lookupByTrackingNo("SF123456789012")
            runCurrent()
            assertEquals(0, via.queries)
            assertNull(vm.ui.value.needSuffixFor)
            assertTrue(vm.ui.value.searchNotice.orEmpty().contains("校园账号"))
        } finally { vm.viewModelScope.cancel() }
    }

    @Test fun queryDistinguishesNetworkFailureFromExpiredLoginWithoutDiagnostics() = withMain {
        val memory = MemoryStore()
        val session = SessionRepository(memory, backgroundScope)
        session.upsert(first)
        val via = Adapter(sf)
        val vm = ExpressViewModel(registry(via), session, memory)
        try {
            runCurrent()
            via.queryError = IOException("sensitive-data")
            vm.lookupByTrackingNo("SF123456789012")
            runCurrent()
            assertNull(vm.ui.value.needSuffixFor)
            assertTrue(vm.ui.value.searchNotice.orEmpty().contains("查询失败"))
            assertFalse(vm.ui.value.searchNotice.orEmpty().contains("sensitive-data"))
            assertTrue(session.loginStates.value.getValue(sf).loggedIn)
            via.queryError = PlatformError.NeedRelogin(sf)
            vm.lookupByTrackingNo("SF123456789012")
            runCurrent()
            assertTrue(session.loginStates.value.getValue(sf).needRelogin)
            assertNull(vm.ui.value.needSuffixFor)
            assertTrue(vm.ui.value.searchNotice.orEmpty().contains("重新登录"))
        } finally { vm.viewModelScope.cancel() }
    }

    private fun withMain(block: suspend TestScope.() -> Unit) = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        try { block() } finally { Dispatchers.resetMain() }
    }

    private fun parcel(no: String) = ExpressItem(no, sf, "模拟驿站", trackingNo = no)
    private fun registry(vararg adapters: Adapter) = PlatformRegistry(adapters.associateBy { it.platform })

    private class MemoryStore : PickupCredentialStore, ExpressLocalStore {
        private val credentials = mutableMapOf<String, SavedCredential>()
        private val settings = mutableMapOf<String, Set<String>>()
        var nextSms: SmsPickup? = null
        var scans = 0
        override fun save(cred: SavedCredential) { credentials[cred.platform] = cred }
        override fun load(platform: String) = credentials[platform]
        override fun clear(platform: String) { credentials.remove(platform) }
        override fun read(key: String) = settings[key].orEmpty()
        override fun write(key: String, values: Set<String>) { settings[key] = values }
        override fun messages() = if (scans > 0) listOfNotNull(nextSms) else emptyList()
        val picked = mutableSetOf<String>()
        override fun pickedIds() = picked.toSet()
        override suspend fun scan(): Result<Int> { scans++; return Result.success(1) }
        override fun add(item: SmsPickup): Boolean {
            if (nextSms?.id == item.id) return false
            nextSms = item
            return true
        }
        override fun markPicked(id: String) { picked += id }
        override fun delete(id: String) { if (nextSms?.id == id) nextSms = null }
    }

    private class Adapter(override val platform: Platform) : PlatformAdapter, CainiaoOutboundProvider {
        var outbound: suspend (Credential) -> IdentityCode = { error("unexpected outbound request") }
        override suspend fun fetchCainiaoOutbound(cred: Credential) = outbound(cred)
        var queries = 0
        var queryError: Exception? = null
        var responseNo: String? = null
        var identityRequests = 0
        var probe: suspend () -> Boolean = { true }
        var identity: suspend () -> IdentityCode = { error("unexpected request") }
        var list: suspend (Credential) -> List<ExpressItem> = { emptyList() }
        var detail: suspend (ExpressItem) -> ExpressDetail? = { null }
        override suspend fun checkAlive(cred: Credential) = probe()
        override suspend fun fetchIdentityCode(cred: Credential): IdentityCode { identityRequests++; return identity() }
        override suspend fun fetchExpressList(cred: Credential, page: Int) = list(cred)
        override suspend fun fetchPickupCode(cred: Credential, expressId: String): PickupCode {
            queries++
            queryError?.let { throw it }
            return PickupCode(responseNo ?: expressId, platform, "1009")
        }
        override suspend fun fetchDetail(cred: Credential, item: ExpressItem) = detail(item)
        override suspend fun sendSmsCode(phone: String) = error("offline")
        override suspend fun loginWithSmsCode(phone: String, smsCode: String): Credential = error("offline")
        override fun loginUrl() = error("offline")
        override fun detectLoginSuccess(req: CapturedRequest, cookies: Map<String, String>) = null
    }

    @Test fun stationSlotSurvivesRestartAndSameOwnerButNeverAliasesANewUser() {
        val memory = MemoryStore()
        val session = SessionRepository(memory)
        val firstLogin = Credential(tb, "sample", mapOf("unb" to "112233"), 100)
        val candidate = StationLease.fresh()
        session.upsertVerified(firstLogin, candidate)
        val restored = SessionRepository(memory)
        fun slot() = StationLease.current(restored.credentials.value[tb])
        assertEquals(candidate, slot())
        val old = restored.credentials.value.getValue(tb)
        restored.upsert(firstLogin.copy(token = "replacement"))
        assertEquals(candidate, slot())
        assertFalse(restored.isCurrent(old))
        restored.upsert(firstLogin.copy(extra = mapOf("unb" to "445566")))
        assertNotEquals(candidate, slot())
        assertNotEquals(candidate.profileName, slot()?.profileName)
        val next = slot()
        restored.upsert(firstLogin.copy(extra = mapOf("mobile" to "***1234")))
        assertNotEquals(next, slot())
        val unknown = slot()
        restored.upsert(firstLogin.copy(extra = mapOf("mobile" to "***1234")))
        assertNotEquals(unknown, slot())
        val cancelled = StationLease.fresh(slot())
        assertNotEquals(cancelled, StationLease.current(SessionRepository(memory).credentials.value[tb]))
        restored.clear(tb)
        assertNull(StationLease.current(SessionRepository(memory).credentials.value[tb]))
    }

    @Test fun cainiaoContinuesOnceAfterFirstLoginAndVerifiedSameOwnerRelogin() = runTest {
        val session = SessionRepository(MemoryStore(), backgroundScope)
        val station = Adapter(tb).apply {
            outbound = { throw PlatformError.NeedActivate(tb, "synthetic", StationRequirement.VERIFICATION) }
        }
        val vm = IdCodeViewModel(registry(station), session) { currentTime }
        vm.openCainiao()
        val visible = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertFalse(vm.consumeStationWeb())
        val login = Credential(tb, "sample", mapOf("unb" to "123456"), 100)
        session.upsert(login)
        runCurrent()
        assertTrue(vm.consumeStationWeb())
        assertFalse(vm.consumeStationWeb())
        vm.returnFromStationWeb()
        runCurrent()
        assertFalse(vm.consumeStationWeb())
        session.upsert(login.copy(token = "new"))
        runCurrent()
        assertTrue(vm.consumeStationWeb())
        visible.cancelAndJoin()
        val resumed = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertFalse(vm.consumeStationWeb())
        session.upsert(login.copy(extra = mapOf("unb" to "654321")))
        runCurrent()
        assertFalse(vm.consumeStationWeb())
        resumed.cancelAndJoin()
    }

    @Test fun persistedDefaultIdentityIsRestoredAndDisabledEntriesStayHidden() = runTest {
        val session = SessionRepository(MemoryStore(), backgroundScope)
        session.upsert(first)
        session.upsert(Credential(pdd, "fake-pdd", capturedAt = 102))
        val choices = IdentityChoiceController.memory(
            IdentityChoice(enabled = setOf(IdentityEntry.PDD, IdentityEntry.CAINIAO), defaultEntry = IdentityEntry.PDD),
        )
        val via = Adapter(pdd).apply { identity = { IdentityCode(pdd, CodeType.BARCODE, "PDD-DEFAULT") } }
        val station = Adapter(tb)
        val vm = IdCodeViewModel(registry(via, station), session, identityChoices = choices) { currentTime }
        assertEquals(IdentityEntry.PDD, vm.state.value.entry)
        assertEquals(listOf(IdentityEntry.CAINIAO, IdentityEntry.PDD), vm.state.value.enabledEntries)
        val visible = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertEquals("PDD-DEFAULT", vm.state.value.code?.content)
        vm.setEntryEnabled(IdentityEntry.PDD, false)
        runCurrent()
        assertEquals(listOf(IdentityEntry.CAINIAO), vm.state.value.enabledEntries)
        assertEquals(IdentityEntry.CAINIAO, vm.state.value.entry)
        vm.setEntryEnabled(IdentityEntry.SF, true)
        vm.select(IdentityEntry.SF)
        vm.setEntryEnabled(IdentityEntry.SF, false)
        assertEquals(IdentityEntry.CAINIAO, vm.state.value.entry)
        vm.setEntryEnabled(IdentityEntry.CAINIAO, false)
        assertEquals(listOf(IdentityEntry.CAINIAO), vm.state.value.enabledEntries)
        visible.cancelAndJoin()
    }

    @Test fun hiddenPlatformsStayHiddenDuringCountdownAndFailedRefresh() = runTest {
        val session = SessionRepository(MemoryStore(), backgroundScope)
        session.upsert(Credential(pdd, "fake-pdd", capturedAt = 102))
        val via = Adapter(pdd).apply { identity = { IdentityCode(pdd, CodeType.BARCODE, "PDD-KEEP") } }
        val vm = IdCodeViewModel(registry(via), session, identityChoices = IdentityChoiceController.memory()) { currentTime }
        val visible = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertEquals("PDD-KEEP", vm.state.value.code?.content)
        vm.select(IdentityEntry.PDD)
        vm.setEntryEnabled(IdentityEntry.SF, false)
        advanceTimeBy(1_001)
        assertEquals(IdentityEntry.PDD, vm.state.value.defaultEntry)
        assertFalse(IdentityEntry.SF in vm.state.value.enabledEntries)

        via.identity = { delay(500); throw IOException() }
        vm.refresh()
        runCurrent()
        assertTrue(vm.state.value.loading)
        vm.setEntryEnabled(IdentityEntry.TAOBAO, false)
        advanceTimeBy(501)
        assertNotNull(vm.state.value.error)
        assertEquals(listOf(IdentityEntry.CAINIAO, IdentityEntry.PDD), vm.state.value.enabledEntries)
        visible.cancelAndJoin()
    }

    @Test fun firstVisitWithoutSavedChoiceStillOpensTheLoggedInPlatform() {
        val session = SessionRepository(MemoryStore())
        session.upsert(Credential(pdd, "fake-pdd", capturedAt = 100))
        val vm = IdCodeViewModel(registry(Adapter(pdd)), session)
        assertEquals(IdentityEntry.PDD, vm.state.value.entry)
        assertEquals(IdentityEntry.entries.toList(), vm.state.value.enabledEntries)
        assertNull(vm.state.value.defaultEntry)
    }

    @Test fun choosingIdentityPersistsDefaultAndSurvivesANewViewModel() = runTest {
        val session = SessionRepository(MemoryStore(), backgroundScope)
        session.upsert(first)
        session.upsert(Credential(pdd, "fake-pdd", capturedAt = 102))
        val store = IdentityPreferenceStore.Memory()
        val choices = IdentityChoiceController(store)
        val viaSf = Adapter(sf)
        val viaPdd = Adapter(pdd).apply { identity = { IdentityCode(pdd, CodeType.BARCODE, "PDD-KEEP") } }
        val firstVm = IdCodeViewModel(registry(viaSf, viaPdd), session, identityChoices = choices) { currentTime }
        firstVm.select(IdentityEntry.PDD)
        assertEquals(IdentityEntry.PDD, store.load().defaultEntry)
        val restored = IdCodeViewModel(registry(viaSf, viaPdd), session, identityChoices = IdentityChoiceController(store)) { currentTime }
        assertEquals(IdentityEntry.PDD, restored.state.value.entry)
        val visible = backgroundScope.launch { restored.showWhileVisible() }
        runCurrent()
        assertEquals("PDD-KEEP", restored.state.value.code?.content)
        visible.cancelAndJoin()
    }

    @Test fun unloggedDefaultIdentityStaysSelectedAndAsksForLogin() = runTest {
        val session = SessionRepository(MemoryStore(), backgroundScope)
        session.upsert(first)
        val choices = IdentityChoiceController.memory(
            IdentityChoice(defaultEntry = IdentityEntry.PDD),
        )
        val vm = IdCodeViewModel(registry(Adapter(sf), Adapter(pdd)), session, identityChoices = choices) { currentTime }
        val visible = backgroundScope.launch { vm.showWhileVisible() }
        runCurrent()
        assertEquals(IdentityEntry.PDD, vm.state.value.entry)
        assertFalse(vm.state.value.loggedIn)
        assertNull(vm.state.value.code)
        visible.cancelAndJoin()
    }

    @Test fun switchingDefaultDoesNotDropTheLastEnabledIdentity() {
        val choices = IdentityChoiceController.memory()
        val session = SessionRepository(MemoryStore())
        val vm = IdCodeViewModel(registry(Adapter(sf)), session, identityChoices = choices)
        vm.select(IdentityEntry.TAOBAO)
        assertEquals(IdentityEntry.TAOBAO, vm.state.value.entry)
        assertEquals(IdentityEntry.TAOBAO, choices.current().defaultEntry)
        vm.setEntryEnabled(IdentityEntry.SF, false)
        vm.setEntryEnabled(IdentityEntry.TAOBAO, false)
        vm.setEntryEnabled(IdentityEntry.CAINIAO, false)
        vm.setEntryEnabled(IdentityEntry.PDD, false)
        assertEquals(setOf(IdentityEntry.PDD), choices.current().enabled)
        assertEquals(IdentityEntry.PDD, vm.state.value.entry)
    }
}
