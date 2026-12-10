package com.fengkao.timetable.data.pocket

/**
 * 把教务学号和固定学校交给 PU 口袋接口。
 * 学校只认郑州师范学院；账号用教务学号，调用方只提供密码。
 */
class PocketRepository(
    private val api: PocketApi,
    private val store: PocketSessionStore,
    private val demo: Boolean = false,
) {
    val session: PocketSession = PocketSession()
    private var studentId: String = ""
    private var password: String = ""

    init {
        store.load()?.let { record ->
            session.copyFrom(record.session)
            studentId = record.studentId
            password = record.password
            record.school?.let { applySchool(it) }
        }
    }

    fun loggedIn(): Boolean = session.ready

    fun boundStudentId(): String = studentId

    fun login(account: String, password: String): SmsChallenge? {
        if (demo) throw PocketException("演示模式不连接 PU 口袋")
        val id = account.trim()
        if (id.isBlank()) throw PocketException("请填写 PU 口袋账号")
        if (password.isBlank()) throw PocketException("请输入 PU 口袋密码")
        val school = resolveSchool()
        applySchool(school)
        val challenge = api.login(session, id, password)
        if (challenge != null) return challenge
        if (!session.ready) throw PocketException("登录未完成，请重试")
        this.studentId = id
        this.password = password
        persist()
        return null
    }

    fun loginSms(phone: String, code: String, username: String, sid: String, account: String, password: String) {
        if (demo) throw PocketException("演示模式不连接 PU 口袋")
        if (code.isBlank()) throw PocketException("请输入短信验证码")
        api.loginSms(session, phone, code, username, sid)
        if (!session.ready) throw PocketException("登录未完成，请重试")
        studentId = account.trim()
        this.password = password
        persist()
    }

    fun sendVerifyCode(phone: String) {
        if (phone.isBlank()) throw PocketException("没有可用于验证的手机号")
        api.sendVerifyCode(session, phone)
    }

    fun logout() {
        session.clear()
        studentId = ""
        password = ""
        store.clear()
    }

    fun <T> authed(block: () -> T): T {
        if (!session.ready) throw PocketAuthException()
        return try {
            block()
        } catch (expired: PocketAuthException) {
            if (studentId.isBlank() || password.isBlank()) {
                logout()
                throw expired
            }
            try {
                if (login(studentId, password) != null) {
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
            try {
                block()
            } catch (again: PocketAuthException) {
                logout()
                throw again
            }
        }
    }

    fun activities(page: Int, title: String) = authed { api.activities(session, page, 20, title) }

    fun monthActivities(year: Int, month: Int, mine: Boolean): List<PocketActivity> {
        if (demo) throw PocketException("演示模式不连接 PU 口袋")
        val (start, end) = monthEpochRange(year, month)
        return authed { api.activities(session, 1, 100, "", start, end, if (mine) 1 else 0).items }
    }

    fun canSign(): List<PocketActivity> {
        if (demo) return emptyList()
        return authed { api.canSign(session) }
    }

    fun scanSign(activityId: Long, mid: String, signOut: Boolean): String {
        if (demo) throw PocketException("演示模式不连接 PU 口袋")
        return authed { api.scanSign(session, activityId, mid, signOut) }
    }
    fun myActivities(type: Int, page: Int) = authed { api.myActivities(session, type, page) }
    fun activity(id: Long) = authed { api.activity(session, id) }
    fun notices(id: Long, page: Int) = authed { api.notices(session, id, page) }
    fun members(id: Long, page: Int) = authed { api.members(session, id, page) }
    fun signRecord(id: Long) = authed { api.signRecord(session, id) }
    fun joinActivity(id: Long) = authed { api.joinActivity(session, id) }
    fun cancelActivity(id: Long) = authed { api.cancelActivity(session, id) }
    fun cancelApply(id: Long, reason: String) = authed { api.cancelApply(session, id, reason) }
    fun sign(id: Long, address: String, signOut: Boolean) = authed { api.signGps(session, id, address, signOut) }
    fun evaluate(id: Long, star: Int, content: String) = authed { api.evaluate(session, id, star, content) }
    fun collect(id: Long, add: Boolean) = authed { api.collect(session, id, add) }
    fun collects(page: Int) = authed { api.collects(session, page) }
    fun tribes(page: Int, title: String) = authed { api.tribes(session, page, 20, title) }
    fun tribe(id: Long) = authed { api.tribe(session, id) }
    fun joinTribe(id: Long) = authed { api.joinTribe(session, id) }
    fun cancelTribe(id: Long) = authed { api.cancelTribe(session, id) }
    fun exitTribe(id: Long) = authed { api.exitTribe(session, id) }
    fun messages(page: Int) = authed { api.messages(session, page) }
    fun stats() = authed { api.stats(session) }
    fun todo(name: String, page: Int) = authed { api.todo(session, name, page) }

    private fun resolveSchool(): PocketSchool {
        val schools = api.schoolList()
        return matchZhengzhouNormal(schools)
            ?: throw PocketException("学校列表里没有郑州师范学院，暂时无法登录")
    }

    private fun applySchool(school: PocketSchool) {
        session.schoolName = PocketIdentity.SCHOOL_NAME
        session.schoolGoId = school.id
        session.schoolCode = school.code
    }

    private fun persist() {
        store.save(PocketRecord(
            session = session,
            studentId = studentId,
            password = password,
            school = session.schoolGoId.takeIf { it.isNotBlank() }?.let {
                PocketSchool(it, PocketIdentity.SCHOOL_NAME, session.schoolCode)
            },
        ))
    }
}
