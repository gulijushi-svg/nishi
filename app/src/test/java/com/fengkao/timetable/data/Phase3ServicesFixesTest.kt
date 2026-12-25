package com.fengkao.timetable.data

import com.fengkao.timetable.data.pocket.PocketLinks
import com.fengkao.timetable.data.wash.PendingWashTrade
import com.fengkao.timetable.data.wash.WashOrderDetail
import com.fengkao.timetable.data.wash.WashOrderItem
import com.fengkao.timetable.data.wash.WashReconcileOutcome
import com.fengkao.timetable.data.wash.WashSessionExpired
import com.fengkao.timetable.data.wash.reconcilePendingWashTrade
import com.fengkao.timetable.data.water.DeviceIdParser
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

class Phase3ServicesFixesTest {

    @Test fun washReconcileKeepsUnpaidOrderDetailLockedAndProbesAllReferences() = runBlocking {
        val pending = PendingWashTrade(id = "r1", device = 42, references = listOf("O1", "T1"))
        val unpaid = reconcilePendingWashTrade(pending, emptyList()) { ref ->
            if (ref == "O1") WashOrderDetail(id = "O1", orderStatus = 0)
            else throw IOException("not found")
        }
        assertEquals(WashReconcileOutcome.MATCHED_PENDING, unpaid)
        assertFalse(pending.canConfirmMissing(emptyList(), unpaid))

        val probed = mutableListOf<String>()
        val resolvedSecond = reconcilePendingWashTrade(pending, emptyList()) { ref ->
            probed += ref
            if (ref == "O1") throw IOException("miss")
            WashOrderDetail(orderNo = "T1", orderStatus = 4)
        }
        assertEquals(listOf("O1", "T1"), probed)
        assertEquals(WashReconcileOutcome.RESOLVED, resolvedSecond)
    }

    @Test fun washReconcilePropagatesSessionExpired() = runBlocking {
        val pending = PendingWashTrade(id = "r2", device = 42, references = listOf("O1"))
        val thrown = runCatching {
            reconcilePendingWashTrade(pending, emptyList()) { throw WashSessionExpired() }
        }.exceptionOrNull()
        assertTrue(thrown is WashSessionExpired)
    }

    @Test fun washCancelledStatus4IsTerminal() {
        val pending = PendingWashTrade(id = "r3", device = 42, references = listOf("O9"))
        assertTrue(pending.resolvedBy(listOf(WashOrderItem(id = "O9", orderStatus = 4))))
        val noRef = PendingWashTrade(id = "r4", device = 42)
        assertTrue(noRef.canConfirmMissing(listOf(WashOrderItem(id = "O9", orderStatus = 4))))
        assertFalse(noRef.canConfirmMissing(listOf(WashOrderItem(id = "O9", orderStatus = 0))))
    }

    @Test fun deviceIdParserPreservesUrlPathWithEncodedSegments() {
        val raw = "https://example.com/device/12345678?foo=a%2Fb"
        assertEquals("12345678", DeviceIdParser.normalize(raw))
        val encodedPath = "https://hnkzy.com/q/87654321%2Fextra"
        assertEquals("87654321", DeviceIdParser.normalize(encodedPath))
    }

    @Test fun pocketLinksRejectsUserinfoNon443AndTrailingDot() {
        assertTrue(PocketLinks.isTrustedWebUrl("https://h5.pocketuni.net/share/activityDetail?activityId=12"))
        assertTrue(PocketLinks.isTrustedWebUrl("https://class.pocketuni.net:443/app"))
        assertFalse(PocketLinks.isTrustedWebUrl("https://user:pass@h5.pocketuni.net/"))
        assertFalse(PocketLinks.isTrustedWebUrl("https://h5.pocketuni.net:8443/"))
        assertFalse(PocketLinks.isTrustedWebUrl("https://h5.pocketuni.net./"))
        assertFalse(PocketLinks.isTrustedWebUrl("http://h5.pocketuni.net/"))
        assertFalse(PocketLinks.isTrustedWebUrl("https://h5.pocketuni.net.evil.com/"))
        assertFalse(PocketLinks.isTrustedWebUrl("https://evil.com\\@h5.pocketuni.net/"))
    }
}
