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
)

class PocketViewModel(application: Application) : AndroidViewModel(application) {
    private val repo = (application as TimetableApp).container.pocket
    private val _state = MutableStateFlow(
        PocketUiState(
            loggedIn = repo.loggedIn(),
            account = repo.boundStudentId(),
            realname = repo.session.realname,
            userName = repo.session.userName,
            schoolName = PocketIdentity.SCHOOL_NAME,
        ),
    )
    val state = _state.asStateFlow()
    private var loadJob: Job? = null
    private var actionJob: Job? = null
    private var calendarJob: Job? = null
    private var statsLoaded = false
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
        if (repo.loggedIn()) return
        if (academic.isBlank()) return
        _state.update { current ->
            if (current.account.isNotBlank()) current else current.copy(account = academic)
        }
    }

    fun login(account: String, password: String) {
        val id = account.trim()
        pendingAccount = id
        pendingPassword = password
        launch(action = true, block = { repo.login(id, password) }) { state, challenge ->
            if (challenge == null) {
                pendingPassword = ""
                state.copy(
                    needsSms = false,
                    account = repo.boundStudentId(),
                    realname = repo.session.realname,
                    userName = repo.session.userName,
                    message = null,
                )
            } else {
                smsUsername = challenge.username
                smsSid = challenge.sid
                state.copy(needsSms = true, smsPhone = challenge.phone, message = "该账号需要短信验证")
            }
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
            state.copy(
                needsSms = false,
                account = repo.boundStudentId(),
                realname = repo.session.realname,
                userName = repo.session.userName,
                message = null,
            )
        }
    }

    fun logout() {
        loadJob?.cancel()
        actionJob?.cancel()
        calendarJob?.cancel()
        repo.logout()
        pendingPassword = ""
        statsLoaded = false
        activityPage = 0
        listPage = 0
        tribePage = 0
        messagePage = 0
        _state.value = PocketUiState(schoolName = PocketIdentity.SCHOOL_NAME)
    }

    fun ensureActivities() {
        if (_state.value.activities.isNotEmpty()) return
        loadActivities(reset = true)
    }

    fun loadActivities(reset: Boolean) {
        if (reset) activityPage = 0
        val page = activityPage + 1
        val query = activityQuery
        val quiet = !reset && _state.value.activities.isNotEmpty()
        launch(quiet = quiet, block = { repo.activities(page, query) }) { state, result ->
            activityPage = page
            val items = if (reset) result.items else state.activities + result.items
            state.copy(activities = items, activitiesMore = hasMoreItems(items.size, result, result.items.size, 20))
        }
    }

    fun searchActivities(query: String) {
        activityQuery = query.trim()
        loadActivities(reset = true)
    }

    fun openActivity(id: Long) {
        val quiet = _state.value.detail?.id == id
        if (!quiet) {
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
                )
            }
        }
        launch(quiet = quiet, block = { repo.activity(id) }) { state, detail -> state.copy(detail = detail) }
    }

    fun loadNotices(id: Long, reset: Boolean) {
        if (reset) noticePage = 0
        val page = noticePage + 1
        launch(block = { repo.notices(id, page) }) { state, result ->
            noticePage = page
            val items = if (reset) result.items else state.notices + result.items
            state.copy(notices = items, noticesMore = hasMoreItems(items.size, result, result.items.size, 20))
        }
    }

    fun loadMembers(id: Long, reset: Boolean) {
        if (reset) memberPage = 0
        val page = memberPage + 1
        launch(block = { repo.members(id, page) }) { state, result ->
            memberPage = page
            val items = if (reset) result.items else state.members + result.items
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
    ) {
        launch(action = true, block = {
            val message = when (event) {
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
            message to repo.activity(id)
        }) { state, (message, detail) -> state.copy(detail = detail, message = message, error = false) }
    }

    fun loadTribes(reset: Boolean) {
        if (reset) tribePage = 0
        val page = tribePage + 1
        val query = tribeQuery
        launch(block = { repo.tribes(page, query) }) { state, result ->
            tribePage = page
            val items = if (reset) result.items else state.tribes + result.items
            state.copy(tribes = items, tribesMore = hasMoreItems(items.size, result, result.items.size, 20))
        }
    }

    fun searchTribes(query: String) {
        tribeQuery = query.trim()
        loadTribes(reset = true)
    }

    fun openTribe(id: Long) {
        launch(block = { repo.tribe(id) }) { state, detail -> state.copy(tribe = detail) }
    }

    fun joinTribe(id: Long) {
        launch(action = true, block = {
            repo.joinTribe(id)
            "已提交加入申请" to repo.tribe(id)
        }) { state, (message, detail) -> state.copy(tribe = detail, message = message, error = false) }
    }

    fun cancelTribe(id: Long) {
        launch(action = true, block = {
            repo.cancelTribe(id)
            "已取消申请" to repo.tribe(id)
        }) { state, (message, detail) -> state.copy(tribe = detail, message = message, error = false) }
    }

    fun exitTribe(id: Long) {
        launch(action = true, block = {
            repo.exitTribe(id)
            "已退出部落" to repo.tribe(id)
        }) { state, (message, detail) -> state.copy(tribe = detail, message = message, error = false) }
    }

    fun loadMessages(reset: Boolean) {
        if (reset) messagePage = 0
        val page = messagePage + 1
        launch(block = { repo.messages(page) }) { state, feed ->
            messagePage = page
            val items = if (reset) feed.items else state.messages + feed.items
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
        calendarJob?.cancel()
        calendarJob = viewModelScope.launch {
            _state.update { it.copy(monthLoading = true, monthKey = key, monthItems = emptyList(), error = false) }
            try {
                val items = withContext(Dispatchers.IO) { repo.monthActivities(year, month, mine) }
                if (_state.value.monthKey != key) return@launch
                _state.update { it.copy(monthLoading = false, monthItems = items) }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: PocketException) {
                if (_state.value.monthKey != key) return@launch
                _state.update {
                    it.copy(monthLoading = false, error = true, message = error.message ?: "日历加载失败")
                }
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
        if (reset || listKind != kind) {
            listPage = 0
            listKind = kind
        }
        val page = listPage + 1
        launch(block = { repo.myActivities(type, page) }) { state, result ->
            listPage = page
            val items = if (page == 1) result.items else state.listItems + result.items
            state.copy(
                listTitle = title,
                listItems = items,
                listMore = hasMoreItems(items.size, result, result.items.size, 20),
            )
        }
    }

    fun loadTodo(name: String, title: String, reset: Boolean = true) {
        val kind = "todo:$name"
        if (reset || listKind != kind) {
            listPage = 0
            listKind = kind
        }
        val page = listPage + 1
        launch(block = { repo.todo(name, page) }) { state, result ->
            listPage = page
            val items = if (page == 1) result.items else state.listItems + result.items
            state.copy(
                listTitle = title,
                listItems = items,
                listMore = hasMoreItems(items.size, result, result.items.size, 20),
            )
        }
    }

    fun loadCollects(reset: Boolean = true) {
        if (reset || listKind != "collects") {
            listPage = 0
            listKind = "collects"
        }
        val page = listPage + 1
        launch(block = { repo.collects(page) }) { state, result ->
            listPage = page
            val items = if (page == 1) result.items else state.listItems + result.items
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

    private fun <T> launch(
        action: Boolean = false,
        quiet: Boolean = false,
        block: () -> T,
        apply: (PocketUiState, T) -> PocketUiState,
    ) {
        if (action) actionJob?.cancel() else loadJob?.cancel()
        val job = viewModelScope.launch {
            _state.update {
                if (quiet) it.copy(error = false) else it.copy(busy = true, error = false, message = null)
            }
            try {
                val value = withContext(Dispatchers.IO) { block() }
                _state.update { apply(it, value).copy(busy = false, loggedIn = repo.loggedIn(), account = repo.boundStudentId()) }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: PocketException) {
                _state.update {
                    it.copy(
                        busy = false,
                        loggedIn = repo.loggedIn(),
                        account = repo.boundStudentId(),
                        error = true,
                        message = error.message ?: "PU 口袋暂时不可用",
                    )
                }
            }
        }
        if (action) actionJob = job else loadJob = job
    }
}
