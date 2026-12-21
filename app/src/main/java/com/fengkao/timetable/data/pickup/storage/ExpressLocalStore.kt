package com.fengkao.timetable.data.pickup.storage

import android.content.Context
import com.fengkao.timetable.data.pickup.sms.SmsCodeExtractor
import com.fengkao.timetable.data.pickup.sms.SmsCodeExtractor.SmsPickup

/** 平台账号的跟踪记录与本机短信分开保存；扫描短信不依赖平台凭据。 */
interface ExpressLocalStore {
    fun read(key: String): Set<String>
    fun write(key: String, values: Set<String>)
    fun messages(): List<SmsPickup>
    fun pickedIds(): Set<String>
    suspend fun scan(): Result<Int>?
    fun add(item: SmsPickup): Boolean
    fun markPicked(id: String)
    fun delete(id: String)
}

class DeviceExpressStore(private val context: Context) : ExpressLocalStore {
    private val prefs = context.getSharedPreferences("express_tracked", Context.MODE_PRIVATE)
    override fun read(key: String): Set<String> = prefs.getStringSet(key, emptySet()).orEmpty()
    override fun write(key: String, values: Set<String>) {
        prefs.edit().putStringSet(key, values).apply()
    }
    override fun messages() = SmsCodeExtractor.loadAll(context)
    override fun pickedIds() = SmsCodeExtractor.pickedIds(context)
    override suspend fun scan() = if (SmsCodeExtractor.hasReadSmsPermission(context)) {
        SmsCodeExtractor.scanAndMerge(context)
    } else null
    override fun add(item: SmsPickup) = SmsCodeExtractor.addConfirmed(context, item)
    override fun markPicked(id: String) = SmsCodeExtractor.markPicked(context, id)
    override fun delete(id: String) = SmsCodeExtractor.delete(context, id)
}
