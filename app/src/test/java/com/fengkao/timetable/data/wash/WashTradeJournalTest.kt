package com.fengkao.timetable.data.wash

import java.io.IOException
import org.junit.Assert.*
import org.junit.Test

class WashTradeJournalTest {
    private val disk = mutableMapOf<String, String>()
    private fun open(account: String) = WashTradeJournal(
        read = { disk[account] },
        write = { if (it == null) disk.remove(account) else disk[account] = it },
    )

    @Test fun prepayFailureAndRestartRequireTheExactTerminalOrder() {
        val app = open("A")
        val reservation = app.reserve(42)
        val trade = app.attach(reservation, WashCreateTrade(orderId = "O1", tradeNo = "T1"))
        assertThrows(IOException::class.java) { throw IOException("synthetic prepay timeout") }
        val restarted = open("A")
        assertEquals(trade, restarted.load())
        assertNull(open("B").load())
        assertThrows(IllegalStateException::class.java) { restarted.reserve(42) }
        assertFalse(trade.resolvedBy(emptyList()))
        assertFalse(trade.resolvedBy(listOf(WashOrderItem(id = "O2", orderStatus = 2))))
        assertTrue(trade.canConfirmMissing(emptyList()))
        assertTrue(trade.canConfirmMissing(listOf(WashOrderItem(id = "O2", orderStatus = 2))))
        assertFalse(trade.canConfirmMissing(listOf(WashOrderItem(id = "O1", orderStatus = 2))))
        assertFalse(trade.canConfirmMissing(listOf(WashOrderItem(id = "O2", orderStatus = 0))))
        assertFalse(trade.canConfirmMissing(emptyList(), WashReconcileOutcome.MATCHED_PENDING))
        for (s in listOf(0, -82, 1, 2, 3, 10)) {
            assertEquals(s in 1..3, trade.resolvedBy(listOf(WashOrderItem(orderNo = "T1", orderStatus = s))))
        }
        assertFalse(trade.resolvedBy(listOf(WashOrderItem(id = "O1", orderStatus = 2),
            WashOrderItem(id = "O1", orderStatus = 0))))
        restarted.release(trade)
        restarted.reserve(43)
        assertThrows(IllegalStateException::class.java) { app.release(trade) }
    }

    @Test fun interruptionBeforeTheOrderNumberCannotBeMistakenForNoOrder() {
        val start = open("A").reserve(12)
        assertTrue(start.canConfirmMissing(emptyList()))
        assertFalse(start.canConfirmMissing(listOf(WashOrderItem(orderStatus = 0))))
        assertThrows(IllegalStateException::class.java) { open("A").reserve(12) }
        assertThrows(IllegalStateException::class.java) { open("A").attach(start, WashCreateTrade()) }
        assertEquals(start, open("A").load())
    }

    @Test fun writeFailurePreventsTradeCreation() {
        val app = WashTradeJournal({ null }, { throw IOException("full") })
        var creates = 0
        assertThrows(IOException::class.java) {
            app.reserve(1)
            creates++
        }
        assertEquals(0, creates)
    }

    @Test fun releaseIsIdempotentOnClearedDiskButNeverDeletesNewerReservation() {
        val app = open("A")
        val trade = app.attach(app.reserve(42), WashCreateTrade(orderId = "O1", tradeNo = "T1"))
        app.release(trade)
        assertNull(app.load())

        // 磁盘已清空时重复释放（例如上次释放落盘后内存回调被取消）必须幂等成功
        open("A").release(trade)
        assertNull(open("A").load())

        // 槽位里已有另一笔新订单时，旧订单的迟到释放绝不能删新订单
        val newer = open("A").reserve(43)
        assertThrows(IllegalStateException::class.java) { open("A").release(trade) }
        assertEquals(newer, open("A").load())
    }
}
