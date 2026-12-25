package com.fengkao.timetable.ui.wash

import com.fengkao.timetable.data.wash.WashOrderItem
import com.fengkao.timetable.data.wash.WashOrderPage
import com.fengkao.timetable.data.wash.WashSessionExpired
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withContext
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

class WashOrderHistoryTest {
    private val initial = WashUiState(
        loggedIn = true,
        orderPage = 3,
        orders = listOf(WashOrderItem(id = "cached")),
    )
    private val latest = listOf(WashOrderItem(id = "new"))

    @Test fun allOutcomesRefreshPageOneAndPreserveTheReceipt() = runBlocking {
        for (status in listOf("9000", "6001", "8000", "4000", "", null)) {
            val state = MutableStateFlow(initial)
            val pages = mutableListOf<Int>()
            val history = WashOrderHistory(this, state, { "current" }, { page ->
                pages += page
                WashOrderPage(items = latest)
            }, { throw it })

            history.afterPayment(status, "到账回执")
            assertTrue(state.value.ordersOutdated && state.value.ordersLoading)
            history.refresh(reset = true) // An immediate tab entry must not start a second read.
            yield()

            assertEquals(listOf(1), pages)
            assertEquals(latest, state.value.orders)
            assertEquals(1, state.value.orderPage)
            assertFalse(state.value.orderHasMore || state.value.ordersLoading || state.value.ordersOutdated)
            assertEquals(status != "9000", state.value.showOrders)
            assertEquals(status != "9000", state.value.error)
            val notice = when (status) {
                "9000" -> "到账回执"
                "6001" -> "已取消支付"
                else -> "未确认"
            }
            assertTrue(state.value.message.orEmpty().contains(notice))
        }
    }

    @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
    @Test fun paidTradeWithPendingJournalStaysOnHistoryUntilOrderReconciliation() = runTest {
        val pending = initial.copy(
            pendingOrder = "待核对订单 · O1",
            pendingHasReference = true,
        )
        val state = MutableStateFlow(pending)
        val deferred = CompletableDeferred<WashOrderPage>()
        val pages = mutableListOf<Int>()
        val errors = mutableListOf<Exception>()
        val history = WashOrderHistory(
            this, state, { "current" },
            { page ->
                pages += page
                deferred.await()
            },
            { errors += it },
        )

        history.afterPayment("9000", "支付已受理，订单核对中")
        advanceUntilIdle()

        assertEquals(listOf(1), pages)
        assertTrue(state.value.showOrders)
        assertTrue(state.value.paymentBlocked)
        assertEquals("支付已受理，订单核对中", state.value.message)
        assertFalse(state.value.error)
        assertEquals(initial.orders, state.value.orders)

        val reconciled = listOf(WashOrderItem(id = "unrelated", orderStatus = 2))
        deferred.complete(WashOrderPage(items = reconciled))
        advanceUntilIdle()

        assertEquals(reconciled, state.value.orders)
        assertFalse(state.value.ordersOutdated)
        assertFalse(state.value.ordersLoading)
        assertEquals(pending.pendingOrder, state.value.pendingOrder)
        assertTrue(state.value.paymentBlocked)

        history.cancel()
        assertTrue(errors.isEmpty())
    }

    @Test fun stalePaginationCannotAppendToTheNewFirstPageOrExpireTheSession() = runBlocking {
        for (fail in listOf(false, true)) {
            val state = MutableStateFlow(initial)
            val release = CompletableDeferred<Unit>()
            val pages = mutableListOf<Int>()
            val history = WashOrderHistory(this, state, { "current" }, { page ->
                pages += page
                if (page == 1) WashOrderPage(items = latest)
                else withContext(NonCancellable) {
                    release.await()
                    if (fail) throw WashSessionExpired()
                    WashOrderPage(items = initial.orders)
                }
            }, { throw it })

            history.refresh(reset = false)
            yield()
            history.afterPayment("6001", null)
            yield()
            release.complete(Unit)
            yield()
            assertEquals(listOf(4, 1), pages)
            assertEquals(latest, state.value.orders)
            assertEquals(1, state.value.orderPage)
            assertFalse(state.value.ordersLoading)
        }
    }

    @Test fun failureKeepsTheWarningAndRetryReconcilesInsteadOfPaginating() = runBlocking {
        val state = MutableStateFlow(initial)
        val pages = mutableListOf<Int>()
        val history = WashOrderHistory(this, state, { "current" }, { page ->
            pages += page
            when (pages.size) {
                1 -> throw IOException("offline")
                2 -> WashOrderPage(items = null)
                else -> WashOrderPage(items = latest)
            }
        }, { throw it })

        history.afterPayment(null, null)
        repeat(2) {
            yield()
            assertTrue(state.value.ordersOutdated)
            assertFalse(state.value.ordersLoading)
            assertTrue(state.value.message.orEmpty().contains("勿重复下单"))
            history.refresh(reset = false)
        }
        yield()
        assertEquals(listOf(1, 1, 1), pages)
        assertFalse(state.value.ordersOutdated)
        assertEquals(latest, state.value.orders)
    }

    @Test fun lateResultOrExpiryCannotTouchAnotherAccount() = runBlocking {
        for (fail in listOf(false, true)) {
            var account = "old"
            val state = MutableStateFlow(initial)
            val release = CompletableDeferred<Unit>()
            val history = WashOrderHistory(this, state, { account }, {
                release.await()
                if (fail) throw WashSessionExpired()
                WashOrderPage(items = latest)
            }, { throw it })
            history.afterPayment("6001", null)
            yield()
            account = "new"
            val newState = WashUiState(loggedIn = true, message = "登录成功")
            state.value = newState
            release.complete(Unit)
            yield()
            assertEquals(newState, state.value)
        }
    }

    @Test fun currentAccountExpiryStillRequiresLogin() = runBlocking {
        val state = MutableStateFlow(initial)
        val errors = mutableListOf<Exception>()
        val history = WashOrderHistory(this, state, { "current" }, { throw WashSessionExpired() }, { errors += it })
        history.afterPayment("6001", null)
        yield()
        assertTrue(errors.single() is WashSessionExpired)
        assertFalse(state.value.ordersLoading)
    }
}
