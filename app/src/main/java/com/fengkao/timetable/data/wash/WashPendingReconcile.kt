package com.fengkao.timetable.data.wash

import kotlinx.coroutines.CancellationException

/**
 * Release a pending laundry trade only when a stored reference actually matches
 * a terminal order. Time, amount and device name are never used as a match.
 */
internal suspend fun reconcilePendingWashTrade(
    order: PendingWashTrade,
    rows: List<WashOrderItem>,
    fetchDetail: suspend (String) -> WashOrderDetail,
): Boolean {
    if (rows.any(order::matches)) return order.resolvedBy(rows)
    if (order.references.isEmpty()) return false
    for (reference in order.references) {
        val detail = try {
            fetchDetail(reference)
        } catch (e: CancellationException) {
            throw e
        } catch (e: WashSessionExpired) {
            throw e
        } catch (_: Exception) {
            continue
        }
        if (!order.matches(WashOrderItem(id = detail.id, orderNo = detail.orderNo))) continue
        return order.resolvedBy(detail)
    }
    return false
}

/** Nearby browsing does not create a charge; ordering stays blocked separately. */
internal fun washNearbyTabEnabled(): Boolean = true

internal fun washOrderingEnabled(paymentBlocked: Boolean): Boolean = !paymentBlocked
