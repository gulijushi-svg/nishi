package com.fengkao.timetable.ui.wash

import com.fengkao.timetable.data.wash.PendingWashTrade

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
import com.fengkao.timetable.data.wash.WashReconcileOutcome
import com.fengkao.timetable.data.wash.WashRepository
import com.fengkao.timetable.data.wash.WashSessionExpired
import com.fengkao.timetable.data.wash.WashSku
import com.fengkao.timetable.data.wash.WashStore
import com.fengkao.timetable.data.wash.enabledWashTier
import com.fengkao.timetable.data.wash.isTimedWashCategory
import com.fengkao.timetable.data.wash.reconcilePendingWashTrade
import com.fengkao.timetable.data.wash.washDeviceIsTimed
import com.fengkao.timetable.data.wash.washPaidMessage
import com.fengkao.timetable.data.wash.washPrimaryTradeItem
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.lang.ref.WeakReference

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
    val ordersOutdated: Boolean = false,
    val pendingOrder: String? = null,
    val pendingHasReference: Boolean = false,
    val journalUnavailable: Boolean = false,
    val allowOrderConfirmation: Boolean = false,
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
    val paymentBlocked: Boolean get() = pendingOrder != null || journalUnavailable
    val validPhone: Boolean get() = phone.matches(PHONE_REGEX)
    val canSubmitCode: Boolean
        get() = validPhone && code.length >= 4 && smsSentTo == phone && !busy
}

private val PHONE_REGEX = Regex("^1\\d{10}$")

/**
 * 洗衣服务的页面状态机：短信登录、最近设备、扫码、确认价格与支付宝支付、
 * 历史订单都在这里完成。网络调用放在 IO 线程，UI 只读 StateFlow。
 */
class WashViewModel(application: Application) : AndroidViewModel(application) {
    private val repository = WashRepository(application)
    private val store = WashStore(application)
    private val demoMode = application.packageName.endsWith(".demo")
    private val initialLoggedIn = repository.isLoggedIn()
    private val initialReloginNotice = if (!initialLoggedIn && store.consumeCredentialInvalidated()) {
        "本机密钥变更，洗衣登录已失效，请重新登录"
    } else null
    private val _state = MutableStateFlow(
        WashUiState(
            loggedIn = initialLoggedIn,
            phone = store.phone(),
            message = initialReloginNotice,
            error = initialReloginNotice != null,
        )
    )
    val state = _state.asStateFlow()

    private val history = WashOrderHistory(
        scope = viewModelScope,
        state = _state,
        token = repository::token,
        fetch = { page -> withContext(Dispatchers.IO) { repository.orderList(page) } },
        onError = ::handleSessionOrError,
        onVerifiedPage = ::checkOrders,
    )
    private var smsJob: Job? = null
    private var detailJob: Job? = null
    private var scanJob: Job? = null
    private var devicesJob: Job? = null
    private var lastReconcileOutcome: WashReconcileOutcome = WashReconcileOutcome.UNMATCHED
    private var lastPaymentReceipt: String? = null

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

    private var pending: PendingWashTrade? = null

    private fun showPending(record: PendingWashTrade?) {
        pending = record
        lastReconcileOutcome = WashReconcileOutcome.UNMATCHED
        _state.update {
            it.copy(
                pendingOrder = record?.let { order ->
                    val number = order.references.firstOrNull() ?: "编号未返回"
                    "待核对订单 · $number · 设备 ${order.device}"
                },
                pendingHasReference = record?.references?.isNotEmpty() == true,
                journalUnavailable = false,
                allowOrderConfirmation = false,
            )
        }
    }

    private fun restorePending(): Boolean {
        try {
            showPending(store.journal().load())
        } catch (_: Exception) {
            pending = null
            lastReconcileOutcome = WashReconcileOutcome.UNMATCHED
            _state.update {
                it.copy(
                    pendingOrder = null,
                    pendingHasReference = false,
                    journalUnavailable = true,
                    allowOrderConfirmation = false,
                    error = true,
                    message = "无法安全读取待核对订单，已暂停下单。请核对官方订单后重新进入洗衣页。",
                )
            }
        }
        return _state.value.paymentBlocked
    }

    private suspend fun checkOrders(rows: List<WashOrderItem>) {
        val order = pending ?: return
        if (_state.value.payingSkuId != null) return
        val account = repository.token()
        val journal = store.journal()
        val outcome = reconcilePendingWashTrade(order, rows) { reference ->
            withContext(Dispatchers.IO) { repository.orderDetail(reference) }
        }
        if (account != repository.token() || order != pending) return
        lastReconcileOutcome = outcome
        if (outcome == WashReconcileOutcome.RESOLVED) {
            val receipt = lastPaymentReceipt
            // 释放磁盘 journal 必须完整执行；若中途被取消，恢复内存锁前先确认磁盘已清（release 幂等可自愈重试）。
            withContext(NonCancellable + Dispatchers.IO) { journal.release(order) }
            if (account == repository.token() && order == pending) {
                lastPaymentReceipt = null
                showPending(null)
                _state.update {
                    it.copy(
                        showOrders = false,
                        message = receipt ?: "订单状态已核对，请以历史订单为准",
                        error = false,
                    )
                }
                refreshDevices(showLoading = _state.value.devices.isEmpty())
            }
        } else {
            _state.update { it.copy(allowOrderConfirmation = order.canConfirmMissing(rows, outcome)) }
        }
    }

    fun confirmNoOrder() {
        val s = _state.value
        if (s.ordersLoading || s.ordersOutdated || !repository.isLoggedIn()) return
        if (s.journalUnavailable) {
            if (s.orders.any { it.orderStatus !in 1..4 }) return
            val account = repository.token()
            viewModelScope.launch {
                runCatching { withContext(Dispatchers.IO) { store.clearPendingForCurrentPhone() } }
                    .onSuccess {
                        if (account == repository.token()) {
                            pending = null
                            lastReconcileOutcome = WashReconcileOutcome.UNMATCHED
                            _state.update {
                                it.copy(
                                    pendingOrder = null,
                                    pendingHasReference = false,
                                    journalUnavailable = false,
                                    allowOrderConfirmation = false,
                                    showOrders = false,
                                    message = "已按你的核对结果解除提醒",
                                    error = false,
                                )
                            }
                            refreshDevices(showLoading = _state.value.devices.isEmpty())
                        }
                    }
                    .onFailure { message("无法更新待核对记录，请刷新订单后重试") }
            }
            return
        }
        val order = pending ?: return
        if (!s.allowOrderConfirmation || !order.canConfirmMissing(s.orders, lastReconcileOutcome)) return
        val account = repository.token()
        viewModelScope.launch {
            runCatching { withContext(Dispatchers.IO) { store.journal().release(order) } }
                .onSuccess {
                    if (account == repository.token() && order == pending) {
                        showPending(null)
                        _state.update {
                            it.copy(
                                showOrders = false,
                                message = "已按你的核对结果解除提醒",
                                error = false,
                            )
                        }
                        refreshDevices(showLoading = _state.value.devices.isEmpty())
                    }
                }
                .onFailure { message("无法更新待核对记录，请刷新订单后重试") }
        }
    }

    fun enter() {
        if (_state.value.busy || _state.value.payingSkuId != null || _state.value.detail != null) return
        // 没有本地 token 时保持当前状态：正式环境初始即为未登录；
        // Demo 构建会注入 loggedIn=true 的虚构状态，不能在这里被清掉。
        if (!repository.isLoggedIn()) return
        if (!demoMode && restorePending()) {
            refreshOrders()
            return
        }
        if (_state.value.showOrders) {
            if (_state.value.ordersOutdated) refreshOrders()
            return
        }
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
                if (restorePending()) refreshOrders() else loadDevicesAndRunning()
            } catch (e: CancellationException) {
                throw e
            } catch (e: WashSessionExpired) {
                handleSessionOrError(e)
            } catch (e: Exception) {
                _state.update { it.copy(busy = false, message = e.friendlyMessage(), error = true) }
            }
        }
    }

    fun logout() {
        if (_state.value.payingSkuId != null) return message("请先完成当前支付")
        detailJob?.cancel()
        scanJob?.cancel()
        devicesJob?.cancel()
        smsJob?.cancel()
        history.cancel()
        repository.logout()
        pending = null
        lastPaymentReceipt = null
        lastReconcileOutcome = WashReconcileOutcome.UNMATCHED
        _state.value = WashUiState(phone = "")
    }

    fun refreshDevices(showLoading: Boolean = true) {
        if (!repository.isLoggedIn()) return
        if (_state.value.busy || devicesJob?.isActive == true) return
        val account = repository.token()
        _state.update { it.copy(loadingDevices = showLoading, message = null, error = false) }
        devicesJob = viewModelScope.launch {
            try {
                loadDevicesAndRunning()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (account == repository.token() && (e is WashSessionExpired || !_state.value.showOrders)) {
                    handleSessionOrError(e)
                }
            } finally {
                if (account == repository.token()) _state.update { it.copy(loadingDevices = false) }
            }
        }
    }

    private suspend fun loadDevicesAndRunning() {
        val account = repository.token()
        val devices = withContext(Dispatchers.IO) { repository.latestUsed() }
        if (account.isBlank() || account != repository.token()) return
        _state.update {
            it.copy(
                loggedIn = true,
                devices = devices,
                running = if (devices.isEmpty()) emptyMap() else it.running,
            )
        }
        if (devices.isEmpty()) return
        val running = withContext(Dispatchers.IO) { loadRunningTimes() }
        if (account != repository.token()) return
        _state.update { it.copy(running = running) }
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
        val now = System.currentTimeMillis()
        val orderNos = messages.asSequence()
            .filter { row ->
                val finishAt = washCampusTimeMillis(row.order?.finishTime)
                finishAt == null || finishAt > now
            }
            .mapNotNull { it.order?.orderNo?.takeIf(String::isNotBlank) }
            .distinct()
            .take(8)
            .toList()
        if (orderNos.isEmpty()) return result
        val details = coroutineScope {
            orderNos.map { orderNo ->
                async {
                    try {
                        repository.orderDetail(orderNo)
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: WashSessionExpired) {
                        throw e
                    } catch (_: IOException) {
                        null
                    }
                }
            }.awaitAll()
        }
        for (detail in details) {
            if (detail == null) continue
            val finishAt = washCampusTimeMillis(detail.completeTime)
                ?.takeIf { it > now }
                ?: continue
            val goodsId = detail.lineItems?.firstOrNull()?.goodsId ?: continue
            if (goodsId <= 0 || (result[goodsId]?.finishAtMillis ?: 0L) >= finishAt) continue
            val createAt = washCampusTimeMillis(detail.createTime) ?: finishAt
            result[goodsId] = WashRunningTime(
                finishAtMillis = finishAt,
                totalSeconds = ((finishAt - createAt) / 1000L).coerceAtLeast(1L),
            )
        }
        return result
    }

    fun selectService(showOrders: Boolean) {
        if (_state.value.showOrders == showOrders) return
        _state.update { it.copy(showOrders = showOrders, message = null, error = false) }
        if (showOrders && (_state.value.orders.isEmpty() || _state.value.ordersOutdated)) {
            refreshOrders(reset = true)
        } else if (!showOrders && _state.value.devices.isEmpty()) {
            refreshDevices(showLoading = true)
        }
    }

    fun refreshOrders(reset: Boolean = true) = history.refresh(reset)

    fun loadMoreOrders() {
        if (_state.value.orderHasMore && !_state.value.ordersLoading) refreshOrders(reset = false)
    }

    fun openDevice(goodsId: Int) {
        if (_state.value.paymentBlocked) return message("请先核对历史订单，勿重复下单")
        if (goodsId <= 0 || !repository.isLoggedIn() || _state.value.payingSkuId != null) return
        detailJob?.cancel()
        val account = repository.token()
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
                val (detail, skus, rawAddons) = coroutineScope {
                    val detailDef = async(Dispatchers.IO) { repository.goodsDetails(goodsId) }
                    val skusDef = async(Dispatchers.IO) { repository.goodsSkus(goodsId) }
                    val addonsDef = async(Dispatchers.IO) {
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
                    Triple(detailDef.await(), skusDef.await(), addonsDef.await())
                }
                if (account != repository.token()) return@launch
                if (detail.goodsId != goodsId) throw IOException("设备编号不一致，请核对机身后重新选择")
                val timed = washDeviceIsTimed(detail.categoryCode, skus)
                val addons = if (timed) emptyList() else rawAddons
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
                if (account != repository.token()) return@launch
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
        if (_state.value.paymentBlocked) return message("请先核对历史订单，勿重复下单")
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
        val account = repository.token()
        scanJob?.cancel()
        _state.update { it.copy(busy = true, message = null, error = false) }
        scanJob = viewModelScope.launch {
            try {
                val id = withContext(Dispatchers.IO) { repository.goodsScan(nqt).id }
                    ?.toIntOrNull()?.takeIf { it > 0 }
                    ?: throw IOException("无效设备二维码")
                if (account != repository.token()) return@launch
                _state.update { it.copy(busy = false) }
                openDevice(id)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (account != repository.token()) return@launch
                _state.update { it.copy(busy = false) }
                handleSessionOrError(e)
            }
        }
    }

    fun pay(activity: Activity?, deviceId: Int, sku: WashSku, minutes: Int?) {
        if (demoMode) return message("演示模式不会创建订单或发起真实支付")
        if (!repository.isLoggedIn()) return message("请先登录洗衣账户")
        val current = _state.value
        if (current.paymentBlocked) return message("请先核对历史订单，勿重复下单")
        val detail = current.detail ?: return message("设备信息尚未加载完成")
        if (detail.goodsId != deviceId || current.detailLoading || sku !in current.skus || sku.skuId <= 0 || sku.isAddon) {
            return message("设备或套餐已变化，请重新选择")
        }
        if (activity == null || activity.isFinishing || activity.isDestroyed) return message("当前页面无法发起支付")
        if (_state.value.busy || _state.value.payingSkuId != null) return
        val timed = sku.timeTiers.isNotEmpty() || isTimedWashCategory(detail.categoryCode)
        if (timed) {
            if (!sku.portAvailable) return message("这个出风口暂不可用")
            if (minutes == null || enabledWashTier(sku, minutes) == null) return message("请选择能用的时长")
        }
        val account = repository.token()
        val activityRef = WeakReference(activity)
        lastPaymentReceipt = null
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
                val journal = store.journal()
                val reservation = withContext(Dispatchers.IO) { journal.reserve(deviceId) }
                if (account != repository.token()) return@launch
                showPending(reservation)
                val trade = try {
                    withContext(Dispatchers.IO) { repository.createTrade(promotions, items) }
                } catch (rejected: WashApiException) {
                    // Explicit server rejection means no trade was created; release so user is not locked out.
                    runCatching { withContext(Dispatchers.IO) { journal.release(reservation) } }
                    if (account == repository.token() && pending == reservation) showPending(null)
                    throw rejected
                }
                val recorded = withContext(Dispatchers.IO) { journal.attach(reservation, trade) }
                if (account != repository.token()) return@launch
                showPending(recorded)
                val orderId = recorded.references.first()
                val prepay = withContext(Dispatchers.IO) { repository.prePay(orderId) }
                if (account != repository.token()) return@launch
                val param = prepay.prepayParam?.takeIf { it.isNotBlank() }
                    ?: throw IOException("支付参数为空")
                val targetActivity = activityRef.get()?.takeIf { !it.isFinishing && !it.isDestroyed }
                    ?: throw IOException("页面已关闭，请先核对历史订单")
                val result = withContext(Dispatchers.IO) { PayTask(targetActivity).payV2(param, true) }
                if (account != repository.token()) return@launch
                val status = result["resultStatus"]
                    ?: runCatching { JSONObject(result["result"].orEmpty()).optString("resultStatus") }.getOrNull()
                val receipt = washPaidMessage(detail.categoryCode, sku.name, if (timed) minutes else null)
                if (status == "9000") lastPaymentReceipt = receipt
                finishPayment(status, receipt)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (account != repository.token()) return@launch
                when (e) {
                    is WashSessionExpired -> handleSessionOrError(e)
                    is WashApiException -> {
                        if (!_state.value.paymentBlocked) {
                            _state.update { it.copy(message = e.friendlyMessage(), error = true) }
                        } else {
                            restorePending()
                            finishPayment(null, null)
                        }
                    }
                    else -> {
                        restorePending()
                        finishPayment(null, null)
                    }
                }
            } finally {
                if (account == repository.token()) _state.update { it.copy(payingSkuId = null) }
            }
        }
    }

    private fun finishPayment(status: String?, receipt: String?) {
        _state.update { it.copy(payingSkuId = null) }
        closeDetail()
        if (status == "9000" && !_state.value.paymentBlocked) refreshDevices(showLoading = false)
        history.afterPayment(status, receipt)
    }

    private fun handleSessionOrError(e: Exception) {
        if (e is WashSessionExpired) {
            detailJob?.cancel()
            scanJob?.cancel()
            devicesJob?.cancel()
            history.cancel()
            pending = null
            lastPaymentReceipt = null
            lastReconcileOutcome = WashReconcileOutcome.UNMATCHED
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
