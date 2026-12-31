package com.fengkao.timetable.data.wash

import java.util.UUID
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** Stored in the user's encrypted slot. No payment payload, token, SMS code or phone number. */
@Serializable
internal data class PendingWashTrade(
    val id: String,
    val device: Int,
    val references: List<String> = emptyList(),
) {
    fun matches(order: WashOrderItem): Boolean =
        listOfNotNull(order.id, order.orderNo).any { it.trim() in references }

    fun resolvedBy(rows: List<WashOrderItem>): Boolean {
        val found = rows.filter(::matches)
        return found.isNotEmpty() && found.all { it.orderStatus in TERMINAL_STATUSES }
    }

    fun resolvedBy(detail: WashOrderDetail): Boolean =
        matches(WashOrderItem(id = detail.id, orderNo = detail.orderNo)) &&
            detail.orderStatus in TERMINAL_STATUSES &&
            (detail.lineItems.isNullOrEmpty() || detail.lineItems.any { it.goodsId == device })

    /**
     * Manual release is allowed only after a verified list still cannot identify this trade.
     * A stored reference that never matches may be confirmed when no unpaid order is visible.
     * A matched unpaid order, or any 待支付 row, keeps the lock.
     */
    fun canConfirmMissing(
        rows: List<WashOrderItem>,
        outcome: WashReconcileOutcome = WashReconcileOutcome.UNMATCHED,
    ): Boolean {
        if (outcome == WashReconcileOutcome.MATCHED_PENDING) return false
        if (rows.any { it.orderStatus == 0 }) return false
        if (references.isEmpty()) return rows.all { it.orderStatus in TERMINAL_STATUSES }
        return rows.none(::matches)
    }

    companion object {
        private val TERMINAL_STATUSES = 1..4
    }
}

/** Synchronous durable writes form a boundary around the first chargeable operation.
 * Multiple activities may be alive, so reservation and comparison share one process-wide lock.
 */
internal class WashTradeJournal(
    private val read: () -> String?,
    private val write: (String?) -> Unit,
) {
    fun load(): PendingWashTrade? = synchronized(lock) {
        read()?.let { Json.decodeFromString(PendingWashTrade.serializer(), it) }
    }

    fun reserve(device: Int): PendingWashTrade = synchronized(lock) {
        require(device > 0)
        check(load() == null) { "请先核对上一笔订单" }
        PendingWashTrade(UUID.randomUUID().toString(), device).also(::persist)
    }

    fun attach(reservation: PendingWashTrade, trade: WashCreateTrade): PendingWashTrade = synchronized(lock) {
        check(load() == reservation)
        val references = listOfNotNull(trade.orderId, trade.tradeNo)
            .map { it.trim() }.filter { it.isNotEmpty() }.distinct()
        check(references.isNotEmpty()) { "订单编号未确认" }
        reservation.copy(references = references).also(::persist)
    }

    fun release(pending: PendingWashTrade) {
        synchronized(lock) {
            // 幂等：磁盘上的待核对记录已不存在（例如上次释放已落盘但内存未同步）时视为成功，允许后续重试自愈；
            // 但若槽位被另一笔不同的待核对单占用，仍严格拒绝误删。
            val current = load() ?: return
            check(current == pending)
            write(null)
        }
    }

    private fun persist(record: PendingWashTrade) {
        write(Json.encodeToString(PendingWashTrade.serializer(), record))
    }

    private companion object {
        val lock = Any()
    }
}
