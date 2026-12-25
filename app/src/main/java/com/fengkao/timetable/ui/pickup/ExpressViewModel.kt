package com.fengkao.timetable.ui.pickup

import com.fengkao.timetable.data.pickup.storage.ExpressLocalStore
import com.fengkao.timetable.data.pickup.sms.SmsCodeExtractor
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.fengkao.timetable.data.pickup.PlatformRegistry
import com.fengkao.timetable.data.pickup.SessionRepository
import com.fengkao.timetable.data.pickup.model.Credential
import com.fengkao.timetable.data.pickup.model.ExpressDetail
import com.fengkao.timetable.data.pickup.model.ExpressItem
import com.fengkao.timetable.data.pickup.model.ExpressStatus
import com.fengkao.timetable.data.pickup.model.PickupCode
import com.fengkao.timetable.data.pickup.model.PickupCodes
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.PlatformError
import com.fengkao.timetable.data.pickup.model.WaybillNumbers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/** 快递页分段（v1.0.10 三分区） */
enum class ExpressTab(val label: String) {
    WAIT("待取件"),
    TRANSIT("运输中"),
    PICKED("已签收"),
}

/** 快递页 UI 状态 */
data class ExpressUiState(
    val loading: Boolean = false,
    val crossLookup: Boolean = false,
    val loggedInPlatforms: Set<Platform> = emptySet(),
    val stations: List<StationGroup> = emptyList(),   // 待取件（按驿站分组）
    val inTransit: List<StationGroup> = emptyList(),  // 运输中（IN_TRANSIT/UNKNOWN）
    val picked: List<StationGroup> = emptyList(),     // 已签收（PICKED/TIMEOUT + 手动标记「已取出」）
    val tab: ExpressTab = ExpressTab.WAIT,
    val error: String? = null,
    val partialError: String? = null,
    // 详情弹窗（点击卡片懒加载）
    val detailFor: ExpressItem? = null,
    val detail: ExpressDetail? = null,
    val detailLoading: Boolean = false,
    val detailError: String? = null,
    // 运单号查询
    val searching: Boolean = false,
    val lastSearchedNo: String? = null,              // 最近一次提取出的干净单号（供一键跳转菜鸟查件）
    val searchNotice: String? = null,                 // 查不到/未接入提示
    val searchResult: PickupCode? = null,             // 查到的取件码
    val needSuffixFor: String? = null,                // 需输入手机后4位验证的单号
    val needSuffixPlatform: Platform? = null,         // 尾号验证目标平台（顺丰）
    val searchSuggestLogin: Boolean = false,          // 未查到且存在未登录平台时引导去登录
    // 短信取件码（本地提取，非平台数据）
    val smsPickups: List<SmsCodeExtractor.SmsPickup> = emptyList(),
    val smsPickedIds: Set<String> = emptySet(),
)

/** 驿站分组 */
data class StationGroup(
    val stationName: String,
    val items: List<ExpressItem>,
)

/**
 * 快递页：
 * - 列表：各平台包裹按驿站分组，已签收/已取出只显示记录
 * - 跟踪单号：搜索查到的单自动加入跟踪（SharedPreferences 持久化），每次刷新
 *   按来源平台单独查状态；签收/查无自动移除
 */
class ExpressViewModel constructor(
    registry: PlatformRegistry,
    private val sessionRepo: SessionRepository,
    private val store: ExpressLocalStore,
) : ViewModel() {

    private val adapters = registry.adapters
    private val _tracked = MutableStateFlow(loadTracked())
    private var refreshJob: Job? = null
    private var searchJob: Job? = null
    private var detailJob: Job? = null
    private var smsJob: Job? = null
    private val detailCache = mutableMapOf<Pair<Platform, String>, Pair<Long, ExpressDetail>>()

    private val _ui = MutableStateFlow(ExpressUiState(crossLookup = store.read(KEY_CROSS_LOOKUP).isNotEmpty()))
    val ui: StateFlow<ExpressUiState> = _ui.asStateFlow()

    /** 上次刷新时间，进入页面自动刷新用 30s 节流 */
    private var lastRefreshAt = 0L

    /** 本轮已完成平台的原始列表：流式上屏 + 收尾全量流程共用 */
    private val rawItems = mutableMapOf<Platform, List<ExpressItem>>()

    init {
        viewModelScope.launch {
            var previous = sessionRepo.credentials.value.mapValues { it.value.capturedAt }
            sessionRepo.credentials.collect { creds ->
                val current = creds.mapValues { it.value.capturedAt }
                if (current == previous) return@collect
                previous = current
                // 不能等旧账号的慢请求完成。先清空所有可能含该账号信息的页面，再开始新一轮。
                refreshJob?.cancel()
                searchJob?.cancel()
                detailJob?.cancel()
                detailCache.clear()
                rawItems.clear()
                _tracked.value = loadTracked()
                saveTracked(_tracked.value)
                savePickupChannels(emptyMap())
                _ui.value = ExpressUiState(crossLookup = _ui.value.crossLookup)
                lastRefreshAt = 0L
                refresh(force = true)
            }
        }
        viewModelScope.launch {
            SmsCodeExtractor.updates.collect { loadSmsPickups() }
        }
        refresh(force = true)
    }

    fun setCrossLookup(enabled: Boolean) {
        if (enabled == _ui.value.crossLookup) return
        store.write(KEY_CROSS_LOOKUP, if (enabled) setOf("yes") else emptySet())
        _ui.value = _ui.value.copy(crossLookup = enabled)
        refreshJob?.cancel()
        refresh(force = true)
    }

    /** 清除查询结果展示（点关闭按钮或主动刷新时调用；已加入跟踪的包裹不受影响） */
    fun clearSearchResult() {
        _ui.value = _ui.value.copy(
            lastSearchedNo = null,
            searchResult = null,
            searchNotice = null,
            searchSuggestLogin = false,
        )
    }

    /**
     * 拉取各平台包裹列表 + 跟踪单状态合并（顺丰、淘宝、拼多多，各自独立容错）。
     * v1.0.10：三平台并行拉取（PDD 内部 2s 翻页/0.8s 源间限频延迟只约束自身协程，原样保留），
     * 每个平台完成即流式上屏（先到先显示，首屏从「最慢平台」变「最快平台」）；
     * 全部完成后收尾跑完整流程（去重+互补补码+跟踪单补查）再上屏一次。
     *
     * @param force 用户主动刷新用 true：强制执行并显示 loading；
     *              进入页面自动刷新用默认 false：30s 节流，已有数据时静默刷新（不闪 loading，
     *              全部失败保留旧列表不弹错）
     */
    fun refresh(force: Boolean = false) {
        if (refreshJob?.isActive == true) return
        val now = System.currentTimeMillis()
        if (!force && now - lastRefreshAt < 30_000) return
        lastRefreshAt = now
        loadSmsPickups()
        scanSms()
        val silent = !force && _ui.value.stations.isNotEmpty()
        val creds = sessionRepo.credentials.value
        val loggedIn = creds.keys.filter { it in PACKAGE_PLATFORMS }.toSet()
        if (loggedIn.isEmpty()) {
            _ui.value = _ui.value.copy(loading = false, error = null, partialError = null, loggedInPlatforms = emptySet())
            return
        }
        _ui.value = _ui.value.copy(loading = !silent, error = null, partialError = null, loggedInPlatforms = loggedIn, searchResult = null, searchNotice = null)
        refreshJob = viewModelScope.launch {
            rawItems.clear()
            val errors = mutableListOf<String>()
            val unavailable = mutableSetOf<Platform>()
            coroutineScope {
                for (platform in PLATFORM_ORDER) {
                    val cred = creds[platform] ?: continue
                    launch {
                        try {
                            val items = mutableListOf<ExpressItem>()
                            for (page in 1..MAX_PAGES) {
                                val batch = adapters.getValue(platform).fetchExpressList(cred, page)
                                currentCoroutineContext().ensureActive()
                                items += batch
                                if (batch.size < PAGE_SIZE) break
                            }
                            if (!sessionRepo.isCurrent(cred)) return@launch
                            sessionRepo.markChecked(cred, true)
                            rawItems[platform] = items
                            publishPartial()
                        } catch (e: Exception) {
                            currentCoroutineContext().ensureActive()
                            unavailable += platform
                            val label = platform.label
                            errors += when (e) {
                                is PlatformError.NeedRelogin -> {
                                    sessionRepo.markChecked(cred, false)
                                    clearUnavailablePlatform(platform)
                                    "${label}登录已失效，请重新登录"
                                }
                                is PlatformError.NeedActivate -> {
                                    clearUnavailablePlatform(platform)
                                    stationAuthorizationNotice(platform)
                                }
                                is PlatformError.RateLimited -> "${label}请求过于频繁，请稍后再试"
                                else -> "${label}加载失败，请稍后重试"
                            }
                        }
                    }
                }
            }
            finalizeRefresh(silent, creds, errors, unavailable)
            loadSmsPickups()
        }
    }

    private fun clearUnavailablePlatform(platform: Platform) {
        rawItems[platform] = emptyList()
        detailCache.keys.removeAll { it.first == platform }
        val current = _ui.value.detailFor
        if (current != null && (current.platform == platform || current.pickupCodeSource == platform)) {
            dismissDetail()
        }
        publishPartial()
    }

    /** 暂时只保留未返回平台的行。同一运单一旦拿到新状态，就不能再用上次的码占位。 */
    private fun publishPartial() {
        val latest = PLATFORM_ORDER.flatMap { rawItems[it].orEmpty() }
        val known = latest.mapNotNullTo(mutableSetOf()) { it.trackingNo?.uppercase() }
        val state = _ui.value
        val pending = (state.stations + state.inTransit + state.picked).flatMap { it.items }
            .filter { item ->
                item.platform !in rawItems && item.trackingNo?.uppercase()?.let { it in known } != true &&
                    item.pickupCodeSource?.let { it in rawItems } != true
            }
        val (wait, transit, picked) = segmentsOf(dedupeByTrackingNo(latest + pending))
        _ui.value = state.copy(
            loading = true,
            stations = groupByStation(wait),
            inTransit = groupByStation(transit),
            picked = groupByStation(picked),
        )
        if (picked.any { (it.trackingNo ?: it.id).equals(state.lastSearchedNo, ignoreCase = true) }) {
            clearSearch()
        }
        if (state.smsPickups.isNotEmpty()) loadSmsPickups()
    }

    /**
     * 收尾（全部平台完成后执行）：跨平台去重 → 互补补码 → 跟踪单补查 → 分组上屏。
     * 语义与 v1.0.9 串行实现逐字一致，只是把「全部拉完才显示」改为流式 + 收尾两段。
     */
    private suspend fun finalizeRefresh(
        silent: Boolean,
        creds: Map<Platform, Credential>,
        errors: List<String>,
        unavailable: Set<Platform> = emptySet(),
    ) {
        val deduped = dedupeByTrackingNo(PLATFORM_ORDER.flatMap { rawItems[it].orEmpty() })
        val blocked = unavailable.toMutableSet()
        val needsAuthorization = mutableSetOf<Platform>()
        val completed = if (_ui.value.crossLookup) {
            backfillPickupCodes(deduped, creds, blocked, needsAuthorization)
        } else deduped
        currentCoroutineContext().ensureActive()
        val byNo = completed.mapNotNull { item -> item.trackingNo?.let { it to item } }.toMap()
        val trackedItems = mutableListOf<ExpressItem>()
        val remove = mutableSetOf<String>()
        val excluded = loadOverrides().keys + loadDeleted().keys + pickedMessageNumbers()
        for ((no, plat) in _tracked.value) {
            if (no in excluded) {
                remove += no
                continue
            }
            val inList = byNo[no]
            if (inList != null) {
                if (inList.status == ExpressStatus.PICKED || inList.status == ExpressStatus.TIMEOUT) remove += no
                continue
            }
            val cred = creds[plat] ?: continue
            if (plat in blocked || (plat == Platform.SF && cred.extra["mimp"] == "1")) continue
            if (!WaybillNumbers.isComplete(no)) continue
            try {
                val code = PickupCodes.match(adapters.getValue(plat).lookupAfterList(cred, no), no, plat)
                currentCoroutineContext().ensureActive()
                if (code == null) continue
                if (_tracked.value[no] != plat) continue
                val item = ExpressItem(no, plat, "跟踪单号", trackingNo = no, pickupCode = code.code)
                trackedItems += item
            } catch (e: CancellationException) {
                throw e
            } catch (_: PlatformError.RateLimited) {
                blocked += plat
            } catch (_: PlatformError.NeedActivate) {
                blocked += plat
                needsAuthorization += plat
            } catch (_: PlatformError.NeedRelogin) {
                blocked += plat
                sessionRepo.markChecked(cred, false)
            } catch (_: Exception) {
                currentCoroutineContext().ensureActive()
            }
        }
        if (remove.isNotEmpty()) {
            _tracked.value = _tracked.value - remove
            saveTracked(_tracked.value)
        }
        // 三分区拆分（手动标记「已取出」的单一优先落入已签收分区）
        val (wait, transit, picked) = segmentsOf(dedupeByTrackingNo(completed + trackedItems))
        val groups = groupByStation(wait)
        val transitGroups = groupByStation(transit)
        val pickedGroups = groupByStation(picked)
        val allEmpty = groups.isEmpty() && transitGroups.isEmpty() && pickedGroups.isEmpty()
        val notices = errors + (blocked - unavailable).map {
            when {
                it in needsAuthorization -> stationAuthorizationNotice(it)
                sessionRepo.loginStates.value[it]?.needRelogin == true -> "${it.label}登录已失效，请重新登录"
                else -> "${it.label}请求过于频繁，请稍后再试"
            }
        }
        // A network outage can keep old rows. An explicit revocation must not leave a pickup code on screen.
        val keepOld = silent && allEmpty && rawItems.isEmpty() && unavailable.size == creds.size &&
            creds.keys.none { sessionRepo.loginStates.value[it]?.needRelogin == true }
        _ui.value = _ui.value.copy(
            loading = false,
            stations = if (keepOld) _ui.value.stations else groups,
            inTransit = if (keepOld) _ui.value.inTransit else transitGroups,
            picked = if (keepOld) _ui.value.picked else pickedGroups,
            error = if (!keepOld && allEmpty && notices.isNotEmpty()) notices.joinToString("\n") else null,
            partialError = when {
                keepOld -> "刷新失败，当前显示上次结果"
                !allEmpty && notices.isNotEmpty() -> notices.joinToString("；")
                else -> null
            },
        )
    }

    /**
     * 三分区拆分（v1.0.10）：待取件=WAIT_PICKUP｜运输中=IN_TRANSIT+UNKNOWN｜已签收=PICKED+TIMEOUT。
     * 手动标记「已取出」的单号（picked_overrides）强制落入已签收分区（平台仍报待取时以标记为准）。
     */
    private fun segmentsOf(items: List<ExpressItem>): Triple<List<ExpressItem>, List<ExpressItem>, List<ExpressItem>> {
        val overrides = loadOverrides().keys + pickedMessageNumbers()
        val deleted = loadDeleted()
        val wait = mutableListOf<ExpressItem>()
        val transit = mutableListOf<ExpressItem>()
        val picked = mutableListOf<ExpressItem>()
        for (item in items) {
            val no = item.trackingNo ?: item.id
            if (deleted.containsKey(no) || deleted.containsKey(item.id)) continue
            val hasRealCode = !item.pickupCode.isNullOrBlank() && !isFakePickupCode(item.pickupCode)
            val display = if (hasRealCode) item else item.copy(pickupCode = null, pickupCodeSource = null)
            when {
                no in overrides -> picked += item.withoutCode(ExpressStatus.PICKED)
                item.status == ExpressStatus.PICKED || item.status == ExpressStatus.TIMEOUT -> picked += item.withoutCode()
                item.status == ExpressStatus.WAIT_PICKUP || hasRealCode -> wait += display.copy(status = ExpressStatus.WAIT_PICKUP)
                else -> transit += display // IN_TRANSIT / UNKNOWN
            }
        }
        return Triple(wait, transit, picked)
    }

    /** 按驿站分组（跨平台合并；流式上屏与收尾共用） */
    private fun groupByStation(items: List<ExpressItem>): List<StationGroup> {
        val groups = linkedMapOf<String, MutableList<ExpressItem>>()
        for (item in items) {
            val name = item.station.ifBlank { "未知驿站" }
            groups.getOrPut(name) { mutableListOf() } += item
        }
        return groups.map { (name, list) -> StationGroup(name, list.toList()) }
    }

    /** 跨平台运单号去重：同号多平台仅保留一条（保持首次出现顺序） */
    private fun dedupeByTrackingNo(items: List<ExpressItem>): List<ExpressItem> {
        val byNo = linkedMapOf<String, ExpressItem>()
        for (item in items) {
            val no = item.trackingNo?.trim()?.takeIf { it.isNotEmpty() }?.uppercase()
                ?: "${item.platform}:${item.id}"
            val exist = byNo[no]
            byNo[no] = if (exist == null) item else mergeDuplicate(exist, item)
        }
        return byNo.values.toList()
    }

    /** 同单合并：有真实取件码者优先为主体；显式合并状态与站点/地址/码/描述 */
    private fun mergeDuplicate(a: ExpressItem, b: ExpressItem): ExpressItem {
        val aHasCode = !a.pickupCode.isNullOrBlank() && !isFakePickupCode(a.pickupCode)
        val bHasCode = !b.pickupCode.isNullOrBlank() && !isFakePickupCode(b.pickupCode)
        val main = when {
            aHasCode -> a
            bHasCode -> b
            a.status == ExpressStatus.WAIT_PICKUP -> a
            else -> b
        }
        val other = if (main === a) b else a
        val mergedStatus = when {
            a.status == ExpressStatus.PICKED || b.status == ExpressStatus.PICKED -> ExpressStatus.PICKED
            a.status == ExpressStatus.TIMEOUT || b.status == ExpressStatus.TIMEOUT -> ExpressStatus.TIMEOUT
            a.status == ExpressStatus.WAIT_PICKUP || b.status == ExpressStatus.WAIT_PICKUP || aHasCode || bHasCode -> ExpressStatus.WAIT_PICKUP
            a.status == ExpressStatus.IN_TRANSIT || b.status == ExpressStatus.IN_TRANSIT -> ExpressStatus.IN_TRANSIT
            else -> main.status
        }
        val realCode = a.pickupCode?.takeIf { !isFakePickupCode(it) && it.isNotBlank() }
            ?: b.pickupCode?.takeIf { !isFakePickupCode(it) && it.isNotBlank() }
        return main.copy(
            status = mergedStatus,
            station = main.station.ifBlank { other.station },
            stationAddress = main.stationAddress ?: other.stationAddress,
            pickupCode = realCode ?: main.pickupCode ?: other.pickupCode,
            pickupCodeSource = main.pickupCodeSource ?: other.pickupCodeSource,
            summary = main.summary ?: other.summary,
            arrivedAt = listOfNotNull(main.arrivedAt, other.arrivedAt).minOrNull(),
        )
    }

    /**
     * 无码待取件互补查询（app 聚合核心逻辑）：
     * 有取件码的待取件直接展示；无码的按「上次命中渠道 → FALLBACK_ORDER」依次用运单号调
     * 其他已登录平台的查件接口（fetchPickupCode，各平台 ExpressItem.id 均为运单号）。
     * 查到 → 填码并记录来源渠道（持久化，下次优先）；查不到 → 原样展示。
     */
    private suspend fun backfillPickupCodes(
        items: List<ExpressItem>,
        creds: Map<Platform, Credential>,
        unavailable: MutableSet<Platform>,
        needsAuthorization: MutableSet<Platform>,
    ): List<ExpressItem> {
        val channels = loadPickupChannels()
        var channelsDirty = false
        val out = mutableListOf<ExpressItem>()
        val local = store.messages().mapNotNull { it.trackingNo }.toSet()
        val excluded = loadDeleted().keys + loadOverrides().keys + local
        for (item in items) {
            val no = item.trackingNo
            // 补码只针对无码待取件；运输中/已签收等直接透传（不对已签收单浪费跨平台查询）
            // 无码或伪码的待取件需要走互补查询；已有真实取件码的直接透传
            val hasRealCode = !item.pickupCode.isNullOrBlank() && !isFakePickupCode(item.pickupCode)
            if (no == null || !WaybillNumbers.isComplete(no) || no in excluded || item.status != ExpressStatus.WAIT_PICKUP || hasRealCode) {
                out += item
                continue
            }
            val recorded = channels[no]
            val candidates = buildList {
                if (recorded != null && recorded != item.platform && recorded !in unavailable && creds.containsKey(recorded)) add(recorded)
                for (p in FALLBACK_ORDER) {
                    if (p != item.platform && p != recorded && p !in unavailable && creds.containsKey(p)) add(p)
                }
            }
            var filled: ExpressItem? = null
            for (plat in candidates) {
                currentCoroutineContext().ensureActive()
                val code = try {
                    if (plat == Platform.SF && (!WaybillNumbers.isSf(no) || creds.getValue(plat).extra["mimp"] == "1")) continue
                    val result = adapters.getValue(plat).lookupAfterList(creds.getValue(plat), no)
                    PickupCodes.match(result, no, plat)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: PlatformError.RateLimited) {
                    unavailable += plat
                    null
                } catch (e: PlatformError.NeedActivate) {
                    unavailable += plat
                    needsAuthorization += plat
                    null
                } catch (e: PlatformError.NeedRelogin) {
                    unavailable += plat
                    sessionRepo.markChecked(creds.getValue(plat), false)
                    null
                } catch (e: Exception) {
                    currentCoroutineContext().ensureActive()
                    null // 单渠道失败不阻断，继续下一个
                }
                if (code != null) {
                    filled = item.copy(pickupCode = code.code, pickupCodeSource = plat)
                    if (channels[no] != plat) {
                        channels[no] = plat
                        channelsDirty = true
                    }
                    break
                }
            }
            out += filled ?: item
        }
        currentCoroutineContext().ensureActive()
        if (channelsDirty) savePickupChannels(channels)
        return out
    }

    /** 切换分段（待取件/运输中/已签收） */
    fun setTab(tab: ExpressTab) {
        _ui.value = _ui.value.copy(tab = tab)
    }

    private fun isFakePickupCode(code: String): Boolean = !PickupCodes.usable(code)

    private fun ExpressItem.withoutCode(newStatus: ExpressStatus = status) =
        copy(status = newStatus, pickupCode = null, pickupCodeSource = null)

    private fun ExpressItem.isClosed() = status == ExpressStatus.PICKED || status == ExpressStatus.TIMEOUT

    /** 纯短信单号只在原记录保留期内参与去重，不能写到长期的平台标记里。 */
    private fun pickedMessageNumbers(): Set<String> {
        val picked = store.pickedIds()
        if (picked.isEmpty()) return emptySet()
        return store.messages().mapNotNullTo(mutableSetOf()) { if (it.id in picked) it.trackingNo else null }
    }

    /** 完整单号相同但平台没给出可用码时，必须保留本机识别结果。 */
    fun loadSmsPickups() {
        val state = _ui.value
        val active = state.stations.flatMap { it.items }.filter { !it.pickupCode.isNullOrBlank() && !isFakePickupCode(it.pickupCode) }
        val closed = state.picked.flatMap { it.items }.mapNotNull { it.trackingNo }.toSet()
        val numbers = active.mapNotNull { it.trackingNo }.toSet() + closed + loadDeleted().keys
        val messages = store.messages()
        val pickedIds = store.pickedIds()
        val overrides = loadOverrides().keys + messages.mapNotNull { if (it.id in pickedIds) it.trackingNo else null }
        _ui.value = state.copy(
            smsPickups = messages.filterNot { local ->
                if (local.trackingNo != null) local.trackingNo in numbers
                else active.any { it.pickupCode == local.code && it.station == local.station }
            },
            smsPickedIds = pickedIds + messages.filter { it.trackingNo != null && it.trackingNo in overrides }.map { it.id },
        )
    }

    /** 添加前已由用户确认，仅保存结构化字段，不发起网络请求。 */
    fun addLocalPickup(pickup: SmsCodeExtractor.SmsPickup): String {
        clearSearch()
        val no = pickup.trackingNo
        if (no != null) {
            if (_ui.value.picked.any { group -> group.items.any { it.trackingNo == no } } ||
                no in loadOverrides()) return "该包裹已签收或已过期"
            unmarkDeleted(no)
        }
        val added = store.add(pickup)
        loadSmsPickups()
        if (pickup.id in _ui.value.smsPickedIds) {
            setTab(ExpressTab.PICKED)
            return "此取件码已标记为已取出"
        }
        setTab(ExpressTab.WAIT)
        return if (added && _ui.value.smsPickups.any { it.id == pickup.id }) "已加入本机待取件" else "待取件中已存在"
    }

    fun scanSms() {
        if (smsJob?.isActive == true) return
        smsJob = viewModelScope.launch {
            store.scan()?.onSuccess { loadSmsPickups() }?.onFailure {
                _ui.value = _ui.value.copy(partialError = "短信读取失败，请确认系统权限")
            }
        }
    }

    fun markSmsPicked(id: String) {
        val message = _ui.value.smsPickups.firstOrNull { it.id == id } ?: return
        val no = message.trackingNo
        store.markPicked(id)
        if (no != null) {
            if (_ui.value.lastSearchedNo == no) clearSearch()
            val online = (_ui.value.stations + _ui.value.inTransit).flatMap { it.items }
                .firstOrNull { it.trackingNo == no }
            if (online != null) markPicked(online) else stopTracking(no)
        }
        loadSmsPickups()
    }

    fun deleteSmsPickup(id: String) {
        if (_ui.value.smsPickups.any { it.id == id && it.trackingNo == _ui.value.lastSearchedNo }) clearSearch()
        store.delete(id)
        loadSmsPickups()
    }

    /**
     * 待取件 → 已签收（手动标记）：立即移区 + 落盘（picked_overrides，LRU 200 条）。
     * 平台侧后续仍报待取时也以标记为准（segmentsOf 强制落入已签收分区）。
     */
    fun markPicked(item: ExpressItem) {
        val no = item.trackingNo ?: item.id
        val state = _ui.value
        val active = (state.stations + state.inTransit).any { g -> g.items.any { (it.trackingNo ?: it.id) == no } }
        if (!active) return
        recordPickup(no)
        if (_ui.value.lastSearchedNo == no) clearSearch()
        store.messages().filter { it.trackingNo == no }.forEach { store.markPicked(it.id) }
        val marked = item.withoutCode(ExpressStatus.PICKED)
        _ui.value = _ui.value.copy(
            stations = removeFromGroups(_ui.value.stations, no),
            inTransit = removeFromGroups(_ui.value.inTransit, no),
            picked = addToGroups(removeFromGroups(_ui.value.picked, no), marked),
        )
        loadSmsPickups()
    }

    /** 详情弹窗懒加载：点击卡片触发对应平台 fetchDetail；不支持/失败降级提示（卡片字段仍可见） */
    fun loadDetail(item: ExpressItem) {
        detailJob?.cancel()
        _ui.value = _ui.value.copy(detailFor = item, detail = null, detailLoading = true, detailError = null)
        detailJob = viewModelScope.launch {
            val cred = sessionRepo.credentials.value[item.platform]
            if (cred == null) {
                _ui.value = _ui.value.copy(detailLoading = false, detailError = "${platformLabel(item.platform)}未登录，无法查询详情")
                return@launch
            }
            // 详情缓存：同单短时间复用，减少平台侧查询频率（防限频 54001）
            val now = System.currentTimeMillis()
            val cacheKey = item.platform to (item.trackingNo ?: item.id)
            val cached = detailCache[cacheKey]
            if (cached != null) {
                val ttl = if (item.status == ExpressStatus.PICKED || item.status == ExpressStatus.TIMEOUT) {
                    DETAIL_CACHE_TTL_TERMINAL
                } else {
                    DETAIL_CACHE_TTL_TRANSIT
                }
                if (now - cached.first < ttl) {
                    _ui.value = _ui.value.copy(detailLoading = false, detail = cached.second)
                    return@launch
                }
            }
            try {
                val d = adapters.getValue(item.platform).fetchDetail(cred, item)
                currentCoroutineContext().ensureActive()
                if (!sessionRepo.isCurrent(cred)) return@launch
                if (d != null) detailCache[cacheKey] = now to d
                _ui.value = _ui.value.copy(
                    detailLoading = false,
                    detail = d,
                    detailError = if (d == null) "该包裹暂不支持物流详情" else null,
                )
            } catch (e: Exception) {
                currentCoroutineContext().ensureActive()
                if (!sessionRepo.isCurrent(cred)) return@launch
                val prompt = when (e) {
                    is PlatformError.NeedActivate -> stationAuthorizationNotice(item.platform)
                    is PlatformError.NeedRelogin -> {
                        sessionRepo.markChecked(cred, false)
                        "登录已失效，请重新登录"
                    }
                    else -> "查询失败，请稍后重试"
                }
                _ui.value = _ui.value.copy(detailLoading = false, detailError = prompt)
            }
        }
    }

    /** 关闭详情弹窗（清空懒加载状态） */
    fun dismissDetail() {
        detailJob?.cancel()
        _ui.value = _ui.value.copy(detailFor = null, detail = null, detailLoading = false, detailError = null)
    }

    /** 从分组中移除指定单号；组空则删除组 */
    private fun removeFromGroups(groups: List<StationGroup>, no: String): List<StationGroup> =
        groups.mapNotNull { g ->
            g.items.filterNot { (it.trackingNo ?: it.id) == no }
                .takeIf { it.isNotEmpty() }?.let { StationGroup(g.stationName, it) }
        }

    /** 已签收分区加入一条（按驿站归组；新驿站组置于最前） */
    private fun addToGroups(groups: List<StationGroup>, item: ExpressItem): List<StationGroup> {
        val name = item.station.ifBlank { "未知驿站" }
        val out = groups.toMutableList()
        val idx = out.indexOfFirst { it.stationName == name }
        if (idx >= 0) out[idx] = StationGroup(name, out[idx].items + item) else out.add(0, StationGroup(name, listOf(item)))
        return out
    }

    /**
     * 长按卡片删除包裹：
     * - 移除手动跟踪记录；
     * - 同时记入 deleted_nos（LRU 300 条），避免平台列表刷新后再次刷出；
     * - 之后若用户主动重新搜索同一单号，会自动恢复显示。
     */
    fun deleteExpressItem(item: ExpressItem) {
        val no = item.trackingNo ?: item.id
        stopTracking(no)
        if (_ui.value.lastSearchedNo == no) clearSearch()
        detailCache.remove(item.platform to no)
        if (_ui.value.detailFor == item) dismissDetail()
        rawItems.keys.toList().forEach { plat ->
            rawItems[plat] = rawItems[plat].orEmpty().filterNot { (it.trackingNo ?: it.id) == no || it.id == item.id }
        }
        val deleted = loadDeleted().toMutableMap()
        val now = System.currentTimeMillis()
        deleted[no] = now
        deleted[item.id] = now
        saveDeleted(deleted)
        _ui.value = _ui.value.copy(
            stations = removeFromGroups(_ui.value.stations, no),
            inTransit = removeFromGroups(_ui.value.inTransit, no),
            picked = removeFromGroups(_ui.value.picked, no),
            detailFor = if ((_ui.value.detailFor?.trackingNo ?: _ui.value.detailFor?.id) == no) null else _ui.value.detailFor,
        )
        loadSmsPickups()
    }

    /** 恢复被删除的单号（用户主动重新搜索该单号时调用） */
    private fun unmarkDeleted(no: String) {
        val deleted = loadDeleted()
        if (deleted.containsKey(no)) {
            saveDeleted(deleted - no)
        }
    }

    private fun loadDeleted(): Map<String, Long> =
        store.read(KEY_DELETED_NOS).mapNotNull { s ->
            val i = s.lastIndexOf('|')
            if (i <= 0) return@mapNotNull null
            val ts = s.substring(i + 1).toLongOrNull() ?: return@mapNotNull null
            s.substring(0, i) to ts
        }.toMap()

    private fun saveDeleted(m: Map<String, Long>) {
        val entries = m.entries.sortedByDescending { it.value }.take(DELETED_MAX)
        store.write(KEY_DELETED_NOS, entries.map { "${it.key}|${it.value}" }.toSet())
    }

    /** 将查到/更新的包裹立即同步进下方列表，无需手动下拉刷新 */
    private fun upsertIntoCurrentLists(item: ExpressItem) {
        val no = item.trackingNo ?: item.id
        val overrides = loadOverrides().keys + pickedMessageNumbers()
        val cleanWait = removeFromGroups(_ui.value.stations, no)
        val cleanTransit = removeFromGroups(_ui.value.inTransit, no)
        val cleanPicked = removeFromGroups(_ui.value.picked, no)
        val targetPicked = no in overrides ||
            item.status == ExpressStatus.PICKED ||
            item.status == ExpressStatus.TIMEOUT
        val finalItem = when {
            item.isClosed() -> item.withoutCode()
            targetPicked -> item.withoutCode(ExpressStatus.PICKED)
            item.pickupCode?.let(::isFakePickupCode) == true -> item.withoutCode()
            else -> item
        }
        _ui.value = when {
            targetPicked -> _ui.value.copy(
                stations = cleanWait,
                inTransit = cleanTransit,
                picked = addToGroups(cleanPicked, finalItem),
            )
            item.status == ExpressStatus.WAIT_PICKUP -> _ui.value.copy(
                stations = addToGroups(cleanWait, finalItem),
                inTransit = cleanTransit,
                picked = cleanPicked,
            )
            else -> _ui.value.copy(
                stations = cleanWait,
                inTransit = addToGroups(cleanTransit, finalItem),
                picked = cleanPicked,
            )
        }
        loadSmsPickups()
    }

    /** 手动标记「已取出」：单号 → 标记时间戳（prefs StringSet `no|ts`，按时间戳 LRU 保留 200 条） */
    private fun loadOverrides(): Map<String, Long> =
        store.read(KEY_PICKED_OVERRIDES).mapNotNull { s ->
            val i = s.lastIndexOf('|')
            if (i <= 0) return@mapNotNull null
            val ts = s.substring(i + 1).toLongOrNull() ?: return@mapNotNull null
            s.substring(0, i) to ts
        }.toMap()

    private fun saveOverrides(m: Map<String, Long>) {
        val entries = m.entries.sortedByDescending { it.value }.take(OVERRIDES_MAX)
        store.write(KEY_PICKED_OVERRIDES, entries.map { "${it.key}|${it.value}" }.toSet())
    }

    /** 只凭完整运单号联动短信和平台结果，无单号的条目只改自身状态。 */
    private fun recordPickup(no: String) {
        stopTracking(no)
        val overrides = loadOverrides()
        if (no !in overrides) saveOverrides(overrides + (no to System.currentTimeMillis()))
    }

    private fun stopTracking(no: String) {
        if (no !in _tracked.value) return
        _tracked.value = _tracked.value - no
        saveTracked(_tracked.value)
    }

    /** 搜索查到的单加入跟踪（已签收的不加） */
    private fun addTracked(no: String, plat: Platform) {
        if (_tracked.value[no] == plat) return
        val m = _tracked.value + (no to plat)
        _tracked.value = m
        saveTracked(m)
    }

    private fun loadTracked(): Map<String, Platform> =
        store.read(KEY_TRACKED).mapNotNull { entry ->
            val fields = entry.split('|')
            if (fields.size != 3) return@mapNotNull null
            val platform = Platform.entries.firstOrNull { it.name == fields[1] } ?: return@mapNotNull null
            val current = sessionRepo.credentials.value[platform] ?: return@mapNotNull null
            if (current.capturedAt != fields[2].toLongOrNull()) return@mapNotNull null
            fields.first() to platform
        }.toMap()

    private fun saveTracked(m: Map<String, Platform>) {
        store.write(KEY_TRACKED, m.mapNotNull { (no, platform) ->
            val owner = sessionRepo.credentials.value[platform] ?: return@mapNotNull null
            "$no|${platform.name}|${owner.capturedAt}"
        }.toSet())
    }

    /** 取件码来源渠道（互补查询命中时记录，`no|PLATFORM` StringSet），下次补码优先走该渠道 */
    private fun loadPickupChannels(): MutableMap<String, Platform> =
        store.read(KEY_PICKUP_CHANNELS).mapNotNull { s ->
            val i = s.lastIndexOf('|')
            if (i <= 0) return@mapNotNull null
            val plat = runCatching { Platform.valueOf(s.substring(i + 1)) }.getOrNull() ?: return@mapNotNull null
            s.substring(0, i) to plat
        }.toMap().toMutableMap()

    private fun savePickupChannels(m: Map<String, Platform>) {
        store.write(KEY_PICKUP_CHANNELS, m.map { "${it.key}|${it.value.name}" }.toSet())
    }

    /**
     * 从用户输入或整段复制的快递短信/物流文案中提取干净运单号：
     * 优先匹配主流前缀（SF/YT/JT/JD/ZTO/STO/YD/EMS/DB/KK/邮政等），避开 11 位 1 开头的手机号。
     */
    fun extractTrackingNo(raw: String): String {
        if (raw.length > 2000 || SmsCodeExtractor.verification.containsMatchIn(raw)) return ""
        return WaybillNumbers.extract(raw)
    }

    /**
     * 三层漏斗查件：
     * 0) 本地秒查：先匹配当前包裹列表与短信取件码，有真码直接毫秒展示；
     * 1) 全并行查：并发查询已登录的淘宝、拼多多，顺丰单再查顺丰，
     *    命中后立即写入跟踪并同步到下方列表；
     * 2) 智能尾号验证：未出码但属于顺丰单号时，弹出手机后 4 位验证卡。
     */
    fun lookupByTrackingNo(
        rawInput: String,
        onFinished: (extractedNo: String, found: Boolean) -> Unit = { _, _ -> },
    ) {
        searchJob?.cancel()
        val no = extractTrackingNo(rawInput)
        if (no.length < 6) {
            _ui.value = _ui.value.copy(
                searching = false,
                lastSearchedNo = null,
                searchResult = null,
                needSuffixFor = null,
                needSuffixPlatform = null,
                searchSuggestLogin = false,
                searchNotice = "未识别到有效运单号，请检查后重试",
            )
            onFinished(no, false)
            return
        }
        // 用户主动查询该单号时，自动解除之前的本地删除屏蔽
        unmarkDeleted(no)
        _ui.value = _ui.value.copy(
            lastSearchedNo = no,
            searchResult = null,
            searchNotice = null,
            needSuffixFor = null,
            needSuffixPlatform = null,
            searchSuggestLogin = false,
        )

        // ===== 第 0 层：本地包裹列表 + 短信取件码秒查 =====
        val localItem = (_ui.value.stations + _ui.value.inTransit + _ui.value.picked)
            .asSequence()
            .flatMap { it.items.asSequence() }
            .firstOrNull { (it.trackingNo ?: it.id).equals(no, ignoreCase = true) }
        if (localItem?.isClosed() == true || no in loadOverrides() ||
            _ui.value.smsPickups.any { it.trackingNo == no && it.id in _ui.value.smsPickedIds }) {
            _ui.value = _ui.value.copy(searching = false, searchNotice = "该包裹已签收或已过期")
            onFinished(no, true)
            return
        }
        val localRealCode = localItem?.pickupCode?.takeIf { it.isNotBlank() && !isFakePickupCode(it) }
        if (localItem != null && localRealCode != null) {
            val plat = localItem.pickupCodeSource ?: localItem.platform
            _ui.value = _ui.value.copy(
                searching = false,
                searchResult = PickupCode(no, plat, localRealCode),
                searchNotice = "已从本地列表命中（${localItem.station.ifBlank { platformLabel(plat) }}）",
            )
            onFinished(no, true)
            return
        }
        val localSms = _ui.value.smsPickups.firstOrNull { p ->
            p.id !in _ui.value.smsPickedIds && p.trackingNo.equals(no, ignoreCase = true)
        }
        if (localSms != null && localSms.code.isNotBlank()) {
            _ui.value = _ui.value.copy(
                searching = false,
                searchResult = PickupCode(no, Platform.TAOBAO, localSms.code),
                searchNotice = "已从本机识别（${localSms.station.ifBlank { localSms.carrier.ifBlank { "短信识别" } }}）",
            )
            onFinished(no, true)
            return
        }

        val creds = sessionRepo.credentials.value
        val isSf = WaybillNumbers.isSf(no)

        searchJob = viewModelScope.launch {
            _ui.value = _ui.value.copy(searching = true)
            try {
                val failures = linkedMapOf<Platform, String>()
                val checked = mutableListOf<String>()
                suspend fun <T> query(credential: Credential, fetch: suspend () -> T?): T? {
                    val platform = credential.platform
                    val label = platformLabel(platform)
                    return try {
                        val result = fetch()
                        currentCoroutineContext().ensureActive()
                        checked += label
                        result
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        currentCoroutineContext().ensureActive()
                        failures[platform] = when (e) {
                            is PlatformError.NeedRelogin -> {
                                sessionRepo.markChecked(credential, false)
                                "${label}登录失效，请重新登录"
                            }
                            is PlatformError.NeedActivate -> stationAuthorizationNotice(platform)
                            is PlatformError.RateLimited -> "${label}请求过于频繁，请稍后重试"
                            else -> "${label}查询失败，请稍后重试"
                        }
                        null
                    }
                }
                val unlogged = mutableListOf<String>()

                val sfCred = if (isSf) creds[Platform.SF] else null
                val campusSf = sfCred?.extra?.get("mimp") == "1"
                if (isSf && sfCred == null) unlogged += "顺丰"
                val tbCred = creds[Platform.TAOBAO]
                if (tbCred == null) unlogged += "淘宝"
                val pddCred = creds[Platform.PDD]
                if (pddCred == null) unlogged += "拼多多"

                var sfCode: PickupCode? = null
                var tbItem: ExpressItem? = null
                var tbCode: PickupCode? = null
                var pddCode: PickupCode? = null

                coroutineScope {
                    val sfDef = sfCred?.takeUnless { campusSf }?.let { c ->
                        async { query(c) { adapters.getValue(Platform.SF).fetchPickupCode(c, no) } }
                    }
                    val tbDef = tbCred?.let { c ->
                        async {
                            query(c) {
                                val adapter = adapters.getValue(Platform.TAOBAO)
                                if (adapter is com.fengkao.timetable.data.pickup.platform.taobao.TaobaoAdapter) {
                                    adapter.lookupWaybill(c, no)
                                } else {
                                    PickupCodes.match(adapter.fetchPickupCode(c, no), no, Platform.TAOBAO)?.let { code ->
                                        ExpressItem(no, Platform.TAOBAO, "菜鸟驿站", trackingNo = no, pickupCode = code.code)
                                    }
                                }
                            }
                        }
                    }
                    val pddDef = pddCred?.let { c ->
                        async { query(c) { adapters.getValue(Platform.PDD).fetchPickupCode(c, no) } }
                    }
                    sfCode = PickupCodes.match(sfDef?.await(), no, Platform.SF)
                    tbItem = tbDef?.await()?.takeIf { it.trackingNo.equals(no, ignoreCase = true) }
                    tbCode = tbItem?.takeIf { it.status == ExpressStatus.WAIT_PICKUP }?.pickupCode
                        ?.let { PickupCodes.match(PickupCode(no, Platform.TAOBAO, it), no, Platform.TAOBAO) }
                    pddCode = PickupCodes.match(pddDef?.await(), no, Platform.PDD)
                }

                currentCoroutineContext().ensureActive()
                val bestCode = if (tbItem?.isClosed() == true) null else sfCode ?: tbCode ?: pddCode

                if (bestCode != null) {
                    addTracked(no, bestCode.platform)
                    val fromTb = bestCode.platform == Platform.TAOBAO
                    val item = ExpressItem(
                        id = no,
                        platform = bestCode.platform,
                        station = when {
                            fromTb && !tbItem?.station.isNullOrBlank() -> tbItem.station
                            !localItem?.station.isNullOrBlank() -> localItem.station
                            else -> "跟踪单号"
                        },
                        stationAddress = (if (fromTb) tbItem?.stationAddress else null) ?: localItem?.stationAddress,
                        trackingNo = no,
                        pickupCode = bestCode.code,
                        pickupCodeSource = bestCode.platform,
                        summary = (if (fromTb) tbItem?.summary else null) ?: localItem?.summary,
                        status = ExpressStatus.WAIT_PICKUP,
                        arrivedAt = (if (fromTb) tbItem?.arrivedAt else null) ?: localItem?.arrivedAt,
                        fetchDeadline = localItem?.fetchDeadline,
                        raw = (if (fromTb) tbItem?.raw else null) ?: localItem?.raw,
                        imageUrl = (if (fromTb) tbItem?.imageUrl else null) ?: localItem?.imageUrl,
                    )
                    upsertIntoCurrentLists(item)
                    _ui.value = _ui.value.copy(
                        searching = false,
                        searchResult = bestCode,
                        searchNotice = "来自${platformLabel(bestCode.platform)} · 已加入下方列表",
                    )
                    onFinished(no, true)
                    return@launch
                }

                // 菜鸟/淘宝命中但暂未出码（如在站待取但码未公开或已签收）：写入列表并给出清晰提示
                if (tbItem != null) {
                    val tbHit = tbItem
                    if (tbHit.isClosed()) stopTracking(no) else addTracked(no, Platform.TAOBAO)
                    upsertIntoCurrentLists(tbHit)
                    val tbDesc = when (tbHit.status) {
                        ExpressStatus.PICKED -> "菜鸟/淘宝显示该包裹已签收（${tbHit.station}），已同步到列表"
                        ExpressStatus.TIMEOUT -> "菜鸟/淘宝显示该包裹已过期"
                        ExpressStatus.WAIT_PICKUP -> "菜鸟/淘宝显示已入库（${tbHit.station}）但接口未返回取件码，可打开菜鸟 App 查看"
                        else -> "菜鸟/淘宝显示运输中（${tbHit.station}），已加入跟踪"
                    }
                    _ui.value = _ui.value.copy(
                        searching = false,
                        searchNotice = tbDesc,
                    )
                    onFinished(no, tbHit.isClosed())
                    return@launch
                }

                // ===== 第 2 层：无取件码 → 顺丰引导尾号验证 =====
                if (sfCred != null && !campusSf && Platform.SF !in failures) {
                    _ui.value = _ui.value.copy(
                        searching = false,
                        needSuffixFor = no,
                        needSuffixPlatform = Platform.SF,
                        searchNotice = "顺丰列表未命中，可输入收件手机后 4 位验证查询",
                    )
                    onFinished(no, false)
                    return@launch
                }

                val messages = buildList {
                    if (checked.isNotEmpty()) add("${checked.distinct().joinToString("、")}未返回该单的取件码")
                    if (campusSf) add("顺丰校园账号仅提供待取列表，请在「待取件」中查看")
                    addAll(failures.values)
                    if (unlogged.isNotEmpty()) add("未登录：${unlogged.joinToString("、")}")
                }
                _ui.value = _ui.value.copy(
                    searching = false,
                    searchNotice = messages.joinToString("\n").ifBlank { "未查到取件码" },
                    searchSuggestLogin = unlogged.isNotEmpty() || failures.keys.any {
                        sessionRepo.loginStates.value[it]?.needRelogin == true
                    },
                )
                onFinished(no, false)
            } catch (e: Exception) {
                currentCoroutineContext().ensureActive()
                _ui.value = _ui.value.copy(searching = false, searchNotice = "查询失败，请稍后重试")
                onFinished(no, false)
            }
        }
    }

    /** 顺丰单号 + 手机后 4 位验证查询。 */
    fun lookupWithSuffix(suffix: String) {
        val no = _ui.value.needSuffixFor ?: return
        val s = suffix.trim()
        if (s.length != 4 || !s.all { it in '0'..'9' }) {
            _ui.value = _ui.value.copy(searchNotice = "请输入 4 位数字手机尾号")
            return
        }
        val plat = Platform.SF
        val cred = sessionRepo.credentials.value[plat] ?: run {
            _ui.value = _ui.value.copy(
                searchNotice = "请先在「校园服务账户 → 快递账号」登录${platformLabel(plat)}",
                searchSuggestLogin = true,
            )
            return
        }
        if (cred.extra["mimp"] == "1" || !WaybillNumbers.isSf(no)) {
            dismissSuffix()
            return
        }
        _ui.value = _ui.value.copy(searching = true, searchNotice = null, searchSuggestLogin = false)
        searchJob?.cancel()
        searchJob = viewModelScope.launch {
            try {
                val result = (adapters.getValue(Platform.SF) as com.fengkao.timetable.data.pickup.platform.sf.SfAdapter)
                    .fetchPickupCodeWithSuffix(cred, no, s)
                val code = PickupCodes.match(result, no, plat)
                currentCoroutineContext().ensureActive()
                if (code != null) {
                    addTracked(no, plat)
                    upsertIntoCurrentLists(
                        ExpressItem(
                            id = no,
                            platform = plat,
                            station = platformLabel(plat),
                            stationAddress = null,
                            trackingNo = no,
                            pickupCode = code.code,
                            pickupCodeSource = plat,
                            summary = null,
                            status = ExpressStatus.WAIT_PICKUP,
                            arrivedAt = null,
                            fetchDeadline = null,
                            raw = null,
                        ),
                    )
                }
                _ui.value = if (code != null) {
                    _ui.value.copy(
                        searching = false,
                        searchResult = code,
                        needSuffixFor = null,
                        needSuffixPlatform = null,
                        searchNotice = "来自${platformLabel(plat)} · 已加入下方列表",
                    )
                } else {
                    _ui.value.copy(
                        searching = false,
                        searchNotice = "未查到取件码，请核对尾号、运单号和取件状态",
                    )
                }
            } catch (e: Exception) {
                currentCoroutineContext().ensureActive()
                _ui.value = _ui.value.copy(searching = false, searchNotice = "查询失败，请稍后重试")
            }
        }
    }

    /** 收回尾号验证引导 */
    fun dismissSuffix() {
        searchJob?.cancel()
        _ui.value = _ui.value.copy(searching = false, needSuffixFor = null, needSuffixPlatform = null, searchNotice = null)
    }

    fun clearSearch() {
        searchJob?.cancel()
        _ui.value = _ui.value.copy(
            searching = false,
            lastSearchedNo = null,
            searchResult = null,
            searchNotice = null,
            needSuffixFor = null,
            needSuffixPlatform = null,
            searchSuggestLogin = false,
        )
    }

    private fun stationAuthorizationNotice(platform: Platform): String = if (platform == Platform.TAOBAO) {
        "菜鸟需要本人确认，请到「身份码 → 菜鸟」查看"
    } else "请在${platform.label}确认取件授权"

    private fun platformLabel(p: Platform) = when (p) {
        Platform.SF -> "顺丰"
        Platform.TAOBAO -> "淘宝"
        Platform.PDD -> "拼多多"
    }

    private companion object {
        const val MAX_PAGES = 3
        const val PAGE_SIZE = 10
        const val KEY_CROSS_LOOKUP = "cross_lookup"
        const val KEY_TRACKED = "tracked_nos"
        const val KEY_PICKUP_CHANNELS = "pickup_channels"
        const val KEY_PICKED_OVERRIDES = "picked_overrides"
        const val KEY_DELETED_NOS = "deleted_nos"

        /** 详情缓存 TTL：运输中 60s（轨迹会更新）；已签收/超时 24h（轨迹不再变化） */
        const val DETAIL_CACHE_TTL_TRANSIT = 60_000L
        const val DETAIL_CACHE_TTL_TERMINAL = 24 * 60 * 60 * 1000L

        /** 手动标记「已取出」与本地删除单号最多保留条数（LRU） */
        const val OVERRIDES_MAX = 200
        const val DELETED_MAX = 300

        /** 并行拉取的平台集合（顺序仅决定展示合并次序，不决定耗时） */
        val PACKAGE_PLATFORMS = setOf(Platform.SF, Platform.TAOBAO, Platform.PDD)
        val PLATFORM_ORDER = listOf(Platform.SF, Platform.TAOBAO, Platform.PDD)

        /** 无码待取件互补查询顺序：淘宝优先（multiOneSearch 轻量）、PDD 较重（54001 限频）靠后 */
        val FALLBACK_ORDER = listOf(Platform.TAOBAO, Platform.PDD, Platform.SF)
    }
}
