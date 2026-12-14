package com.fengkao.timetable.ui.wash

import android.app.Activity
import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.alipay.sdk.app.PayTask
import com.fengkao.timetable.data.wash.WashApiException
import com.fengkao.timetable.data.wash.WashDevice
import com.fengkao.timetable.data.wash.WashDeviceInput
import com.fengkao.timetable.data.wash.parseWashDeviceInput
import com.fengkao.timetable.data.wash.supportsWashAddons
import com.fengkao.timetable.data.wash.washCampusTimeMillis
import com.fengkao.timetable.data.wash.WashGoodsDetail
import com.fengkao.timetable.data.wash.WashOrderItem
import com.fengkao.timetable.data.wash.WashRepository
import com.fengkao.timetable.data.wash.WashSessionExpired
import com.fengkao.timetable.data.wash.WashSku
import com.fengkao.timetable.data.wash.WashStore
import com.fengkao.timetable.data.wash.enabledWashTier
import com.fengkao.timetable.data.wash.isTimedWashCategory
import com.fengkao.timetable.data.wash.washDeviceIsTimed
import com.fengkao.timetable.data.wash.washPaidMessage
import com.fengkao.timetable.data.wash.washPrimaryTradeItem
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException

data class WashRunningTime(
    val finishAtMillis: Long,
    val totalSeconds: Long,
)

data class WashUiState(
    val loggedIn: Boolean = false,
    val phone: String = "",
    val code: String = "",
    val smsSentTo: String = "",
    val smsSeconds: Int = 0,
    val busy: Boolean = false,
    val loadingDevices: Boolean = false,
    val devices: List<WashDevice> = emptyList(),
    val running: Map<Int, WashRunningTime> = emptyMap(),
    val showOrders: Boolean = false,
    val orders: List<WashOrderItem> = emptyList(),
    val ordersLoading: Boolean = false,
    val orderPage: Int = 1,
    val orderHasMore: Boolean = true,
    val detail: WashGoodsDetail? = null,
    val skus: List<WashSku> = emptyList(),
    val addons: List<com.fengkao.timetable.data.wash.WashAddon> = emptyList(),
    val detailLoading: Boolean = false,
    val selectedAddonIds: Set<Int> = emptySet(),
    val selectedAddonKeys: Set<String> = emptySet(),
    val addonQuantities: Map<String, Int> = emptyMap(),
    val payingSkuId: Int? = null,
    val selectedPortSkuId: Int? = null,
    val selectedMinutes: Int? = null,
    val message: String? = null,
    val error: Boolean = false,
) {
    val validPhone: Boolean get() = phone.matches(Regex("^1\\d{10}$"))
    val canSubmitCode: Boolean
        get() = validPhone && code.length >= 4 && smsSentTo == phone && !busy
}

/**
 * 洗衣服务的页面状态机：短信登录、最近设备、扫码、确认价格与支付宝支付、
 * 历史订单都在这里完成。网络调用放在 IO 线程，UI 只读 StateFlow。
 */
class WashViewModel(application: Application) : AndroidViewModel(application) {
    private val repository = WashRepository(application)
    private val store = WashStore(application)
    private val demoMode = application.packageName.endsWith(".demo")
    private val _state = MutableStateFlow(
        WashUiState(loggedIn = repository.isLoggedIn(), phone = store.phone())
    )
    val state = _state.asStateFlow()

    private var smsJob: Job? = null
    private var detailJob: Job? = null

    fun phone(value: String) {
        _state.update {
            it.copy(
                phone = value.filter(Char::isDigit).take(11),
                code = "",
                smsSentTo = "",
                message = null,
            )
        }
    }

    fun code(value: String) {
        _state.update { it.copy(code = value.filter(Char::isDigit).take(6), message = null) }
    }

    fun message(text: String) {
        _state.update { it.copy(message = text, error = true) }
    }

    fun clearMessage() {
        _state.update { it.copy(message = null, error = false) }
    }

    fun enter() {
        if (_state.value.busy || _state.value.payingSkuId != null || _state.value.detail != null) return
        // 没有本地 token 时保持当前状态：正式环境初始即为未登录；
        // Demo 构建会注入 loggedIn=true 的虚构状态，不能在这里被清掉。
        if (!repository.isLoggedIn()) return
        refreshDevices(showLoading = _state.value.devices.isEmpty())
    }

    fun sendSms() {
        if (demoMode) return message("演示模式不连接真实洗衣服务")
        val s = _state.value
        if (!s.validPhone || s.smsSeconds > 0) {
            message("请输入正确的手机号")
            return
        }
        _state.update { it.copy(busy = true, message = null, error = false) }
        viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) { repository.sendSmsCode(s.phone) }
                _state.update {
                    it.copy(
                        busy = false,
                        smsSentTo = s.phone,
                        smsSeconds = 60,
                        message = "验证码已发送，请查收短信",
                        error = false,
                    )
                }
                startSmsCountdown()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update {
                    it.copy(busy = false, message = e.friendlyMessage(), error = true)
                }
            }
        }
    }

    private fun startSmsCountdown() {
        smsJob?.cancel()
        smsJob = viewModelScope.launch {
            while (_state.value.smsSeconds > 0) {
                delay(1_000)
                _state.update { it.copy(smsSeconds = (it.smsSeconds - 1).coerceAtLeast(0)) }
            }
        }
    }

    fun login() {
        if (demoMode) return message("演示模式不连接真实洗衣服务")
        val s = _state.value
        if (!s.canSubmitCode) {
            message(if (s.smsSentTo != s.phone) "请先获取短信验证码" else "请输入验证码")
            return
        }
        _state.update { it.copy(busy = true, message = null, error = false) }
        viewModelScope.launch {
            try {
                val token = withContext(Dispatchers.IO) { repository.register(s.phone, s.code) }
                withContext(Dispatchers.IO) { repository.saveSession(token, s.phone) }
                _state.update {
                    it.copy(
                        loggedIn = true,
                        busy = false,
                        code = "",
                        smsSeconds = 0,
                        message = "登录成功",
                        error = false,
                    )
                }
                loadDevicesAndRunning()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(busy = false, message = e.friendlyMessage(), error = true) }
            }
        }
    }

    fun logout() {
        if (_state.value.payingSkuId != null) return message("请先完成当前支付")
        detailJob?.cancel()
        smsJob?.cancel()
        repository.logout()
        _state.value = WashUiState(phone = "")
    }

    fun refreshDevices(showLoading: Boolean = true) {
        if (!repository.isLoggedIn()) return
        if (_state.value.busy || _state.value.loadingDevices) return
        _state.update { it.copy(loadingDevices = showLoading, message = null, error = false) }
        viewModelScope.launch {
            try {
                loadDevicesAndRunning()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                handleSessionOrError(e)
            } finally {
                _state.update { it.copy(loadingDevices = false) }
            }
        }
    }

    private suspend fun loadDevicesAndRunning() {
        val account = repository.token()
        val devices = withContext(Dispatchers.IO) { repository.latestUsed() }
        if (account.isBlank() || account != repository.token()) return
        val running = if (devices.isEmpty()) emptyMap() else withContext(Dispatchers.IO) { loadRunningTimes() }
        if (account != repository.token()) return
        _state.update {
            it.copy(
                loggedIn = true,
                devices = devices,
                running = running,
            )
        }
    }

    private suspend fun loadRunningTimes(): Map<Int, WashRunningTime> {
        val result = mutableMapOf<Int, WashRunningTime>()
        val messages = try {
            repository.messageList()
        } catch (e: WashSessionExpired) {
            throw e
        } catch (_: IOException) {
            return result
        }
        messages.asSequence()
            .mapNotNull { it.order?.orderNo?.takeIf(String::isNotBlank) }
            .distinct()
            .take(8)
            .forEach { orderNo ->
                val detail = try {
                    repository.orderDetail(orderNo)
                } catch (e: WashSessionExpired) {
                    throw e
                } catch (_: IOException) {
                    return@forEach
                }
                val finishAt = washCampusTimeMillis(detail.completeTime)
                    ?.takeIf { it > System.currentTimeMillis() }
                    ?: return@forEach
                val goodsId = detail.lineItems?.firstOrNull()?.goodsId ?: return@forEach
                if (goodsId <= 0 || (result[goodsId]?.finishAtMillis ?: 0L) >= finishAt) return@forEach
                val createAt = washCampusTimeMillis(detail.createTime) ?: finishAt
                result[goodsId] = WashRunningTime(
                    finishAtMillis = finishAt,
                    totalSeconds = ((finishAt - createAt) / 1000L).coerceAtLeast(1L),
                )
            }
        return result
    }

    fun selectService(showOrders: Boolean) {
        _state.update { it.copy(showOrders = showOrders, message = null, error = false) }
        if (showOrders && _state.value.orders.isEmpty() && !_state.value.ordersLoading) {
            refreshOrders(reset = true)
        }
    }

    fun refreshOrders(reset: Boolean = true) {
        if (!repository.isLoggedIn()) return
        if (_state.value.ordersLoading) return
        val account = repository.token()
        val page = if (reset) 1 else _state.value.orderPage + 1
        _state.update { it.copy(ordersLoading = true, message = null, error = false) }
        viewModelScope.launch {
            try {
                val data = withContext(Dispatchers.IO) { repository.orderList(page) }
                if (account != repository.token()) return@launch
                val items = data.items.orEmpty()
                _state.update {
                    it.copy(
                        ordersLoading = false,
                        orders = if (reset) items else it.orders + items,
                        orderPage = page,
                        orderHasMore = items.size >= 20,
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(ordersLoading = false) }
                handleSessionOrError(e)
            }
        }
    }

    fun loadMoreOrders() {
        if (_state.value.orderHasMore && !_state.value.ordersLoading) refreshOrders(reset = false)
    }

    fun openDevice(goodsId: Int) {
        if (goodsId <= 0 || !repository.isLoggedIn() || _state.value.payingSkuId != null) return
        detailJob?.cancel()
        _state.update {
            it.copy(
                detailLoading = true,
                detail = null,
                skus = emptyList(),
                addons = emptyList(),
                selectedAddonIds = emptySet(),
                selectedAddonKeys = emptySet(),
                addonQuantities = emptyMap(),
                selectedPortSkuId = null,
                selectedMinutes = null,
                message = null,
                error = false,
            )
        }
        detailJob = viewModelScope.launch {
            try {
                val detail = withContext(Dispatchers.IO) { repository.goodsDetails(goodsId) }
                if (detail.goodsId != goodsId) throw IOException("设备编号不一致，请核对机身后重新选择")
                val skus = withContext(Dispatchers.IO) { repository.goodsSkus(goodsId) }
                val timed = washDeviceIsTimed(detail.categoryCode, skus)
                val addons = if (timed) {
                    emptyList()
                } else {
                    withContext(Dispatchers.IO) {
                        try {
                            repository.fetchAddons(goodsId)
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: WashSessionExpired) {
                            throw e
                        } catch (_: IOException) {
                            emptyList()
                        }
                    }
                }
                val addonGroups = addons.groupBy { it.name }
                val port = if (timed) defaultWashPort(skus) else null
                _state.update {
                    it.copy(
                        detail = detail,
                        skus = skus,
                        addons = addons,
                        // 有价加购必须由用户选择，不能沿用服务端的预勾选项。
                        selectedAddonKeys = emptySet(),
                        addonQuantities = addonGroups.keys.associateWith { 0 },
                        selectedPortSkuId = port?.skuId,
                        selectedMinutes = null,
                        detailLoading = false,
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(detailLoading = false) }
                handleSessionOrError(e)
            }
        }
    }

    fun closeDetail() {
        if (_state.value.payingSkuId != null) return
        detailJob?.cancel()
        _state.update {
            it.copy(
                detail = null,
                skus = emptyList(),
                addons = emptyList(),
                detailLoading = false,
                selectedAddonIds = emptySet(),
                selectedAddonKeys = emptySet(),
                addonQuantities = emptyMap(),
                selectedPortSkuId = null,
                selectedMinutes = null,
                payingSkuId = null,
            )
        }
    }

    fun selectPort(skuId: Int) {
        _state.update { current ->
            val sku = current.skus.firstOrNull { it.skuId == skuId && it.portAvailable && it.timeTiers.isNotEmpty() }
                ?: return@update current
            val minutes = current.selectedMinutes?.takeIf { enabledWashTier(sku, it) != null }
            current.copy(selectedPortSkuId = skuId, selectedMinutes = minutes, message = null, error = false)
        }
    }

    fun selectMinutes(minutes: Int) {
        _state.update { current ->
            val sku = current.skus.firstOrNull { it.skuId == current.selectedPortSkuId } ?: return@update current
            if (enabledWashTier(sku, minutes) == null) return@update current
            current.copy(selectedMinutes = minutes, message = null, error = false)
        }
    }

    fun toggleAddon(skuId: Int) {
        _state.update {
            val selected = it.selectedAddonIds.toMutableSet()
            if (!selected.add(skuId)) selected.remove(skuId)
            it.copy(selectedAddonIds = selected)
        }
    }

    fun toggleAddonKey(key: String) {
        _state.update {
            val selected = it.selectedAddonKeys.toMutableSet()
            if (!selected.add(key)) selected.remove(key)
            it.copy(selectedAddonKeys = selected)
        }
    }

    /** 洗护用品按商品名合并；数量索引对应 1份/2份/3份 SKU。 */
    fun setAddonQuantity(group: String, index: Int) {
        _state.update {
            val variants = it.addons.filter { addon -> addon.name == group }
            val safe = index.coerceIn(0, (variants.size - 1).coerceAtLeast(0))
            it.copy(addonQuantities = it.addonQuantities + (group to safe))
        }
    }

    fun scanResult(raw: String) = openInput(raw, manual = false)

    fun openInput(raw: String, manual: Boolean) {
        if (_state.value.busy || _state.value.payingSkuId != null) return
        val input = parseWashDeviceInput(raw, manual)
            ?: return message("未识别到设备，请检查编号或二维码中的 NQT")
        if (!repository.isLoggedIn()) {
            message("请先登录洗衣账户")
            return
        }
        val nqt = when (input) {
            is WashDeviceInput.Device -> return openDevice(input.id)
            is WashDeviceInput.Scan -> input.nqt
        }
        _state.update { it.copy(busy = true, message = null, error = false) }
        viewModelScope.launch {
            try {
                val id = withContext(Dispatchers.IO) { repository.goodsScan(nqt).id }
                    ?.toIntOrNull()?.takeIf { it > 0 }
                    ?: throw IOException("无效设备二维码")
                _state.update { it.copy(busy = false) }
                openDevice(id)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(busy = false) }
                handleSessionOrError(e)
            }
        }
    }

    fun pay(activity: Activity?, deviceId: Int, sku: WashSku, minutes: Int?) {
        if (demoMode) return message("演示模式不会创建订单或发起真实支付")
        if (!repository.isLoggedIn()) return message("请先登录洗衣账户")
        val current = _state.value
        val detail = current.detail ?: return message("设备信息尚未加载完成")
        if (detail.goodsId != deviceId || current.detailLoading || sku !in current.skus || sku.skuId <= 0 || sku.isAddon) {
            return message("设备或套餐已变化，请重新选择")
        }
        if (activity == null) return message("当前页面无法发起支付")
        if (_state.value.busy || _state.value.payingSkuId != null) return
        val timed = sku.timeTiers.isNotEmpty() || isTimedWashCategory(detail.categoryCode)
        if (timed) {
            if (!sku.portAvailable) return message("这个出风口暂不可用")
            if (minutes == null || enabledWashTier(sku, minutes) == null) return message("请选择能用的时长")
        }
        val account = repository.token()
        _state.update { it.copy(payingSkuId = sku.skuId, message = null, error = false) }
        viewModelScope.launch {
            try {
                val promotions = if (timed) {
                    emptyList()
                } else {
                    listOf(
                        mapOf(
                            "assetId" to "0",
                            "oldPromotionId" to "3482",
                            "orgId" to detail.orgId.toString(),
                            "promotionId" to "0",
                            "promotionType" to "4",
                        )
                    )
                }
                val quantity = if (timed) requireNotNull(minutes).toString() else "1"
                val items = buildList {
                    add(washPrimaryTradeItem(detail.goodsId.toString(), sku.skuId.toString(), quantity))
                    if (timed) return@buildList
                    if (!sku.supportsWashAddons()) return@buildList
                    // 仅提交确认页列出的加购项。
                    current.skus
                        .filter { it.isAddon && it.skuId in current.selectedAddonIds }
                        .forEach { addon ->
                            add(
                                mapOf(
                                    "amount" to "1",
                                    "goodsId" to detail.goodsId.toString(),
                                    "num" to "1",
                                    "skuId" to addon.skuId.toString(),
                                    "soldType" to "1",
                                )
                            )
                        }
                    current.selectedAddonKeys.forEach { group ->
                        val variants = current.addons
                            .filter { it.name == group && it.isConfigured }
                            .sortedBy { it.copyCount }
                        val index = (current.addonQuantities[group] ?: 0)
                            .coerceIn(0, (variants.size - 1).coerceAtLeast(0))
                        variants.getOrNull(index)?.let { addon ->
                            add(
                                mapOf(
                                    // 官方 AttachItem：amount 表示份数（1份/2份/3份），不是金额。
                                    "amount" to addon.copyCount.toString(),
                                    "goodsId" to addon.goodsId,
                                    "num" to "1",
                                    "skuId" to addon.skuId,
                                    "soldType" to "1",
                                )
                            )
                        }
                    }
                }
                val trade = withContext(Dispatchers.IO) { repository.createTrade(promotions, items) }
                // 官方返回有时只有 tradeNo，没有 orderId；两者都可作为后续 prePay 的订单号。
                val orderId = trade.orderId?.takeIf { it.isNotBlank() }
                    ?: trade.tradeNo?.takeIf { it.isNotBlank() }
                    ?: throw IOException("创建订单失败")
                if (account != repository.token()) return@launch
                val prepay = withContext(Dispatchers.IO) { repository.prePay(orderId) }
                if (account != repository.token()) return@launch
                val param = prepay.prepayParam?.takeIf { it.isNotBlank() }
                    ?: throw IOException("支付参数为空")
                val result = withContext(Dispatchers.IO) { PayTask(activity).payV2(param, true) }
                if (account != repository.token()) return@launch
                val status = result["resultStatus"]
                    ?: runCatching { JSONObject(result["result"].orEmpty()).optString("resultStatus") }.getOrNull()
                if (status == "9000") {
                    _state.update {
                        it.copy(
                            payingSkuId = null,
                            message = washPaidMessage(
                                categoryCode = detail.categoryCode,
                                portName = sku.name,
                                minutes = if (timed) minutes else null,
                            ),
                            error = false,
                        )
                    }
                    val receipt = _state.value.message
                    closeDetail()
                    refreshDevices(showLoading = false)
                    refreshOrders(reset = true)
                    _state.update { it.copy(message = receipt, error = false) }
                } else {
                    _state.update {
                        it.copy(
                            payingSkuId = null,
                            message = if (status == "6001") "已取消支付，请在历史订单核对记录" else "支付结果未确认，请先核对历史订单，勿重复下单",
                            error = true,
                        )
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(payingSkuId = null) }
                if (e is WashSessionExpired) handleSessionOrError(e)
                else message("下单或支付结果未确认，请先核对历史订单，勿重复下单")
            } finally {
                _state.update { it.copy(payingSkuId = null) }
            }
        }
    }

    private fun handleSessionOrError(e: Exception) {
        if (e is WashSessionExpired) {
            detailJob?.cancel()
            repository.logout()
            _state.value = WashUiState(
                phone = _state.value.phone,
                message = "洗衣账户登录已失效，请重新登录",
                error = true,
            )
        } else {
            _state.update { it.copy(message = e.friendlyMessage(), error = true) }
        }
    }

    private fun Exception.friendlyMessage(): String = when (this) {
        is WashApiException -> message ?: "操作失败"
        is IOException -> message ?: "网络连接失败，请重试"
        else -> message ?: "操作失败，请重试"
    }

    private companion object {
        fun defaultWashPort(skus: List<WashSku>): WashSku? =
            skus.firstOrNull { it.timeTiers.isNotEmpty() && it.portAvailable }
    }
}
