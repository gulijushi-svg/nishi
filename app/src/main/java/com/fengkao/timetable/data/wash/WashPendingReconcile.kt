package com.fengkao.timetable.data.wash

import kotlinx.coroutines.CancellationException

internal enum class WashReconcileOutcome {
    RESOLVED,
    MATCHED_PENDING,
    UNMATCHED,
}

/**
 * Reconciles a durable pending wash trade against the verified order list page and, when absent,
 * every recorded reference via orderDetail. A matched non-terminal detail (such as status 0)
 * returns MATCHED_PENDING so callers keep manual dismissal locked.
 */
internal suspend fun reconcilePendingWashTrade(
    order: PendingWashTrade,
    rows: List<WashOrderItem>,
    fetchDetail: suspend (String) -> WashOrderDetail,
): WashReconcileOutcome {
    if (rows.any(order::matches)) {
        return if (order.resolvedBy(rows)) WashReconcileOutcome.RESOLVED
        else WashReconcileOutcome.MATCHED_PENDING
    }
    var sawMatchedPending = false
    for (reference in order.references) {
        val detail = try {
            fetchDetail(reference)
        } catch (e: CancellationException) {
            throw e
        } catch (e: WashSessionExpired) {
            throw e
        } catch (_: Exception) {
            null
        } ?: continue
        if (order.matches(WashOrderItem(id = detail.id, orderNo = detail.orderNo))) {
            if (order.resolvedBy(detail)) return WashReconcileOutcome.RESOLVED
            sawMatchedPending = true
        }
    }
    return if (sawMatchedPending) WashReconcileOutcome.MATCHED_PENDING else WashReconcileOutcome.UNMATCHED
}
