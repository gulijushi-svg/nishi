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

    /** 单调递增的刷新代次（在主线程读写），防止旧 job 的收尾逻辑覆盖新 job 的 loading 状态。 */
    private var generation = 0L

    fun cancel() {
        generation++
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
        val myGeneration = ++generation
        state.update {
            if (it.ordersOutdated) it.copy(ordersLoading = true)
            else it.copy(ordersLoading = true, message = null, error = false)
        }
        job = scope.launch {
            try {
                val data = fetch(page)
                if (!isActive || account != token()) return@launch
                val items = data.items ?: throw IOException("订单列表数据不完整")
                try {
                    onVerifiedPage(if (first) items else state.value.orders + items)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    // 列表拉取成功但对账/落盘回调失败：必须告知调用方，不能继续展示无错误的支付回执。
                    if (isActive && account == token()) onError(e)
                    return@launch
                }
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
                throw e
            } catch (e: Exception) {
                if (!isActive || account != token()) return@launch
                // Keep the original payment warning while the list is unverified.
                if (!state.value.ordersOutdated || e is WashSessionExpired) onError(e)
            } finally {
                // 若 token 在请求中途变化导致提前返回、或发生异常，只要没有更新的刷新接管，就解除 loading 防卡死。
                if (generation == myGeneration) {
                    state.update { if (it.ordersLoading) it.copy(ordersLoading = false) else it }
                }
            }
        }
    }
}
