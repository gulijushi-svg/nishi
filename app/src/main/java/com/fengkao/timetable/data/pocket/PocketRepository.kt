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
    private var loaded: Boolean = false
    private var sessionGeneration: Long = 0L
    private var studentId: String = ""
    private var password: String = ""
    private var pendingSchool: PocketSchool? = null
    private var cachedSchool: PocketSchool? = null
    private var credentialInvalidated: Boolean = false

    private fun ensureLoaded() {
        synchronized(stateLock) {
            if (loaded) return
            loaded = true
            store.load()?.let { record ->
                _session.copyFrom(record.session)
                studentId = record.studentId
                password = record.password
                record.school?.let {
                    cachedSchool = it
                    applySchool(_session, it)
                }
            }
            credentialInvalidated = store.consumeCredentialInvalidated()
        }
    }

    val session: PocketSession
        get() {
            ensureLoaded()
            return synchronized(stateLock) { _session.snapshot() }
        }

    fun consumeCredentialInvalidated(): Boolean {
        ensureLoaded()
        return synchronized(stateLock) {
            credentialInvalidated.also { credentialInvalidated = false }
        }
    }

    fun loggedIn(): Boolean {
        ensureLoaded()
        return synchronized(stateLock) { _session.ready }
    }

    fun boundStudentId(): String {
        ensureLoaded()
        return synchronized(stateLock) { studentId }
    }

    fun webSession(): PocketWebSession {
        ensureLoaded()
        return synchronized(stateLock) {
            val sid = _session.goId.ifBlank { _session.schoolGoId }
            PocketWebSession(
                token = _session.lutToken,
                sid = sid,
                uid = _session.uid,
                oauthToken = _session.oauthToken,
                oauthSecret = _session.oauthSecret,
            )
        }
    }

    fun login(account: String, password: String): SmsChallenge? =
        loginInternal(account, password, expectedGeneration = null)

    private fun loginInternal(account: String, password: String, expectedGeneration: Long?): SmsChallenge? {
        if (demo) throw PocketException("演示模式不连接 PU 口袋")
        ensureLoaded()
        val id = account.trim()
        if (id.isBlank()) throw PocketException("请填写 PU 口袋账号")
        if (password.isBlank()) throw PocketException("请输入 PU 口袋密码")
        val school = resolveSchool()
        val candidate = PocketSession().also { applySchool(it, school) }
        val challenge = api.login(candidate, id, password)
        if (challenge != null) {
            synchronized(stateLock) {
                if (expectedGeneration == null || sessionGeneration == expectedGeneration) {
                    pendingSchool = school
                }
            }
            return challenge
        }
        if (!candidate.ready) throw PocketException("登录未完成，请重试")
        commitLogin(candidate, id, password, school, expectedGeneration)
        return null
    }

    fun loginSms(phone: String, code: String, username: String, sid: String, account: String, password: String) {
        if (demo) throw PocketException("演示模式不连接 PU 口袋")
        ensureLoaded()
        if (code.isBlank()) throw PocketException("请输入短信验证码")
        val school = synchronized(stateLock) { pendingSchool } ?: resolveSchool()
        val candidate = PocketSession().also { applySchool(it, school) }
        val id = account.trim()
        api.loginSms(candidate, phone, code, username, sid, id, password)
        if (!candidate.ready) throw PocketException("登录未完成，请重试")
        commitLogin(candidate, id, password, school, expectedGeneration = null)
    }

    fun sendVerifyCode(phone: String) {
        if (demo) throw PocketException("演示模式不连接 PU 口袋")
        if (phone.isBlank()) throw PocketException("没有可用于验证的手机号")
        api.sendVerifyCode(session, phone)
    }

    fun logout() {
        ensureLoaded()
        synchronized(stateLock) {
            sessionGeneration++
            _session.clear()
            studentId = ""
            password = ""
            pendingSchool = null
        }
        store.clear()
    }

    private fun logoutIfMatches(generation: Long) {
        var cleared = false
        synchronized(stateLock) {
            if (sessionGeneration == generation) {
                sessionGeneration++
                _session.clear()
                studentId = ""
                password = ""
                pendingSchool = null
                cleared = true
            }
        }
        if (cleared) store.clear()
    }

    fun <T> authed(block: (PocketSession) -> T): T {
        if (demo) throw PocketException("演示模式不连接 PU 口袋")
        ensureLoaded()
        val (gen, initial) = synchronized(stateLock) { sessionGeneration to _session.snapshot() }
        if (!initial.ready) throw PocketAuthException()
        return try {
            block(initial)
        } catch (expired: PocketAuthException) {
            val (refreshedGen, refreshed) = refreshIfNeeded(gen, initial.lutToken, expired)
            try {
                block(refreshed)
            } catch (again: PocketAuthException) {
                logoutIfMatches(refreshedGen)
                throw again
            }
        }
    }

    // A read can restore an expired session. A write must never be replayed automatically.
    private fun <T> writeOnce(block: (PocketSession) -> T): T {
        if (demo) throw PocketException("演示模式不连接 PU 口袋")
        ensureLoaded()
        val (gen, current) = synchronized(stateLock) { sessionGeneration to _session.snapshot() }
        if (!current.ready) throw PocketAuthException()
        return try {
            block(current)
        } catch (expired: PocketAuthException) {
            logoutIfMatches(gen)
            throw expired
        }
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

    private fun refreshIfNeeded(
        failedGeneration: Long,
        failedToken: String,
        expired: PocketAuthException,
    ): Pair<Long, PocketSession> {
        synchronized(reloginLock) {
            val (latestGen, latest, savedId, savedPassword) = synchronized(stateLock) {
                RefreshSnapshot(sessionGeneration, _session.snapshot(), studentId, password)
            }
            if (latestGen != failedGeneration) {
                if (latest.ready) return latestGen to latest
                throw expired
            }
            if (latest.ready && latest.lutToken != failedToken) {
                return latestGen to latest
            }
            if (savedId.isBlank() || savedPassword.isBlank()) {
                logoutIfMatches(failedGeneration)
                throw expired
            }
            try {
                if (loginInternal(savedId, savedPassword, expectedGeneration = failedGeneration) != null) {
                    logoutIfMatches(failedGeneration)
                    throw PocketAuthException()
                }
            } catch (_: PocketAuthException) {
                logoutIfMatches(failedGeneration)
                throw PocketAuthException()
            } catch (error: PocketException) {
                if (error.transient) throw error
                logoutIfMatches(failedGeneration)
                throw PocketAuthException()
            }
            return synchronized(stateLock) { sessionGeneration to _session.snapshot() }
        }
    }

    private fun resolveSchool(): PocketSchool {
        synchronized(stateLock) { cachedSchool?.let { return it } }
        val schools = api.schoolList()
        return (matchZhengzhouNormal(schools)
            ?: throw PocketException("学校列表里没有郑州师范学院，暂时无法登录")).also { school ->
            synchronized(stateLock) { cachedSchool = school }
        }
    }

    private fun applySchool(target: PocketSession, school: PocketSchool) {
        target.schoolName = PocketIdentity.SCHOOL_NAME
        target.schoolGoId = school.id
        target.schoolCode = school.code
    }

    private fun commitLogin(
        candidate: PocketSession,
        id: String,
        password: String,
        school: PocketSchool,
        expectedGeneration: Long?,
    ) {
        synchronized(stateLock) {
            if (expectedGeneration != null && sessionGeneration != expectedGeneration) {
                throw PocketAuthException()
            }
        }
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
            if (expectedGeneration != null && sessionGeneration != expectedGeneration) {
                throw PocketAuthException()
            }
            sessionGeneration++
            _session.copyFrom(candidate)
            studentId = id
            this.password = password
            pendingSchool = null
            cachedSchool = school
        }
    }

    private data class RefreshSnapshot(
        val generation: Long,
        val session: PocketSession,
        val studentId: String,
        val password: String,
    )
}
