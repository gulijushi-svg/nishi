package com.fengkao.timetable.data.local

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.fengkao.timetable.data.model.BusyBlock
import com.fengkao.timetable.data.TermSpec
import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.model.CourseMeta
import com.fengkao.timetable.data.model.PeriodTime
import com.fengkao.timetable.data.model.defaultPeriodTimes
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import java.time.LocalDate

const val DEFAULT_BASE_URL = "https://jwgl.zznu.edu.cn"

data class AppSettings(
    val account: String = "",
    /** 电费独立学号；教务未登录时使用 */
    val electricityAccount: String = "",
    val passwordEnc: String = "",
    val baseUrl: String = DEFAULT_BASE_URL,
    val rememberPassword: Boolean = true,
    val autoSync: Boolean = false,
    val predictiveBack: Boolean = false,
    /** 外观：system / light / dark */
    val themeMode: String = "system",
    /** 外观：主题调色板（ThemePaletteId.stored） */
    val themePalette: String = ThemePaletteId.PINE.stored,
    /** 个人化：自定义课表背景图开关 */
    val wallpaperEnabled: Boolean = false,
    /** 背景图文件版本（每次替换/清除后更新） */
    val wallpaperRevision: Long = 0L,
    /** 背景图遮罩浓度百分比 0..85 */
    val wallpaperScrim: Int = WallpaperConfig.DEFAULT_SCRIM,
    /** 背景图模糊半径（dp）0..24 */
    val wallpaperBlur: Int = WallpaperConfig.DEFAULT_BLUR,
    /** 课表卡片不透明度百分比 45..100 */
    val scheduleCardAlpha: Int = WallpaperConfig.DEFAULT_CARD_ALPHA,
    /** 用户头像文件版本（仅当前账号会话有效，退出登录时清除） */
    val avatarRevision: Long = 0L,
    val welcomeInitialized: Boolean = false,
    val welcomeCompleted: Boolean = false,
    val welcomeStep: Int = 0,
    /** 0 表示自动推算学期起始日 */
    val termStartEpochDay: Long = 0L,
    val termStartXnm: Int = 0,
    val termStartTerm: Int = 0,
    val lastXnm: Int = 0,
    val lastTerm: Int = 0,
    val lastSyncAt: Long = 0L,
    val periodTimesJson: String = "",
    /** 学期总周数（默认 18 周） */
    val termWeeks: Int = 18,
    /** 课表是否显示周六周日（默认开） */
    val showWeekend: Boolean = true,
    /** 本地隐藏的课程（stableKey 集合，仅影响显示，不影响同步数据） */
    val hiddenCourses: Set<String> = emptySet(),
    /** 桌面 Widget 课程显示简称（课名→简称） */
    val nameOverrides: Map<String, String> = emptyMap(),
    /** 每门课的本地标签：类型 / 学分 / 硬核标记（统计页画像用） */
    val courseMeta: Map<String, CourseMeta> = emptyMap(),
    /** 总学费（元），用于学费回本统计 */
    val tuitionFee: Int = 6000,
    /** 用户手动添加的课程（本地，与教务课表合并显示） */
    val customCourses: List<com.fengkao.timetable.data.model.CustomCourse> = emptyList(),
    /** 统计页「空闲时间块分析」：用户手动添加的每周重复事务占用 */
    val busyBlocks: List<BusyBlock> = emptyList(),
    /** 用户点了「不再提示这个版本」的版本号，同一个版本不再弹更新 */
    val skippedUpdateVersion: String = "",
    /** 上次检查更新的时间（毫秒），用于自动检查的频控 */
    val lastUpdateCheckAt: Long = 0L,
    /** 宿舍低电量提醒阈值（度） */
    val electricityThreshold: Int = 15,
    /** 最近一次低电量通知日期（epochDay），用于同一天最多提醒一次 */
    val electricityAlertDay: Long = 0L,
) {
    fun hasTermStartFor(term: TermSpec): Boolean {
        if (termStartEpochDay <= 0) return false
        val ownerXnm = termStartXnm.takeIf { it > 0 } ?: lastXnm
        val ownerTerm = termStartTerm.takeIf { it > 0 } ?: lastTerm
        return ownerXnm == term.xnm && ownerTerm == term.term
    }

    fun termStartFor(term: TermSpec): LocalDate =
        if (hasTermStartFor(term)) runCatching { LocalDate.ofEpochDay(termStartEpochDay) }
            .getOrElse { TermCalculator.defaultTermStart(term.xnm, term.term) }
        else TermCalculator.defaultTermStart(term.xnm, term.term)

    fun periodTimes(): List<PeriodTime> =
        if (periodTimesJson.isBlank()) defaultPeriodTimes()
        else runCatching {
            json.decodeFromString(ListSerializer(PeriodTime.serializer()), periodTimesJson)
        }.getOrDefault(defaultPeriodTimes())

    fun wallpaperConfig(): WallpaperConfig = WallpaperConfig(
        wallpaperEnabled,
        wallpaperRevision,
        wallpaperScrim,
        wallpaperBlur,
        scheduleCardAlpha,
    )
}

private val json = Json { ignoreUnknownKeys = true }

private val HIDDEN_SERIALIZER = ListSerializer(String.serializer())
private val strMapSerializer = MapSerializer(String.serializer(), String.serializer())
private val metaMapSerializer = MapSerializer(String.serializer(), CourseMeta.serializer())

private val Context.dataStore: DataStore<Preferences> by preferencesDataStore(name = "timetable_settings")

class SettingsStore(private val context: Context) {

    private object Keys {
        val account = stringPreferencesKey("account")
        val electricityAccount = stringPreferencesKey("electricity_account")
        val passwordEnc = stringPreferencesKey("password_enc")
        val baseUrl = stringPreferencesKey("base_url")
        val rememberPassword = booleanPreferencesKey("remember_password")
        val autoSync = booleanPreferencesKey("auto_sync")
        val predictiveBack = booleanPreferencesKey("predictive_back")
    val themeMode = stringPreferencesKey("theme_mode")
        val themePalette = stringPreferencesKey("theme_palette")
        val wallpaperEnabled = booleanPreferencesKey("wallpaper_enabled")
        val wallpaperRevision = longPreferencesKey("wallpaper_revision")
        val wallpaperScrim = intPreferencesKey("wallpaper_scrim")
        val wallpaperBlur = intPreferencesKey("wallpaper_blur")
        val scheduleCardAlpha = intPreferencesKey("schedule_card_alpha")
        val avatarRevision = longPreferencesKey("avatar_revision")
        val welcomeInitialized = booleanPreferencesKey("welcome_initialized")
        val welcomeCompleted = booleanPreferencesKey("welcome_completed")
        val welcomeStep = intPreferencesKey("welcome_step")
        val termStart = longPreferencesKey("term_start_epoch_day")
        val termStartXnm = intPreferencesKey("term_start_xnm")
        val termStartTerm = intPreferencesKey("term_start_term")
        val lastXnm = intPreferencesKey("last_xnm")
        val lastTerm = intPreferencesKey("last_term")
        val lastSyncAt = longPreferencesKey("last_sync_at")
        val periodTimes = stringPreferencesKey("period_times_json")
        val periodTimesDefault13 = booleanPreferencesKey("period_times_default_13")
        val termWeeks = intPreferencesKey("term_weeks")
        val termWeeksDefault18 = booleanPreferencesKey("term_weeks_default_18")
        val showWeekend = booleanPreferencesKey("show_weekend")
        val hiddenCourses = stringPreferencesKey("hidden_courses_json")
        val nameOverrides = stringPreferencesKey("name_overrides_json")
        val courseMeta = stringPreferencesKey("course_meta_json")
        val tuitionFee = intPreferencesKey("tuition_fee")
        val customCourses = stringPreferencesKey("custom_courses_json")
        val busyBlocks = stringPreferencesKey("busy_blocks_json")
        val skippedUpdateVersion = stringPreferencesKey("skipped_update_version")
        val lastUpdateCheckAt = longPreferencesKey("last_update_check_at")
        val academicCookiesEnc = stringPreferencesKey("academic_cookies_enc")
        val electricityThreshold = intPreferencesKey("electricity_threshold")
        val electricityAlertDay = longPreferencesKey("electricity_alert_day")
    }

    val flow: Flow<AppSettings> = context.dataStore.data.map { p ->
        AppSettings(
            account = p[Keys.account].orEmpty(),
            electricityAccount = p[Keys.electricityAccount].orEmpty(),
            passwordEnc = p[Keys.passwordEnc].orEmpty(),
            // 旧版本安装包可能把梧州学院地址写进了 DataStore，升级后自动迁移到郑州师范学院。
            baseUrl = p[Keys.baseUrl]
                ?.takeIf { it.isNotBlank() && !it.contains("gxuwz.edu.cn", ignoreCase = true) }
                ?: DEFAULT_BASE_URL,
            rememberPassword = p[Keys.rememberPassword] ?: true,
            autoSync = p[Keys.autoSync] ?: false,
            predictiveBack = p[Keys.predictiveBack] ?: false,
            themeMode = p[Keys.themeMode] ?: "system",
            themePalette = p[Keys.themePalette] ?: ThemePaletteId.PINE.stored,
            wallpaperEnabled = p[Keys.wallpaperEnabled] ?: false,
            wallpaperRevision = p[Keys.wallpaperRevision] ?: 0L,
            wallpaperScrim = WallpaperConfig.clampScrim(
                p[Keys.wallpaperScrim] ?: WallpaperConfig.DEFAULT_SCRIM,
            ),
            wallpaperBlur = WallpaperConfig.clampBlur(
                p[Keys.wallpaperBlur] ?: WallpaperConfig.DEFAULT_BLUR,
            ),
            scheduleCardAlpha = WallpaperConfig.clampCardAlpha(
                p[Keys.scheduleCardAlpha] ?: WallpaperConfig.DEFAULT_CARD_ALPHA,
            ),
            avatarRevision = p[Keys.avatarRevision] ?: 0L,
            welcomeInitialized = p[Keys.welcomeInitialized] ?: false,
            welcomeCompleted = p[Keys.welcomeCompleted] ?: false,
            welcomeStep = (p[Keys.welcomeStep] ?: 0).coerceIn(0, WelcomeProgress.LAST_STEP),
            termStartEpochDay = p[Keys.termStart] ?: 0L,
            termStartXnm = p[Keys.termStartXnm] ?: 0,
            termStartTerm = p[Keys.termStartTerm] ?: 0,
            lastXnm = p[Keys.lastXnm] ?: 0,
            lastTerm = p[Keys.lastTerm] ?: 0,
            lastSyncAt = p[Keys.lastSyncAt] ?: 0L,
            periodTimesJson = p[Keys.periodTimes].orEmpty(),
            termWeeks = (p[Keys.termWeeks] ?: 18).coerceIn(4, 30),
            showWeekend = p[Keys.showWeekend] ?: true,
            hiddenCourses = p[Keys.hiddenCourses]
                ?.let { raw -> runCatching { json.decodeFromString(HIDDEN_SERIALIZER, raw) }.getOrNull() }
                ?.toSet()
                ?: emptySet(),
            courseMeta = p[Keys.courseMeta]
                ?.let { raw ->
                    runCatching {
                        Json.decodeFromString(metaMapSerializer, raw)
                    }.getOrNull()
                }
                ?: emptyMap(),
            tuitionFee = p[Keys.tuitionFee] ?: 6000,
            customCourses = p[Keys.customCourses]
                ?.let { raw ->
                    runCatching {
                        Json.decodeFromString(ListSerializer(com.fengkao.timetable.data.model.CustomCourse.serializer()), raw)
                    }.getOrNull()
                }
                ?: emptyList(),
            nameOverrides = p[Keys.nameOverrides]
                ?.let { raw ->
                    runCatching {
                        Json.decodeFromString(strMapSerializer, raw)
                    }.getOrNull()
                }
                ?: emptyMap(),
            busyBlocks = p[Keys.busyBlocks]
                ?.let { raw ->
                    runCatching {
                        json.decodeFromString(ListSerializer(BusyBlock.serializer()), raw)
                    }.getOrNull()
                }
                ?: emptyList(),
            skippedUpdateVersion = p[Keys.skippedUpdateVersion].orEmpty(),
            lastUpdateCheckAt = p[Keys.lastUpdateCheckAt] ?: 0L,
            electricityThreshold = (p[Keys.electricityThreshold] ?: 15).coerceIn(1, 100),
            electricityAlertDay = p[Keys.electricityAlertDay] ?: 0L,
        )
    }

    suspend fun first(): AppSettings = flow.first()

    suspend fun initializeWelcome(hasExistingProfile: Boolean) = context.dataStore.edit { p ->
        if (p[Keys.welcomeInitialized] != true) {
            val progress = WelcomeProgress.resolve(false, false, 0, hasExistingProfile)
            p[Keys.welcomeInitialized] = true
            p[Keys.welcomeCompleted] = progress.completed
            p[Keys.welcomeStep] = progress.step
        }
    }

    suspend fun setWelcomeStep(step: Int) = context.dataStore.edit {
        it[Keys.welcomeStep] = step.coerceIn(0, WelcomeProgress.LAST_STEP)
    }

    suspend fun completeWelcome() = context.dataStore.edit {
        it[Keys.welcomeInitialized] = true
        it[Keys.welcomeCompleted] = true
        it[Keys.welcomeStep] = WelcomeProgress.LAST_STEP
    }

    suspend fun restartWelcome() = context.dataStore.edit {
        it[Keys.welcomeInitialized] = true
        it[Keys.welcomeCompleted] = false
        it[Keys.welcomeStep] = 0
    }

    suspend fun saveCredentials(account: String, password: String?, baseUrl: String, remember: Boolean) {
        context.dataStore.edit { p ->
            if (p[Keys.account].orEmpty() != account) p.remove(Keys.electricityAlertDay)
            p[Keys.account] = account
            if (password != null && remember) {
                val encrypted = runCatching { Crypto.encrypt(password) }.getOrNull()
                if (encrypted.isNullOrBlank()) p.remove(Keys.passwordEnc) else p[Keys.passwordEnc] = encrypted
            } else {
                p.remove(Keys.passwordEnc)
            }
            p[Keys.baseUrl] = baseUrl
            p[Keys.rememberPassword] = remember
        }
    }

    suspend fun setBaseUrl(value: String) = context.dataStore.edit { it[Keys.baseUrl] = value }
    suspend fun setAccount(value: String) = context.dataStore.edit {
        if (it[Keys.account].orEmpty() != value.trim()) it.remove(Keys.electricityAlertDay)
        it[Keys.account] = value.trim()
    }
    suspend fun setElectricityAccount(value: String) = context.dataStore.edit {
        if (it[Keys.electricityAccount].orEmpty() != value.trim()) it.remove(Keys.electricityAlertDay)
        it[Keys.electricityAccount] = value.trim()
    }
    suspend fun academicCookies(): String? = context.dataStore.data.first()[Keys.academicCookiesEnc]
    suspend fun saveAcademicCookies(encrypted: String) = context.dataStore.edit {
        it[Keys.academicCookiesEnc] = encrypted
    }
    suspend fun clearAcademicCookies() = context.dataStore.edit { it.remove(Keys.academicCookiesEnc) }
    suspend fun setElectricityThreshold(value: Int) = context.dataStore.edit {
        it[Keys.electricityThreshold] = value.coerceIn(1, 100)
    }
    suspend fun setElectricityAlertDay(value: Long, owner: String, electricityOwner: String) = context.dataStore.edit {
        if (it[Keys.account].orEmpty() == owner && it[Keys.electricityAccount].orEmpty() == electricityOwner) {
            it[Keys.electricityAlertDay] = value
        }
    }
    suspend fun setAutoSync(value: Boolean) = context.dataStore.edit { it[Keys.autoSync] = value }
    suspend fun setPredictiveBack(value: Boolean) = context.dataStore.edit { it[Keys.predictiveBack] = value }
    suspend fun setThemeMode(value: String) = context.dataStore.edit { it[Keys.themeMode] = value }
    suspend fun setThemePalette(value: String) = context.dataStore.edit { it[Keys.themePalette] = value }
    suspend fun setWallpaperEnabled(value: Boolean) = context.dataStore.edit { it[Keys.wallpaperEnabled] = value }
    suspend fun setWallpaperRevision(value: Long) = context.dataStore.edit { it[Keys.wallpaperRevision] = value }
    suspend fun setWallpaperScrim(value: Int) = context.dataStore.edit {
        it[Keys.wallpaperScrim] = WallpaperConfig.clampScrim(value)
    }
    suspend fun setWallpaperBlur(value: Int) = context.dataStore.edit {
        it[Keys.wallpaperBlur] = WallpaperConfig.clampBlur(value)
    }
    suspend fun setScheduleCardAlpha(value: Int) = context.dataStore.edit {
        it[Keys.scheduleCardAlpha] = WallpaperConfig.clampCardAlpha(value)
    }
    suspend fun setAvatarRevision(value: Long) = context.dataStore.edit { it[Keys.avatarRevision] = value }
    suspend fun setTermStartEpochDay(value: Long, term: TermSpec) = context.dataStore.edit {
        it[Keys.termStart] = value
        it[Keys.termStartXnm] = term.xnm
        it[Keys.termStartTerm] = term.term
    }

    suspend fun setLastSync(xnm: Int, term: Int, at: Long) = context.dataStore.edit {
        val previousRank = (it[Keys.lastXnm] ?: 0) * 3 + (it[Keys.lastTerm] ?: 0)
        val incomingRank = xnm * 3 + term
        if (incomingRank > previousRank || (incomingRank == previousRank && at >= (it[Keys.lastSyncAt] ?: 0L))) {
            if ((it[Keys.termStart] ?: 0L) > 0 && it[Keys.termStartXnm] == null && previousRank > 0) {
                it[Keys.termStartXnm] = it[Keys.lastXnm] ?: 0
                it[Keys.termStartTerm] = it[Keys.lastTerm] ?: 0
            }
            it[Keys.lastXnm] = xnm
            it[Keys.lastTerm] = term
            it[Keys.lastSyncAt] = at
        }
    }

    suspend fun setPeriodTimes(list: List<PeriodTime>) = context.dataStore.edit {
        it[Keys.periodTimes] = json.encodeToString(ListSerializer(PeriodTime.serializer()), list)
    }

    /** 旧版本默认 12 节作息；升级到 1.1.0 时迁移为郑州师范学院 13 节作息。 */
    suspend fun migratePeriodTimesDefault13() = context.dataStore.edit { p ->
        if (p[Keys.periodTimesDefault13] == true) return@edit
        val raw = p[Keys.periodTimes]
        val current = raw?.let { value ->
            runCatching { json.decodeFromString(ListSerializer(PeriodTime.serializer()), value) }.getOrNull()
        }
        if (current == null || current.size == 12) {
            p[Keys.periodTimes] = json.encodeToString(
                ListSerializer(PeriodTime.serializer()), defaultPeriodTimes(),
            )
        }
        p[Keys.periodTimesDefault13] = true
    }

    suspend fun setTermWeeks(weeks: Int) = context.dataStore.edit {
        it[Keys.termWeeks] = weeks.coerceIn(4, 30)
    }

    /** 旧版本默认是 16 周；升级到 1.0.0 时一次性迁移到 18 周。 */
    suspend fun migrateTermWeeksDefault18() = context.dataStore.edit { p ->
        if (p[Keys.termWeeksDefault18] != true) {
            if ((p[Keys.termWeeks] ?: 16) == 16) p[Keys.termWeeks] = 18
            p[Keys.termWeeksDefault18] = true
        }
    }

    suspend fun setShowWeekend(value: Boolean) = context.dataStore.edit {
        it[Keys.showWeekend] = value
    }

    suspend fun setHiddenCourses(hidden: Set<String>) = context.dataStore.edit {
        if (hidden.isEmpty()) it.remove(Keys.hiddenCourses)
        else it[Keys.hiddenCourses] = json.encodeToString(HIDDEN_SERIALIZER, hidden.toList())
    }

    /** 设置课程标签（类型/学分/硬核） */
    suspend fun setCourseMeta(fullName: String, meta: CourseMeta) = context.dataStore.edit { p ->
        val cur = runCatching {
            Json.decodeFromString(metaMapSerializer, p[Keys.courseMeta] ?: "{}")
        }.getOrNull() ?: emptyMap()
        p[Keys.courseMeta] = json.encodeToString(metaMapSerializer, cur + (fullName to meta))
    }

    /** 添加/删除用户手动课程 */
    suspend fun addCustomCourse(c: com.fengkao.timetable.data.model.CustomCourse) = context.dataStore.edit { p ->
        val cur = runCatching {
            Json.decodeFromString(ListSerializer(com.fengkao.timetable.data.model.CustomCourse.serializer()), p[Keys.customCourses] ?: "[]")
        }.getOrNull() ?: emptyList()
        p[Keys.customCourses] = json.encodeToString(
            ListSerializer(com.fengkao.timetable.data.model.CustomCourse.serializer()),
            cur + c,
        )
    }

    suspend fun removeCustomCourse(c: com.fengkao.timetable.data.model.CustomCourse) = context.dataStore.edit { p ->
        val cur = runCatching {
            Json.decodeFromString(ListSerializer(com.fengkao.timetable.data.model.CustomCourse.serializer()), p[Keys.customCourses] ?: "[]")
        }.getOrNull() ?: emptyList()
        val next = cur.filterNot { it == c }
        if (next.isEmpty()) p.remove(Keys.customCourses)
        else p[Keys.customCourses] = json.encodeToString(
            ListSerializer(com.fengkao.timetable.data.model.CustomCourse.serializer()),
            next,
        )
    }

    /** 设置总学费（元） */
    suspend fun setTuitionFee(fee: Int) = context.dataStore.edit {
        it[Keys.tuitionFee] = fee.coerceIn(0, 1_000_000)
    }

    /** 设置事务占用列表（空闲时间块分析用；空列表则清除 key） */
    suspend fun setBusyBlocks(list: List<BusyBlock>) = context.dataStore.edit {
        if (list.isEmpty()) it.remove(Keys.busyBlocks)
        else it[Keys.busyBlocks] = json.encodeToString(ListSerializer(BusyBlock.serializer()), list)
    }

    /** 设置某门课在桌面 Widget 上的显示简称（short 为空则恢复全称） */
    suspend fun setNameOverride(fullName: String, short: String) = context.dataStore.edit { p ->
        val cur = runCatching {
            Json.decodeFromString(strMapSerializer, p[Keys.nameOverrides] ?: "{}")
        }.getOrNull() ?: emptyMap()
        val next = if (short.isBlank()) cur - fullName else cur + (fullName to short)
        if (next.isEmpty()) p.remove(Keys.nameOverrides)
        else p[Keys.nameOverrides] = json.encodeToString(strMapSerializer, next)
    }

    /** 记住「这个版本不再提示」，下次同版本不再弹窗 */
    suspend fun skipUpdateVersion(version: String) = context.dataStore.edit {
        it[Keys.skippedUpdateVersion] = version
    }

    /** 记录一次检查更新的时间（自动检查的频控用） */
    suspend fun setLastUpdateCheckAt(at: Long) = context.dataStore.edit {
        it[Keys.lastUpdateCheckAt] = at
    }

    suspend fun logout() = context.dataStore.edit {
        it.remove(Keys.account)
        it.remove(Keys.passwordEnc)
        it.remove(Keys.academicCookiesEnc)
        it.remove(Keys.electricityAccount)
        it.remove(Keys.customCourses)
        it.remove(Keys.hiddenCourses)
        it.remove(Keys.nameOverrides)
        it.remove(Keys.courseMeta)
        it.remove(Keys.tuitionFee)
        it.remove(Keys.busyBlocks)
        it.remove(Keys.termStart)
        it.remove(Keys.termStartXnm)
        it.remove(Keys.termStartTerm)
        it.remove(Keys.autoSync)
        it.remove(Keys.electricityAlertDay)
        it.remove(Keys.lastXnm)
        it.remove(Keys.lastTerm)
        it.remove(Keys.lastSyncAt)
        it.remove(Keys.avatarRevision)
    }
}
