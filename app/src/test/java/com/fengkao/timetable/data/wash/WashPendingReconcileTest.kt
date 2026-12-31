package com.fengkao.timetable.data.wash

import java.io.IOException
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WashPendingReconcileTest {
    private val disk = mutableMapOf<String, String>()
    private val journal = WashTradeJournal(
        read = { disk["j"] },
        write = { if (it == null) disk.remove("j") else disk["j"] = it },
    )

    private fun attachOrder(): PendingWashTrade {
        val reserved = journal.reserve(42)
        return journal.attach(reserved, WashCreateTrade(orderId = "O1", tradeNo = "T1"))
    }

    @Test fun terminalOrderOnFirstPageResolvesAndReleasesJournalIdempotently() = runTest {
        val order = attachOrder()
        val rows = listOf(WashOrderItem(id = "O1", orderStatus = 2))
        val outcome = reconcilePendingWashTrade(order, rows) { error("should not fetch detail") }
        assertEquals(WashReconcileOutcome.RESOLVED, outcome)
        assertTrue(order.resolvedBy(rows))

        journal.release(order)
        assertNull(journal.load())
        // 模拟上一次释放落盘但内存未清：重试释放幂等成功，下一次对账看到 load()==null 可直接解除内存锁
        journal.release(order)
        assertNull(journal.load())
    }

    @Test fun unrelatedPageFallsBackToOrderDetailBeforeResolving() = runTest {
        val order = attachOrder()
        val unrelatedPage = listOf(WashOrderItem(id = "unrelated", orderStatus = 2))
        val detailCalls = mutableListOf<String>()

        val outcome = reconcilePendingWashTrade(order, unrelatedPage) { reference ->
            detailCalls += reference
            if (reference == "O1") {
                WashOrderDetail(
                    id = "O1",
                    orderStatus = 2,
                    lineItems = listOf(WashOrderLineItem(goodsId = 42)),
                )
            } else {
                WashOrderDetail(id = "T1", orderStatus = 0)
            }
        }

        assertEquals(WashReconcileOutcome.RESOLVED, outcome)
        // 首个 reference 查到终态即短路返回，不继续多打 detail 接口
        assertEquals(listOf("O1"), detailCalls)
    }

    @Test fun pendingOrMismatchedDeviceDetailKeepsPaymentLock() = runTest {
        val order = attachOrder()

        // 状态 0（待支付）：即使支付端曾返回 9000，订单尚未进入终态也不解锁，且不给手动绕过按钮
        val pendingOutcome = reconcilePendingWashTrade(
            order,
            listOf(WashOrderItem(orderNo = "T1", orderStatus = 0)),
        ) { error("detail should not be queried when list matched") }
        assertEquals(WashReconcileOutcome.MATCHED_PENDING, pendingOutcome)
        assertFalse(order.canConfirmMissing(listOf(WashOrderItem(orderNo = "T1", orderStatus = 0)), pendingOutcome))

        // detail 命中同一订单但 lineItems 属于别的设备：不能当成自己的订单解锁
        val otherDevice = reconcilePendingWashTrade(order, emptyList()) { reference ->
            WashOrderDetail(
                id = "O1",
                orderNo = "T1",
                orderStatus = 2,
                lineItems = listOf(WashOrderLineItem(goodsId = 99)),
            )
        }
        assertEquals(WashReconcileOutcome.MATCHED_PENDING, otherDevice)
        assertEquals(order, journal.load())
    }

    @Test fun sessionExpiryDuringDetailLookupPropagatesAndIOExceptionRetriesAreSkipped() = runTest {
        val order = attachOrder()

        // 普通 IO 异常视为该 reference 查询失败继续尝试下一个，最终返回 UNMATCHED 而不清锁
        val offline = reconcilePendingWashTrade(order, emptyList()) { throw IOException("offline") }
        assertEquals(WashReconcileOutcome.UNMATCHED, offline)
        assertEquals(order, journal.load())

        // 会话失效必须向上抛给外层统一登出处理，不能被当成普通网络失败吞掉
        val thrown = runCatching {
            reconcilePendingWashTrade(order, emptyList()) { throw WashSessionExpired() }
        }.exceptionOrNull()
        assertTrue(thrown is WashSessionExpired)
    }

    @Test fun unmatchedPaidHistoryDoesNotAutoReleaseAndMayBeManuallyConfirmed() = runTest {
        val order = attachOrder()
        val history = listOf(
            WashOrderItem(id = "OLD-1", orderStatus = 2, machineName = "2-1-东南", payPrice = "3.00"),
            WashOrderItem(id = "OLD-2", orderStatus = 2, shopName = "自助洗衣", payPrice = "0.99"),
        )
        val lookedUp = mutableListOf<String>()
        val outcome = reconcilePendingWashTrade(order, history) { reference ->
            lookedUp += reference
            WashOrderDetail(id = "OLD-1", orderNo = "OLD-2", orderStatus = 2)
        }
        assertEquals(WashReconcileOutcome.UNMATCHED, outcome)
        assertEquals(listOf("O1", "T1"), lookedUp)
        assertTrue(order.canConfirmMissing(history, outcome))
        assertFalse(order.canConfirmMissing(history + WashOrderItem(id = "OLD-3", orderStatus = 0), outcome))
        assertEquals(order, journal.load())
    }

    @Test fun laterStoredReferenceCanResolveWhenTheFirstLookupMisses() = runTest {
        val order = attachOrder()
        val lookedUp = mutableListOf<String>()
        val outcome = reconcilePendingWashTrade(order, emptyList()) { reference ->
            lookedUp += reference
            if (reference == "O1") throw IOException("first reference unavailable")
            WashOrderDetail(
                id = "T1",
                orderStatus = 3,
                lineItems = listOf(WashOrderLineItem(goodsId = 42)),
            )
        }
        assertEquals(WashReconcileOutcome.RESOLVED, outcome)
        assertEquals(listOf("O1", "T1"), lookedUp)
    }
}
