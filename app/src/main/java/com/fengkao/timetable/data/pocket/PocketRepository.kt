package com.fengkao.timetable.data.pocket

/**
 * 把 PU 口袋账号和固定学校交给 PU 口袋接口，并保证会话读写线程安全与单飞静默重登。
 * 学校固定为郑州师范学院；账号默认预填教务学号，允许用户改为实际 PU 口袋账号。
 */
class PocketRepository(
    private val api: PocketApi,
    private val store: PocketSessionStore,
    private val demo: Boolean = false,
) {
    private val stateLock = Any()
    private val reloginLock = Any()
    private val _session = PocketSession()
    private var studentId: String = ""
    private var password: String = ""
    private var pendingSchool: PocketSchool? = null
    private var credentialInvalidated: Boolean = false

    val session: PocketSession
        get() = synchronized(stateLock) { _session.snapshot() }

    init {
        store.load()?.let { record ->
            synchronized(stateLock) {
                _session.copyFrom(record.session)
                studentId = record.studentId
                password = record.password
                record.school?.let { applySchool(_session, it) }
            }
        }
        credentialInvalidated = store.consumeCredentialInvalidated()
    }

    fun consumeCredentialInvalidated(): Boolean = synchronized(stateLock) {
        credentialInvalidated.also { credentialInvalidated = false }
    }

    fun loggedIn(): Boolean = synchronized(stateLock) { _session.ready }

    fun boundStudentId(): String = synchronized(stateLock) { studentId }

    fun webSession(): PocketWebSession = synchronized(stateLock) {
        val sid = _session.goId.ifBlank { _session.schoolGoId }
        PocketWebSession(
            token = _session.lutToken,
            sid = sid,
            uid = _session.uid,
            oauthToken = _session.oauthToken,
            oauthSecret = _session.oauthSecret,
        )
    }

    fun login(account: String, password: String): SmsChallenge? {
        if (demo) throw PocketException("演示模式不连接 PU 口袋")
        val id = account.trim()
        if (id.isBlank()) throw PocketException("请填写 PU 口袋账号")
        if (password.isBlank()) throw PocketException("请输入 PU 口袋密码")
        val school = resolveSchool()
        val candidate = PocketSession().also { applySchool(it, school) }
        val challenge = api.login(candidate, id, password)
        if (challenge != null) {
            synchronized(stateLock) { pendingSchool = school }
            return challenge
        }
        if (!candidate.ready) throw PocketException("登录未完成，请重试")
        commitLogin(candidate, id, password, school)
        return null
    }

    fun loginSms(phone: String, code: String, username: String, sid: String, account: String, password: String) {
        if (demo) throw PocketException("演示模式不连接 PU 口袋")
        if (code.isBlank()) throw PocketException("请输入短信验证码")
        val school = synchronized(stateLock) { pendingSchool } ?: resolveSchool()
        val candidate = PocketSession().also { applySchool(it, school) }
        val id = account.trim()
        api.loginSms(candidate, phone, code, username, sid, id, password)
        if (!candidate.ready) throw PocketException("登录未完成，请重试")
        commitLogin(candidate, id, password, school)
    }

    fun sendVerifyCode(phone: String) {
        if (demo) throw PocketException("演示模式不连接 PU 口袋")
        if (phone.isBlank()) throw PocketException("没有可用于验证的手机号")
        api.sendVerifyCode(session, phone)
    }

    fun logout() {
        synchronized(stateLock) {
            _session.clear()
            studentId = ""
            password = ""
            pendingSchool = null
        }
        store.clear()
    }

    fun <T> authed(block: (PocketSession) -> T): T {
        if (demo) throw PocketException("演示模式不连接 PU 口袋")
        val initial = session
        if (!initial.ready) throw PocketAuthException()
        return try {
            block(initial)
        } catch (expired: PocketAuthException) {
            val refreshed = refreshIfNeeded(initial.lutToken, expired)
            try {
                block(refreshed)
            } catch (again: PocketAuthException) {
                logout()
                throw again
            }
        }
    }

    // A read can restore an expired session. A write must never be replayed automatically.
    private fun <T> writeOnce(block: (PocketSession) -> T): T {
        if (demo) throw PocketException("演示模式不连接 PU 口袋")
        val current = session
        if (!current.ready) throw PocketAuthException()
        return block(current)
    }

    fun activities(page: Int, title: String) = authed { api.activities(it, page, 20, title) }

    fun monthActivities(year: Int, month: Int, mine: Boolean): List<PocketActivity> {
        val (start, end) = monthEpochRange(year, month)
        return authed { api.activities(it, 1, 100, "", start, end, if (mine) 1 else 0).items }
    }

    fun canSign(): List<PocketActivity> {
        if (demo) return emptyList()
        return authed { api.canSign(it) }
    }

    fun scanSign(activityId: Long, mid: String, signOut: Boolean): String =
        writeOnce { api.scanSign(it, activityId, mid, signOut) }

    fun myActivities(type: Int, page: Int) = authed { api.myActivities(it, type, page) }
    fun activity(id: Long) = authed { api.activity(it, id) }
    fun notices(id: Long, page: Int) = authed { api.notices(it, id, page) }
    fun members(id: Long, page: Int) = authed { api.members(it, id, page) }
    fun signRecord(id: Long) = authed { api.signRecord(it, id) }
    fun joinActivity(id: Long) = writeOnce { api.joinActivity(it, id) }
    fun cancelActivity(id: Long) = writeOnce { api.cancelActivity(it, id) }
    fun cancelApply(id: Long, reason: String) = writeOnce { api.cancelApply(it, id, reason) }
    fun sign(id: Long, address: String, signOut: Boolean) = writeOnce { api.signGps(it, id, address, signOut) }
    fun evaluate(id: Long, star: Int, content: String) = writeOnce { api.evaluate(it, id, star, content) }
    fun collect(id: Long, add: Boolean) = writeOnce { api.collect(it, id, add) }
    fun collects(page: Int) = authed { api.collects(it, page) }
    fun tribes(page: Int, title: String) = authed { api.tribes(it, page, 20, title) }
    fun tribe(id: Long) = authed { api.tribe(it, id) }
    fun joinTribe(id: Long) = writeOnce { api.joinTribe(it, id) }
    fun cancelTribe(id: Long) = writeOnce { api.cancelTribe(it, id) }
    fun exitTribe(id: Long) = writeOnce { api.exitTribe(it, id) }
    fun messages(page: Int) = authed { api.messages(it, page) }
    fun stats() = authed { api.stats(it) }
    fun todo(name: String, page: Int) = authed { api.todo(it, name, page) }

    private fun refreshIfNeeded(failedToken: String, expired: PocketAuthException): PocketSession {
        synchronized(reloginLock) {
            val latest = session
            if (latest.ready && latest.lutToken != failedToken) {
                return latest
            }
            val (savedId, savedPassword) = synchronized(stateLock) { studentId to password }
            if (savedId.isBlank() || savedPassword.isBlank()) {
                logout()
                throw expired
            }
            try {
                if (login(savedId, savedPassword) != null) {
                    logout()
                    throw PocketAuthException()
                }
            } catch (error: PocketAuthException) {
                logout()
                throw PocketAuthException()
            } catch (error: PocketException) {
                if (error.transient) throw error
                logout()
                throw PocketAuthException()
            }
            return session
        }
    }

    private fun resolveSchool(): PocketSchool {
        val schools = api.schoolList()
        return matchZhengzhouNormal(schools)
            ?: throw PocketException("学校列表里没有郑州师范学院，暂时无法登录")
    }

    private fun applySchool(target: PocketSession, school: PocketSchool) {
        target.schoolName = PocketIdentity.SCHOOL_NAME
        target.schoolGoId = school.id
        target.schoolCode = school.code
    }

    private fun commitLogin(candidate: PocketSession, id: String, password: String, school: PocketSchool) {
        val record = PocketRecord(
            session = candidate.snapshot(),
            studentId = id,
            password = password,
            school = school.takeIf { it.id.isNotBlank() }?.let {
                PocketSchool(it.id, PocketIdentity.SCHOOL_NAME, candidate.schoolCode)
            },
        )
        store.save(record)
        synchronized(stateLock) {
            _session.copyFrom(candidate)
            studentId = id
            this.password = password
            pendingSchool = null
        }
    }
}
