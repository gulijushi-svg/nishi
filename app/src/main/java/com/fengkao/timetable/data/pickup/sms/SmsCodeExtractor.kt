package com.fengkao.timetable.data.pickup.sms

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.content.SharedPreferences
import com.fengkao.timetable.data.local.Crypto
import com.fengkao.timetable.data.nishi.NishiDomain
import com.fengkao.timetable.data.nishi.NishiRollout
import com.fengkao.timetable.data.pickup.model.PickupCodes
import com.fengkao.timetable.data.pickup.model.WaybillNumbers
import com.fengkao.timetable.generated.pickup.SmsPickup as GenSmsPickup
import com.fengkao.timetable.generated.pickup.extractPickupMessage as genExtractPickupMessage
import com.fengkao.timetable.generated.pickup.extractPickupNotification as genExtractPickupNotification
import kotlinx.coroutines.CancellationException
import androidx.core.content.ContextCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.withContext

/**
 * 短信取件码提取：用户主动点击时读取近几天收件箱短信，
 * 按内置规则提取取件码/快递公司/站点，全部数据仅存本地 SharedPreferences。
 */
object SmsCodeExtractor {

    /** 短信识别出的一条取件信息 */
    data class SmsPickup(
        val id: String,          // 去重键：code+station+日期
        val code: String,        // 取件码
        val carrier: String,     // 快递公司（可空，展示"未知快递"）
        val station: String,     // 站点/驿站
        val trackingNo: String?, // 仅保留明确标注或带快递前缀的运单号，不保存短信原文
        val receivedAt: Long,    // 短信时间
    )

    private const val PREFS = "sms_pickups"
    private const val KEY_ITEMS = "items"
    private const val KEY_PICKED = "picked_ids"
    private const val DAYS = 3
    private const val RETENTION_MS = 7 * 86_400_000L
    private const val KEY_DELETED = "deleted"
    private const val MAX_ITEMS = 100
    internal const val ENC_PREFIX = "enc:v1:"

    /** 通知栏或短信识别新增取件码时触发，通知快递页实时刷新 */
    val updates = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    fun hasReadSmsPermission(ctx: Context): Boolean =
        com.fengkao.timetable.BuildConfig.BUILD_TYPE == "pickup" &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED

    /**
     * 读取系统收件箱近 [DAYS] 天短信，规则匹配提取取件码；
     * 与已有记录按 id 去重合并后持久化，返回本次新增条数。
     */
    suspend fun scanAndMerge(ctx: Context): Result<Int> = withContext(Dispatchers.IO) {
        if (!hasReadSmsPermission(ctx)) return@withContext Result.failure(SecurityException("缺少短信读取权限"))
        try {
            val start = System.currentTimeMillis() - DAYS * 24L * 3600_000
            val found = querySms(ctx, start)
            Result.success(merge(ctx, found))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    @Synchronized
    fun loadAll(ctx: Context): List<SmsPickup> {
        val prefs = prefs(ctx)
        val (decoded, needsRewrite) = loadStoredRaw(prefs)
        val parsed = parseItems(decoded)
        val items = retained(parsed, System.currentTimeMillis(), recentDeletes(prefs))
        // 旧版测试包曾保存短信正文或明文取件记录，首次读取即迁移为加密的最少字段。
        if (needsRewrite || decoded.orEmpty() != serialize(items)) save(prefs, items)
        return items
    }

    @Synchronized
    fun markPicked(ctx: Context, id: String) {
        prefs(ctx).edit().putStringSet(KEY_PICKED, pickedIds(ctx) + id).apply()
    }

    fun pickedIds(ctx: Context): Set<String> = prefs(ctx).getStringSet(KEY_PICKED, emptySet()).orEmpty()
        .mapTo(mutableSetOf(), ::normalizedId)

    /** 仅记录时间与去重键摘要，避免刷新时从同一条短信恢复刚删除的记录。 */
    private fun SmsPickup.deletedKey() = "$receivedAt:v2:${code.hashCode()}:${normalizedId(id).hashCode()}"

    @Synchronized
    fun delete(ctx: Context, id: String) {
        val prefs = prefs(ctx)
        val all = loadItems(prefs)
        val target = all.firstOrNull { it.id == id } ?: return
        val deleted = recentDeletes(prefs) + target.deletedKey()
        save(prefs, all.filterNot { it.id == id }, deleted)
    }

    private fun recentDeletes(prefs: SharedPreferences): Set<String> {
        val cutoff = System.currentTimeMillis() - RETENTION_MS
        return prefs.getStringSet(KEY_DELETED, emptySet()).orEmpty()
            .filterTo(mutableSetOf()) { (it.substringBefore(':').toLongOrNull() ?: 0L) >= cutoff }
    }

    internal fun retained(
        items: List<SmsPickup>,
        now: Long,
        deleted: Set<String> = emptySet(),
    ): List<SmsPickup> {
        // 早期记录只包含时间及旧版站名的摘要。站名解析改进后，以原短信的接收时间兼容。
        val legacyTimes = deleted.filterNot { ":v2:" in it }.mapTo(mutableSetOf()) { it.substringBefore(':') }
        val events = deleted.filter { ":v2:" in it }.mapTo(mutableSetOf()) { it.substringBeforeLast(':') }
        val removedIds = deleted.filter { ":v2:" in it }.mapTo(mutableSetOf()) { it.substringAfterLast(':') }
        return items.asSequence()
            .filter { it.receivedAt in (now - RETENTION_MS)..now }
            .map { it.copy(id = normalizedId(it.id), station = normalStation(it.station)) }
            .filterNot {
                it.receivedAt.toString() in legacyTimes ||
                    it.deletedKey().substringBeforeLast(':') in events || it.id.hashCode().toString() in removedIds
            }
            .sortedByDescending { it.receivedAt }.distinctBy { it.id }.take(MAX_ITEMS).toList()
    }

    private fun save(prefs: SharedPreferences, items: List<SmsPickup>, deleted: Set<String> = recentDeletes(prefs)) {
        val picked = prefs.getStringSet(KEY_PICKED, emptySet()).orEmpty().map(::normalizedId)
        val edit = prefs.edit()
            .putStringSet(KEY_PICKED, picked.intersect(items.map { it.id }.toSet()))
            .putStringSet(KEY_DELETED, deleted)
        if (items.isEmpty()) {
            edit.remove(KEY_ITEMS)
        } else {
            edit.putString(KEY_ITEMS, encodeStoredItems(serialize(items)))
        }
        edit.apply()
    }

    @Synchronized
    private fun merge(ctx: Context, found: List<SmsPickup>, restore: SmsPickup? = null): Int {
        val prefs = prefs(ctx)
        val existing = loadItems(prefs)
        val now = System.currentTimeMillis()
        val deleted = recentDeletes(prefs)
        val keepDeleted = if (restore != null && restore.receivedAt in (now - RETENTION_MS)..now) {
            afterExplicitAdd(deleted, restore)
        } else deleted
        val merged = retained(existing + found, now, keepDeleted)
        val previous = existing.mapTo(mutableSetOf()) { normalizedId(it.id) }
        save(prefs, merged, keepDeleted)
        if (merged != existing) updates.tryEmit(Unit)
        return merged.count { it.id !in previous }
    }

    /**
     * 解析菜鸟等快递 App 通知栏推送（仅接收快递类包名）。
     * 与短信共用同一套正则识别，对菜鸟 App 来源默认补全站点名「菜鸟驿站」。
     */
    fun extractFromNotification(packageName: String, title: String, text: String, whenMs: Long): SmsPickup? =
        NishiRollout.execute(
            domain = NishiDomain.PICKUP,
            native = { extractFromNotificationNative(packageName, title, text, whenMs) },
            generated = { genExtractPickupNotification(packageName, title, text, whenMs)?.toNative() },
        )

    private fun extractFromNotificationNative(packageName: String, title: String, text: String, whenMs: Long): SmsPickup? {
        val combined = listOf(title, text).filter { it.isNotBlank() }.joinToString(" ")
        if (combined.isBlank()) return null
        val parsed = extractNative(combined, whenMs) ?: return null
        val defaultStation = when (packageName) {
            "com.cainiao.wireless", "com.taobao.taobao" -> "菜鸟驿站"
            "com.xunmeng.pinduoduo" -> "多多驿站"
            "com.fcbox.hivebox" -> "丰巢"
            else -> ""
        }
        val station = parsed.station.ifBlank { defaultStation }
        return parsed.copy(
            id = makeId(parsed.code, station, whenMs),
            station = station,
            carrier = parsed.carrier.ifBlank { defaultStation },
        )
    }

    fun mergeSingle(ctx: Context, item: SmsPickup): Boolean = merge(ctx, listOf(item)) > 0

    /** 仅在用户主动粘贴并确认后恢复对应记录，自动重扫、通知仍遵守删除标记。 */
    fun addConfirmed(ctx: Context, item: SmsPickup): Boolean = merge(ctx, listOf(item), restore = item) > 0

    internal fun afterExplicitAdd(deleted: Set<String>, item: SmsPickup): Set<String> {
        val key = item.deletedKey()
        val id = key.substringAfterLast(':')
        val event = key.substringBeforeLast(':')
        return deleted.filterNotTo(mutableSetOf()) { entry ->
            if (":v2:" in entry) entry.substringAfterLast(':') == id || entry.substringBeforeLast(':') == event
            else entry == "${item.receivedAt}:${item.id.hashCode()}"
        }
    }

    private fun querySms(ctx: Context, startAt: Long): List<SmsPickup> {
        val cr = ctx.contentResolver
        val list = mutableListOf<SmsPickup>()
        cr.query(
            Uri.parse("content://sms/inbox"),
            arrayOf("body", "date"),
            "date > ?",
            arrayOf(startAt.toString()),
            "date DESC",
        )?.use { cur ->
            while (cur.moveToNext()) {
                val body = cur.getString(0) ?: continue
                val date = cur.getLong(1)
                extract(body, date)?.let(list::add)
            }
        }
        return list
    }

    // 快递公司关键词 → 名称
    private val carriers = linkedMapOf(
        "顺丰" to "顺丰速运", "圆通" to "圆通速递", "中通" to "中通快递",
        "申通" to "申通快递", "韵达" to "韵达快递", "百世" to "百世快递",
        "极兔" to "极兔速递", "邮政" to "中国邮政", "EMS" to "EMS",
        "京东" to "京东物流", "菜鸟" to "菜鸟驿站", "丰巢" to "丰巢",
        "德邦" to "德邦快递", "宅急送" to "宅急送",
    )

    private val guided = Regex(
        """(?:取件码|提货码|凭码|出货码|取货码|取件密码)[\s:：为是【（(「“#]{0,6}([0-9A-Za-z][0-9A-Za-z-]{2,11})(?![0-9A-Za-z*＊-])""",
    )
    private val byCode = Regex("""凭\s*([0-9A-Za-z][0-9A-Za-z-]{2,11})\s*(?:取件|提货|取货)""")
    private val segmented = Regex("""(?<![A-Za-z0-9*＊-])(\d{1,3}-\d{1,3}-\d{2,6}|[A-Za-z]-?\d{1,3}-\d{2,6}|[A-Za-z]\d{1,2}-\d{1,3}-\d{2,6})(?![A-Za-z0-9*＊-])""")
    private val namedStation = Regex("菜鸟驿站|快递驿站|妈妈驿站|丰巢智能柜|多多驿站")
    private val stationName = Regex("""(?:[\u4e00-\u9fa5]{2,12}(?:驿站|快递点|代收点|便利店|智能柜))""")
    internal val verification = Regex("验证码|校验码|验证如下|动态码|登录码|安全码|动态密码|一次性密码|OTP", RegexOption.IGNORE_CASE)
    // 无「取件码」「凭…取件」等明确提示时，日期不能当作货架号。
    private val calendarDate = Regex("""(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12][0-9]|3[01])-(?:19|20)[0-9]{2}""")

    private fun normalStation(name: String) = namedStation.find(name)?.value ?: name

    internal fun normalizedId(id: String): String {
        val fields = id.split('|', limit = 3)
        if (fields.size != 3) return id
        return "${fields[0]}|${normalStation(fields[1])}|${fields[2]}"
    }

    private fun makeId(code: String, station: String, date: Long) = "$code|$station|${date / 86_400_000}"

    fun extract(body: String, date: Long): SmsPickup? = NishiRollout.execute(
        domain = NishiDomain.PICKUP,
        native = { extractNative(body, date) },
        generated = { genExtractPickupMessage(body, date)?.toNative() },
    )

    private fun extractNative(body: String, date: Long): SmsPickup? {
        if (body.length > 500 || verification.containsMatchIn(body)) return null
        val text = body.replace('\n', ' ').replace('－', '-').replace('—', '-').replace('–', '-')
        val carrier = carriers.entries.firstOrNull { text.contains(it.key) }?.value.orEmpty()
        val station = (namedStation.find(text) ?: stationName.find(text))?.value.orEmpty()
        val code = guided.find(text)?.groupValues?.get(1)
            ?: byCode.find(text)?.groupValues?.get(1)
            ?: if (carrier.isNotBlank() || station.isNotBlank() || "快递" in text || "包裹" in text) {
                segmented.findAll(text).map { it.value }.firstOrNull { !calendarDate.matches(it) }
            } else null
        if (code == null || !PickupCodes.usable(code)) return null
        val number = WaybillNumbers.extractFromMessage(text)
        if (code.equals(number, ignoreCase = true)) return null
        return SmsPickup(makeId(code, station, date), code, carrier, station, number, date)
    }

    private fun GenSmsPickup.toNative(): SmsPickup =
        SmsPickup(id, code, carrier, station, trackingNo, receivedAt)

    private fun loadStoredRaw(prefs: SharedPreferences): Pair<String?, Boolean> {
        val stored = prefs.getString(KEY_ITEMS, null) ?: return null to false
        return decodeStoredItems(stored)
    }

    internal fun encodeStoredItems(raw: String, encrypt: (String) -> String = Crypto::encrypt): String =
        runCatching { "$ENC_PREFIX${encrypt(raw)}" }.getOrDefault(raw)

    internal fun decodeStoredItems(
        stored: String,
        decrypt: (String) -> String = Crypto::decrypt,
    ): Pair<String?, Boolean> {
        if (stored.isBlank()) return null to false
        return if (stored.startsWith(ENC_PREFIX)) {
            val decrypted = runCatching { decrypt(stored.removePrefix(ENC_PREFIX)) }.getOrNull()
            if (decrypted == null) null to true else decrypted to false
        } else {
            // 明文旧记录在下次读取时自动加密迁移。
            stored to true
        }
    }

    private fun loadItems(prefs: SharedPreferences): List<SmsPickup> = parseItems(loadStoredRaw(prefs).first)

    private fun parseItems(raw: String?): List<SmsPickup> {
        if (raw.isNullOrBlank()) return emptyList()
        return raw.split("\u0001").filter { it.isNotBlank() }.mapNotNull { s ->
            val p = s.split("\u0002")
            if (p.size < 6) return@mapNotNull null
            val tracking = if (p[4].startsWith("no:")) p[4].removePrefix("no:").ifBlank { null }
                else WaybillNumbers.extractFromMessage(p[4])
            SmsPickup(p[0], p[1], p[2], p[3], tracking, p[5].toLongOrNull() ?: return@mapNotNull null)
        }
    }

    internal fun serialize(items: List<SmsPickup>): String =
        items.joinToString("\u0001") { listOf(it.id, it.code, it.carrier, it.station, "no:${it.trackingNo.orEmpty()}", it.receivedAt).joinToString("\u0002") }
}
