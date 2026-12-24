package com.fengkao.timetable.data.wash

import com.fengkao.timetable.ui.wash.WashUiState
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

class WashPendingReconcileTest {
    private val pending = PendingWashTrade(
        id = "req",
        device = 42,
        references = listOf("O1", "T1"),
    )

    @Test fun matchingTerminalHistoryReleasesWithoutGuessingFromOtherPaidRows() = runBlocking {
        val paid = WashOrderItem(id = "O1", orderStatus = 2)
        assertTrue(reconcilePendingWashTrade(pending, listOf(paid)) { error("detail unused") })
        assertFalse(
            reconcilePendingWashTrade(
                pending,
                listOf(WashOrderItem(id = "OTHER", orderStatus = 2, payPrice = "3.00")),
            ) { throw IOException("missing") },
        )
    }

    @Test fun unpaidMatchStaysLockedEvenIfDetailWouldLookPaid() = runBlocking {
        var lookups = 0
        val unpaid = WashOrderItem(orderNo = "T1", orderStatus = 0)
        assertFalse(
            reconcilePendingWashTrade(pending, listOf(unpaid)) {
                lookups++
                WashOrderDetail(id = "O1", orderStatus = 2)
            },
        )
        assertEquals(0, lookups)
        assertFalse(pending.canConfirmMissing(listOf(unpaid)))
    }

    @Test fun unmatchedPaidHistoryDoesNotReleaseUntilAStoredReferenceMatches() = runBlocking {
        val history = listOf(
            WashOrderItem(id = "OLD-1", orderStatus = 2, machineName = "2-1-东南", payPrice = "3.00"),
            WashOrderItem(id = "OLD-2", orderStatus = 2, shopName = "自助洗衣", payPrice = "0.99"),
        )
        val lookedUp = mutableListOf<String>()
        assertFalse(
            reconcilePendingWashTrade(pending, history) { reference ->
                lookedUp += reference
                WashOrderDetail(id = "OLD-1", orderNo = "OLD-2", orderStatus = 2)
            },
        )
        assertEquals(listOf("O1", "T1"), lookedUp)
        assertTrue(pending.canConfirmMissing(history))
    }

    @Test fun laterStoredReferenceCanResolveWhenTheFirstLookupMisses() = runBlocking {
        val lookedUp = mutableListOf<String>()
        assertTrue(
            reconcilePendingWashTrade(pending, emptyList()) { reference ->
                lookedUp += reference
                if (reference == "O1") throw IOException("first reference unavailable")
                WashOrderDetail(
                    id = "T1",
                    orderStatus = 3,
                    lineItems = listOf(WashOrderLineItem(goodsId = 42)),
                )
            },
        )
        assertEquals(listOf("O1", "T1"), lookedUp)
    }

    @Test fun matchingUnpaidDetailKeepsTheLock() = runBlocking {
        assertFalse(
            reconcilePendingWashTrade(pending, emptyList()) {
                WashOrderDetail(id = "O1", orderStatus = 0, lineItems = listOf(WashOrderLineItem(goodsId = 42)))
            },
        )
        assertFalse(pending.canConfirmMissing(listOf(WashOrderItem(id = "O1", orderStatus = 0))))
    }

    @Test fun nearbyBrowsingStaysOpenWhileOrderingRemainsBlocked() {
        val blocked = WashUiState(loggedIn = true, pendingOrder = "待核对订单 · O1 · 设备 42")
        assertTrue(blocked.paymentBlocked)
        assertTrue(washNearbyTabEnabled())
        assertFalse(washOrderingEnabled(blocked.paymentBlocked))
        assertTrue(washOrderingEnabled(WashUiState(loggedIn = true).paymentBlocked))
    }

    @Test fun referencedManualConfirmRequiresAVerifiedUnmatchedListWithoutUnpaidRows() {
        assertFalse(pending.canConfirmMissing(listOf(WashOrderItem(id = "O1", orderStatus = 2))))
        assertFalse(pending.canConfirmMissing(listOf(WashOrderItem(id = "OTHER", orderStatus = 0))))
        assertTrue(pending.canConfirmMissing(listOf(WashOrderItem(id = "OTHER", orderStatus = 2))))
        val missingNumber = pending.copy(references = emptyList())
        assertTrue(missingNumber.canConfirmMissing(emptyList()))
        assertFalse(missingNumber.canConfirmMissing(listOf(WashOrderItem(orderStatus = 0))))
        assertFalse(missingNumber.canConfirmMissing(listOf(WashOrderItem(orderStatus = 10))))
    }
}
