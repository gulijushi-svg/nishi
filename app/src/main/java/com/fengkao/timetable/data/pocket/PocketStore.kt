package com.fengkao.timetable.data.pocket

import android.content.Context
import com.fengkao.timetable.data.local.Crypto
import org.json.JSONObject

data class PocketRecord(
    val session: PocketSession,
    val studentId: String,
    val password: String,
    val school: PocketSchool?,
)

interface PocketSessionStore {
    fun load(): PocketRecord?
    fun save(record: PocketRecord)
    fun clear()
}

/** PU 口袋登录态与密码，和教务、学习通、喝水、洗衣的凭据分开保存。 */
class PocketStore(context: Context) : PocketSessionStore {
    private val prefs = context.applicationContext.getSharedPreferences("pocket_account", Context.MODE_PRIVATE)

    override fun load(): PocketRecord? {
        val encrypted = prefs.getString(KEY_RECORD, null) ?: return null
        val json = runCatching { JSONObject(Crypto.decrypt(encrypted)) }.getOrNull() ?: return null
        val session = PocketSession().apply {
            lutToken = json.optString("lutToken")
            goId = json.optString("goId")
            oauthToken = json.optString("oauthToken")
            oauthSecret = json.optString("oauthSecret")
            uid = json.optString("uid")
            userName = json.optString("userName")
            realname = json.optString("realname")
            avatarUrl = json.optString("avatarUrl")
            schoolGoId = json.optString("schoolGoId")
            schoolCode = json.optString("schoolCode")
            schoolName = json.optString("schoolName").ifBlank { PocketIdentity.SCHOOL_NAME }
        }
        return PocketRecord(
            session,
            json.optString("studentId"),
            json.optString("password"),
            schoolOf(json.optString("schoolGoId"), json.optString("schoolCode")),
        )
    }

    override fun save(record: PocketRecord) {
        val json = JSONObject()
            .put("lutToken", record.session.lutToken)
            .put("goId", record.session.goId)
            .put("oauthToken", record.session.oauthToken)
            .put("oauthSecret", record.session.oauthSecret)
            .put("uid", record.session.uid)
            .put("userName", record.session.userName)
            .put("realname", record.session.realname)
            .put("avatarUrl", record.session.avatarUrl)
            .put("schoolGoId", record.session.schoolGoId)
            .put("schoolCode", record.session.schoolCode)
            .put("schoolName", record.session.schoolName)
            .put("studentId", record.studentId)
            .put("password", record.password)
        val encrypted = runCatching { Crypto.encrypt(json.toString()) }.getOrElse {
            throw PocketException("PU 口袋登录状态无法安全保存，请重试", transient = true)
        }
        if (!prefs.edit().putString(KEY_RECORD, encrypted).commit()) {
            throw PocketException("PU 口袋登录状态保存失败，请重试", transient = true)
        }
    }

    override fun clear() {
        prefs.edit().remove(KEY_RECORD).commit()
    }

    private fun schoolOf(id: String, code: String): PocketSchool? =
        id.takeIf { it.isNotBlank() }?.let { PocketSchool(it, PocketIdentity.SCHOOL_NAME, code) }

    private companion object {
        const val KEY_RECORD = "record_enc"
    }
}
