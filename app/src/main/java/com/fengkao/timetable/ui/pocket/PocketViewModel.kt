package com.fengkao.timetable.ui.pocket

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.fengkao.timetable.TimetableApp
import com.fengkao.timetable.data.pocket.PocketActivity
import com.fengkao.timetable.data.pocket.PocketActivityDetail
import com.fengkao.timetable.data.pocket.PocketException
import com.fengkao.timetable.data.pocket.PocketIdentity
import com.fengkao.timetable.data.pocket.PocketMember
import com.fengkao.timetable.data.pocket.PocketMessage
import com.fengkao.timetable.data.pocket.PocketNotice
import com.fengkao.timetable.data.pocket.PocketSignRecord
import com.fengkao.timetable.data.pocket.PocketStats
import com.fengkao.timetable.data.pocket.PocketTribe
import com.fengkao.timetable.data.pocket.PocketTribeDetail
import com.fengkao.timetable.data.pocket.hasMoreItems
import com.fengkao.timetable.data.pocket.mergeUnique
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

data class PocketUiState(
    val loggedIn: Boolean = false,
    val busy: Boolean = false,
    val pendingWrites: Map<String, String> = emptyMap(),
    val account: String = "",
    val realname: String = "",
    val userName: String = "",
    val schoolName: String = PocketIdentity.SCHOOL_NAME,
    val message: String? = null,
    val error: Boolean = false,
    val needsSms: Boolean = false,
    val smsPhone: String = "",
    val activities: List<PocketActivity> = emptyList(),
    val activitiesMore: Boolean = false,
    val listTitle: String = "",
    val listItems: List<PocketActivity> = emptyList(),
    val listMore: Boolean = false,
    val tribes: List<PocketTribe> = emptyList(),
    val tribesMore: Boolean = false,
    val tribe: PocketTribeDetail? = null,
    val messages: List<PocketMessage> = emptyList(),
    val messagesMore: Boolean = false,
    val detail: PocketActivityDetail? = null,
    val notices: List<PocketNotice> = emptyList(),
    val noticesMore: Boolean = false,
    val members: List<PocketMember> = emptyList(),
    val membersMore: Boolean = false,
    val signRecord: PocketSignRecord? = null,
    val stats: PocketStats = PocketStats(),
    val monthKey: String = "",
    val monthItems: List<PocketActivity> = emptyList(),
    val monthLoading: Boolean = false,
    val scanEvents: List<PocketActivity> = emptyList(),
    val scanLoading: Boolean = false,
    val scanSubmitting: Boolean = false,
    val scanError: String? = null,
)

class PocketViewModel(application: Application) : AndroidViewModel(application) {
    private val repo = (application as TimetableApp).container.pocket
    private val initialSession = repo.session
    private val initialLoggedIn = repo.loggedIn()
    private val initialReloginNotice = if (!initialLoggedIn && repo.consumeCredentialInvalidated()) {
        "本机密钥变更，PU 口袋登录已失效，请重新登录"
    } else null
    private val _state = MutableStateFlow(
        PocketUiState(
            loggedIn = initialLoggedIn,
            account = repo.boundStudentId(),
            realname = initialSession.realname,
            userName = initialSession.userName,
            schoolName = PocketIdentity.SCHOOL_NAME,
            message = initialReloginNotice,
            error = initialReloginNotice != null,
        ),
    )
    val state = _state.asStateFlow()
    private var loadJob: Job? = null
    private var actionJob: Job? = null
    private var scanWriteJob: Job? = null
    private var pendingAction = false
    private var calendarJob: Job? = null
    private var monthRequestKey = ""
    private var scanJob: Job? = null
    private var statsLoaded = false
    private var suggestedAccount = ""
    private var pendingAccount = repo.boundStudentId()
    private var pendingPassword = ""
    private var smsUsername = ""
    private var smsSid = ""
    private var activityPage = 0
    private var activityQuery = ""
    private var listPage = 0
    private var listKind = ""
    private var tribePage = 0
    private var tribeQuery = ""
    private var messagePage = 0
    private var noticePage = 0
    private var memberPage = 0

    fun bindStudent(suggested: String) {
        val academic = suggested.trim()
        val previous = suggestedAccount
        suggestedAccount = academic
        if (repo.loggedIn()) return
        if (academic.isBlank()) return
        _state.update { current ->
            if (current.account.isBlank() || current.account == previous) {
                current.copy(account = academic)
            } else {
                current
            }
        }
    }

    fun login(account: String, password: String) {
        val id = account.trim()
        pendingAccount = id
        pendingPassword = password
        launch(action = true, block = { repo.login(id, password) }, onError = { pendingPassword = "" }) { state, challenge ->
            if (challenge == null) {
                pendingPassword = ""
                val active = repo.session
                state.copy(
                    needsSms = false,
                    account = repo.boundStudentId(),
                    realname = active.realname,
                    userName = active.userName,
                    message = null,
                    error = false,
                )
            } else {
                smsUsername = challenge.username
                smsSid = challenge.sid
                state.copy(
                    needsSms = true,
                    smsPhone = challenge.phone,
                    account = id,
                    message = "该账号需要短信验证",
                    error = false,
                )
            }
        }
    }

    fun cancelSms() {
        actionJob?.cancel()
        pendingPassword = ""
        smsUsername = ""
        smsSid = ""
        _state.update {
            it.copy(
                busy = false,
                needsSms = false,
                smsPhone = "",
                message = null,
                error = false,
            )
        }
    }

    fun sendCode() {
        val phone = _state.value.smsPhone
        launch(action = true, block = {
            repo.sendVerifyCode(phone)
            "验证码已发送"
        }) { state, message -> state.copy(message = message, error = false) }
    }

    fun submitSms(code: String) {
        val phone = _state.value.smsPhone
        launch(action = true, block = {
            repo.loginSms(phone, code, smsUsername, smsSid, pendingAccount, pendingPassword)
            pendingPassword = ""
        }) { state, _ ->
            val active = repo.session
            state.copy(
                needsSms = false,
                smsPhone = "",
                account = repo.boundStudentId(),
                realname = active.realname,
                userName = active.userName,
                message = null,
                error = false,
            )
        }
    }

    fun logout() {
        clearSessionState()
        viewModelScope.launch(Dispatchers.IO) {
            repo.logout()
            runCatching {
                android.webkit.CookieManager.getInstance().removeAllCookies(null)
                android.webkit.CookieManager.getInstance().flush()
            }
            withContext(Dispatchers.Main) {
                runCatching { android.webkit.WebStorage.getInstance().deleteAllData() }
            }
        }
    }

    fun syncSession() {
        if (_state.value.loggedIn && !repo.loggedIn()) clearSessionState()
    }

    private fun clearSessionState() {
        loadJob?.cancel()
        actionJob?.cancel()
        calendarJob?.cancel()
        monthRequestKey = ""
        scanJob?.cancel()
        scanWriteJob?.cancel()
        pendingAction = false
        pendingPassword = ""
        smsUsername = ""
        smsSid = ""
        statsLoaded = false
        activityPage = 0
        activityQuery = ""
        listPage = 0
        listKind = ""
        tribePage = 0
        tribeQuery = ""
        messagePage = 0
        noticePage = 0
        memberPage = 0
        _state.value = PocketUiState(
            account = suggestedAccount,
            schoolName = PocketIdentity.SCHOOL_NAME,
        )
    }

    fun ensureActivities() {
        if (_state.value.activities.isNotEmpty()) return
        loadActivities(reset = true)
    }

    fun loadActivities(reset: Boolean) {
        val page = if (reset) 1 else activityPage + 1
        val query = activityQuery
        val quiet = !reset && _state.value.activities.isNotEmpty()
        launch(quiet = quiet, block = { repo.activities(page, query) }) { state, result ->
            activityPage = page
            val items = if (reset) result.items.distinctBy { it.id } else mergeUnique(state.activities, result.items) { it.id }
            state.copy(activities = items, activitiesMore = hasMoreItems(items.size, result, result.items.size, 20))
        }
    }

    fun searchActivities(query: String) {
        activityQuery = query.trim()
        loadActivities(reset = true)
    }

    fun openActivity(id: Long, forceRefresh: Boolean = false) {
        val same = _state.value.detail?.id == id
        val quiet = same && !forceRefresh
        if (!same) {
            noticePage = 0
            memberPage = 0
            _state.update {
                it.copy(
                    detail = null,
                    notices = emptyList(),
                    noticesMore = false,
                    members = emptyList(),
                    membersMore = false,
                    signRecord = null,
                    message = null,
                    error = false,
                )
            }
        }
        launch(quiet = quiet, block = { repo.activity(id) }) { state, detail ->
            state.copy(detail = detail, pendingWrites = state.pendingWrites - "activity:$id")
        }
    }

    fun loadNotices(id: Long, reset: Boolean) {
        val page = if (reset) 1 else noticePage + 1
        launch(block = { repo.notices(id, page) }) { state, result ->
            noticePage = page
            val items = if (reset) result.items.distinctBy { it.id } else mergeUnique(state.notices, result.items) { it.id }
            state.copy(notices = items, noticesMore = hasMoreItems(items.size, result, result.items.size, 20))
        }
    }

    fun loadMembers(id: Long, reset: Boolean) {
        val page = if (reset) 1 else memberPage + 1
        launch(block = { repo.members(id, page) }) { state, result ->
            memberPage = page
            val items = if (reset) result.items.distinctBy { it.id } else mergeUnique(state.members, result.items) { it.id }
            state.copy(members = items, membersMore = hasMoreItems(items.size, result, result.items.size, 20))
        }
    }

    fun loadSignRecord(id: Long) {
        launch(block = { repo.signRecord(id) }) { state, record -> state.copy(signRecord = record) }
    }

    fun perform(
        id: Long,
        event: String,
        reason: String = "",
        address: String = "",
        star: Int = 5,
        content: String = "",
        onSuccess: (() -> Unit)? = null,
    ) {
        submitAndRefresh(
            key = "activity:$id",
            write = {
                when (event) {
                    "join" -> repo.joinActivity(id)
                    "cancel" -> repo.cancelActivity(id)
                    "cancel_apply" -> repo.cancelApply(id, reason)
                    "signIn", "signOut" -> {
                        val place = address.trim()
                        if (place.isBlank()) throw PocketException("请先获取或填写签到地点")
                        repo.sign(id, place, event == "signOut")
                    }
                    "evaluate" -> {
                        repo.evaluate(id, star, content)
                        "已提交评价"
                    }
                    "collect" -> {
                        repo.collect(id, true)
                        "已收藏"
                    }
                    "cancelCollect" -> {
                        repo.collect(id, false)
                        "已取消收藏"
                    }
                    else -> throw PocketException("暂不支持该操作")
                }
            },
            accepted = onSuccess,
            read = { repo.activity(id) },
        ) { state, detail ->
            if (state.detail?.id == id) state.copy(detail = detail) else state
        }
    }

    fun loadTribes(reset: Boolean) {
        val page = if (reset) 1 else tribePage + 1
        val query = tribeQuery
        val quiet = !reset && _state.value.tribes.isNotEmpty()
        launch(quiet = quiet, block = { repo.tribes(page, query) }) { state, result ->
            tribePage = page
            val items = if (reset) result.items.distinctBy { it.id } else mergeUnique(state.tribes, result.items) { it.id }
            state.copy(tribes = items, tribesMore = hasMoreItems(items.size, result, result.items.size, 20))
        }
    }

    fun searchTribes(query: String) {
        tribeQuery = query.trim()
        loadTribes(reset = true)
    }

    fun openTribe(id: Long) {
        if (_state.value.tribe?.id != id) {
            _state.update { it.copy(tribe = null, message = null, error = false) }
        }
        launch(block = { repo.tribe(id) }) { state, detail ->
            state.copy(tribe = detail, pendingWrites = state.pendingWrites - "tribe:$id")
        }
    }

    fun joinTribe(id: Long) = changeTribe(id) { repo.joinTribe(id); "已提交加入申请" }

    fun cancelTribe(id: Long) = changeTribe(id) { repo.cancelTribe(id); "已取消申请" }

    fun exitTribe(id: Long) = changeTribe(id) { repo.exitTribe(id); "已退出部落" }

    private fun changeTribe(id: Long, write: () -> String) {
        submitAndRefresh("tribe:$id", write, read = { repo.tribe(id) }) { state, detail ->
            if (state.tribe?.id == id) state.copy(tribe = detail) else state
        }
    }

    fun loadMessages(reset: Boolean) {
        val page = if (reset) 1 else messagePage + 1
        val quiet = !reset && _state.value.messages.isNotEmpty()
        launch(quiet = quiet, block = { repo.messages(page) }) { state, feed ->
            messagePage = page
            val items = if (reset) feed.items.distinctBy { it.key } else mergeUnique(state.messages, feed.items) { it.key }
            state.copy(messages = items, messagesMore = feed.more)
        }
    }

    fun ensureStats() {
        if (statsLoaded) return
        loadStats()
    }

    fun loadStats() {
        launch(quiet = statsLoaded, block = { repo.stats() }) { state, stats ->
            statsLoaded = true
            state.copy(stats = stats)
        }
    }

    fun loadMonth(year: Int, month: Int, mine: Boolean, force: Boolean = false) {
        val key = "$year-$month-${if (mine) 1 else 0}"
        if (!force && _state.value.monthKey == key && !_state.value.monthLoading) return
        monthRequestKey = key
        calendarJob?.cancel()
        calendarJob = viewModelScope.launch {
            _state.update { it.copy(monthLoading = true, monthItems = if (it.monthKey == key) it.monthItems else emptyList(), error = false, message = null) }
            try {
                val items = withContext(Dispatchers.IO) { repo.monthActivities(year, month, mine) }.distinctBy { it.id }
                if (monthRequestKey != key) return@launch
                _state.update { it.copy(monthLoading = false, monthKey = key, monthItems = items, loggedIn = repo.loggedIn()) }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: PocketException) {
                if (monthRequestKey != key) return@launch
                val stillLoggedIn = repo.loggedIn()
                _state.update {
                    it.copy(
                        monthLoading = false,
                        loggedIn = stillLoggedIn,
                        account = if (stillLoggedIn) repo.boundStudentId() else suggestedAccount.ifBlank { it.account },
                        error = true,
                        message = error.message ?: "日历加载失败",
                    )
                }
            }
        }
    }

    fun loadCanSign() {
        scanJob?.cancel()
        scanJob = viewModelScope.launch {
            _state.update { it.copy(scanLoading = true, scanError = null) }
            try {
                val events = withContext(Dispatchers.IO) { repo.canSign() }.distinctBy { it.id }
                _state.update { it.copy(scanLoading = false, scanEvents = events, loggedIn = repo.loggedIn()) }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: PocketException) {
                val stillLoggedIn = repo.loggedIn()
                _state.update {
                    it.copy(
                        scanLoading = false,
                        loggedIn = stillLoggedIn,
                        account = if (stillLoggedIn) repo.boundStudentId() else suggestedAccount.ifBlank { it.account },
                        scanError = error.message ?: "可代签活动加载失败",
                    )
                }
            }
        }
    }

    fun submitScanSign(
        activityId: Long,
        uid: String,
        signOut: Boolean,
        onResult: (ok: Boolean, message: String) -> Unit,
    ) {
        if (_state.value.scanSubmitting || scanWriteJob?.isActive == true || pendingAction) return
        scanWriteJob = viewModelScope.launch {
            val self = kotlin.coroutines.coroutineContext[Job]
            _state.update { it.copy(scanSubmitting = true) }
            try {
                val msg = withContext(Dispatchers.IO) { repo.scanSign(activityId, uid, signOut) }
                _state.update { it.copy(loggedIn = repo.loggedIn()) }
                onResult(true, msg)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: PocketException) {
                val stillLoggedIn = repo.loggedIn()
                _state.update {
                    it.copy(
                        loggedIn = stillLoggedIn,
                        account = if (stillLoggedIn) repo.boundStudentId() else suggestedAccount.ifBlank { it.account },
                    )
                }
                onResult(false, if (error.transient) "签到结果未确认，请先核对签到记录，勿重复提交" else "请核对签到状态或重新登录")
            } catch (_: Exception) {
                onResult(false, "签到结果未确认，请先核对签到记录，勿重复提交")
            } finally {
                if (scanWriteJob === self) _state.update { it.copy(scanSubmitting = false) }
            }
        }
    }

    fun ensureTribes() {
        if (_state.value.tribes.isNotEmpty()) return
        loadTribes(reset = true)
    }

    fun ensureMessages() {
        if (_state.value.messages.isNotEmpty()) return
        loadMessages(reset = true)
    }

    fun ensureMyActivities(type: Int, title: String) {
        if (listKind == "mine:$type" && _state.value.listItems.isNotEmpty()) return
        loadMyActivities(type, title, reset = true)
    }

    fun ensureTodo(name: String, title: String) {
        if (listKind == "todo:$name" && _state.value.listItems.isNotEmpty()) return
        loadTodo(name, title, reset = true)
    }

    fun ensureCollects() {
        if (listKind == "collects" && _state.value.listItems.isNotEmpty()) return
        loadCollects(reset = true)
    }

    fun loadMyActivities(type: Int, title: String, reset: Boolean = true) {
        val kind = "mine:$type"
        val switched = reset || listKind != kind
        val page = if (switched) 1 else listPage + 1
        if (switched && listKind != kind) {
            _state.update { it.copy(listTitle = title, listItems = emptyList(), listMore = false) }
        }
        launch(quiet = !switched, block = { repo.myActivities(type, page) }) { state, result ->
            listKind = kind
            listPage = page
            val items = if (page == 1) result.items.distinctBy { it.id } else mergeUnique(state.listItems, result.items) { it.id }
            state.copy(
                listTitle = title,
                listItems = items,
                listMore = hasMoreItems(items.size, result, result.items.size, 20),
            )
        }
    }

    fun loadTodo(name: String, title: String, reset: Boolean = true) {
        val kind = "todo:$name"
        val switched = reset || listKind != kind
        val page = if (switched) 1 else listPage + 1
        if (switched && listKind != kind) {
            _state.update { it.copy(listTitle = title, listItems = emptyList(), listMore = false) }
        }
        launch(quiet = !switched, block = { repo.todo(name, page) }) { state, result ->
            listKind = kind
            listPage = page
            val items = if (page == 1) result.items.distinctBy { it.id } else mergeUnique(state.listItems, result.items) { it.id }
            state.copy(
                listTitle = title,
                listItems = items,
                listMore = hasMoreItems(items.size, result, result.items.size, 20),
            )
        }
    }

    fun loadCollects(reset: Boolean = true) {
        val switched = reset || listKind != "collects"
        val page = if (switched) 1 else listPage + 1
        if (switched && listKind != "collects") {
            _state.update { it.copy(listTitle = "我的收藏", listItems = emptyList(), listMore = false) }
        }
        launch(quiet = !switched, block = { repo.collects(page) }) { state, result ->
            listKind = "collects"
            listPage = page
            val items = if (page == 1) result.items.distinctBy { it.id } else mergeUnique(state.listItems, result.items) { it.id }
            state.copy(
                listTitle = "我的收藏",
                listItems = items,
                listMore = hasMoreItems(items.size, result, result.items.size, 20),
            )
        }
    }

    fun dismissMessage() {
        _state.update { it.copy(message = null, error = false) }
    }

    fun dismissScanError() {
        _state.update { it.copy(scanError = null) }
    }

    private fun <T : Any> submitAndRefresh(
        key: String,
        write: () -> String,
        accepted: (() -> Unit)? = null,
        read: () -> T,
        update: (PocketUiState, T) -> PocketUiState,
    ) {
        if (pendingAction || actionJob?.isActive == true || scanWriteJob?.isActive == true ||
            key in _state.value.pendingWrites) return
        loadJob?.cancel()
        pendingAction = true
        _state.update { it.copy(busy = true, error = false, message = null) }
        actionJob = viewModelScope.launch {
            val self = kotlin.coroutines.coroutineContext[Job]
            try {
                val result = submitPocketWrite(
                    write = { withContext(Dispatchers.IO) { write() } },
                    accepted = { receipt ->
                        _state.update { it.copy(message = receipt, pendingWrites = it.pendingWrites + (key to receipt)) }
                        accepted?.invoke()
                    },
                    read = { withContext(Dispatchers.IO) { read() } },
                )
                _state.update { state ->
                    if (result.detail == null) {
                        state.copy(message = result.message, error = false, loggedIn = repo.loggedIn(),
                            pendingWrites = state.pendingWrites + (key to result.message))
                    } else {
                        update(state, result.detail).copy(message = result.message, error = false,
                            loggedIn = repo.loggedIn(), pendingWrites = state.pendingWrites - key)
                    }
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                val uncertain = error !is PocketException || error.transient
                val hint = if (uncertain) "提交结果未确认，请先刷新核对，勿重复提交"
                    else if (error is com.fengkao.timetable.data.pocket.PocketAuthException) "登录已过期，请先刷新核对"
                    else "提交未完成，请核对活动要求和当前状态"
                _state.update {
                    val receipt = it.pendingWrites[key]
                    it.copy(message = receipt ?: hint, error = receipt == null, loggedIn = repo.loggedIn(),
                        pendingWrites = if (uncertain && receipt == null) it.pendingWrites + (key to hint) else it.pendingWrites)
                }
            } finally {
                if (actionJob === self) {
                    pendingAction = false
                    _state.update { it.copy(busy = false) }
                }
            }
        }
    }

    private fun <T> launch(
        action: Boolean = false,
        quiet: Boolean = false,
        block: () -> T,
        onError: (() -> Unit)? = null,
        onDone: (() -> Unit)? = null,
        apply: (PocketUiState, T) -> PocketUiState,
    ) {
        if (pendingAction || (action && actionJob?.isActive == true)) return
        if (!action) loadJob?.cancel()
        val job = viewModelScope.launch {
            _state.update {
                if (quiet) it.copy(busy = false, error = false) else it.copy(busy = true, error = false, message = null)
            }
            try {
                val value = withContext(Dispatchers.IO) { block() }
                val loggedIn = repo.loggedIn()
                _state.update { current ->
                    val next = apply(current, value)
                    next.copy(
                        busy = false,
                        loggedIn = loggedIn,
                        account = if (loggedIn) repo.boundStudentId() else next.account,
                    )
                }
                onDone?.invoke()
            } catch (cancelled: CancellationException) {
                val self = kotlin.coroutines.coroutineContext[Job]
                if (!pendingAction && (if (action) actionJob else loadJob) === self) {
                    _state.update { it.copy(busy = false) }
                }
                throw cancelled
            } catch (error: PocketException) {
                onError?.invoke()
                val loggedIn = repo.loggedIn()
                _state.update { current ->
                    current.copy(
                        busy = false,
                        loggedIn = loggedIn,
                        account = if (loggedIn) repo.boundStudentId() else current.account.ifBlank { suggestedAccount },
                        error = true,
                        message = error.message ?: "PU 口袋暂时不可用",
                    )
                }
            } catch (error: Exception) {
                onError?.invoke()
                val loggedIn = repo.loggedIn()
                _state.update { current ->
                    current.copy(
                        busy = false,
                        loggedIn = loggedIn,
                        account = if (loggedIn) repo.boundStudentId() else current.account.ifBlank { suggestedAccount },
                        error = true,
                        message = error.message ?: "操作失败，请重试",
                    )
                }
            }
        }
        if (action) actionJob = job else loadJob = job
    }
}

internal data class PocketWriteResult<T>(val message: String, val detail: T?)

internal suspend fun <T : Any> submitPocketWrite(
    write: suspend () -> String,
    accepted: (String) -> Unit,
    read: suspend () -> T,
): PocketWriteResult<T> {
    val receipt = write()
    accepted(receipt)
    return try {
        PocketWriteResult(receipt, read())
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (_: Exception) {
        PocketWriteResult("$receipt，详情刷新失败，请仅刷新核对", null)
    }
}
