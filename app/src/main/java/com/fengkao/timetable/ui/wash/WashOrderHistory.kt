package com.fengkao.timetable.ui.wash

import com.fengkao.timetable.data.wash.WashOrderItem

import com.fengkao.timetable.data.wash.WashOrderPage
import com.fengkao.timetable.data.wash.WashSessionExpired
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.io.IOException

/** A payment callback invalidates every older page, even if the SDK reported cancellation. */
internal class WashOrderHistory(
    private val scope: CoroutineScope,
    private val state: MutableStateFlow<WashUiState>,
    private val token: () -> String,
    private val fetch: suspend (Int) -> WashOrderPage,
    private val onError: (Exception) -> Unit,
    private val onVerifiedPage: suspend (List<WashOrderItem>) -> Unit = {},
) {
    private var job: Job? = null

    fun cancel() {
        job?.cancel()
        job = null
    }

    fun afterPayment(status: String?, receipt: String?) {
        cancel()
        val paid = status == "9000"
        val notice = when (status) {
            "9000" -> receipt ?: "支付成功"
            "6001" -> "已取消支付，请核对历史订单，勿重复下单"
            else -> "下单或支付结果未确认，请先核对历史订单，勿重复下单"
        }
        state.update {
            it.copy(
                showOrders = !paid || it.paymentBlocked,
                ordersOutdated = true,
                ordersLoading = false,
                message = notice,
                error = !paid,
            )
        }
        refresh(reset = true)
    }

    fun refresh(reset: Boolean) {
        val account = token()
        if (account.isBlank() || state.value.ordersLoading) return
        val first = reset || state.value.ordersOutdated
        val page = if (first) 1 else state.value.orderPage + 1
        state.update {
            if (it.ordersOutdated) it.copy(ordersLoading = true)
            else it.copy(ordersLoading = true, message = null, error = false)
        }
        job = scope.launch {
            try {
                val data = fetch(page)
                if (!isActive || account != token()) return@launch
                val items = data.items ?: throw IOException("订单列表数据不完整")
                onVerifiedPage(if (first) items else state.value.orders + items)
                if (!isActive || account != token()) return@launch
                state.update {
                    it.copy(
                        ordersLoading = false,
                        ordersOutdated = false,
                        orders = if (first) items else it.orders + items,
                        orderPage = page,
                        orderHasMore = items.size >= 20,
                    )
                }
            } catch (e: CancellationException) {
                if (isActive && account == token()) state.update { it.copy(ordersLoading = false) }
                throw e
            } catch (e: Exception) {
                if (!isActive || account != token()) return@launch
                state.update { it.copy(ordersLoading = false) }
                // Keep the original payment warning while the list is unverified.
                if (!state.value.ordersOutdated || e is WashSessionExpired) onError(e)
            }
        }
    }
}
