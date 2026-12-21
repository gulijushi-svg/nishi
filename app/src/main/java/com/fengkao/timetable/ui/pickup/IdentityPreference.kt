package com.fengkao.timetable.ui.pickup

import android.content.Context
import com.fengkao.timetable.data.pickup.model.Platform
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** 用户启用的身份码入口，以及下次打开身份码页时默认出示哪一个。 */
data class IdentityChoice(
    val enabled: Set<IdentityEntry> = IdentityEntry.entries.toSet(),
    val defaultEntry: IdentityEntry? = null,
) {
    fun normalized(): IdentityChoice {
        val enabledSafe = enabled.ifEmpty { IdentityEntry.entries.toSet() }
            .ifEmpty { setOf(IdentityEntry.SF) }
        val defaultSafe = defaultEntry?.takeIf { it in enabledSafe }
        return IdentityChoice(enabledSafe, defaultSafe)
    }

    fun orderedEnabled(): List<IdentityEntry> =
        IdentityEntry.entries.filter { it in normalized().enabled }
}

interface IdentityPreferenceStore {
    fun load(): IdentityChoice
    fun save(choice: IdentityChoice)

    class Memory(initial: IdentityChoice = IdentityChoice()) : IdentityPreferenceStore {
        private var value = initial.normalized()
        override fun load(): IdentityChoice = value
        override fun save(choice: IdentityChoice) {
            value = choice.normalized()
        }
    }

    /** 单测默认不落盘，避免改变既有自动选择行为。 */
    object Transient : IdentityPreferenceStore {
        override fun load(): IdentityChoice = IdentityChoice()
        override fun save(choice: IdentityChoice) = Unit
    }
}

class DeviceIdentityPreferenceStore(context: Context) : IdentityPreferenceStore {
    private val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    override fun load(): IdentityChoice {
        val enabled = prefs.getStringSet(KEY_ENABLED, null)
            ?.mapNotNull { name -> IdentityEntry.entries.firstOrNull { it.name == name } }
            ?.toSet()
            .orEmpty()
        val defaultEntry = prefs.getString(KEY_DEFAULT, null)
            ?.let { name -> IdentityEntry.entries.firstOrNull { it.name == name } }
        return IdentityChoice(enabled.ifEmpty { IdentityEntry.entries.toSet() }, defaultEntry).normalized()
    }

    override fun save(choice: IdentityChoice) {
        val next = choice.normalized()
        prefs.edit()
            .putStringSet(KEY_ENABLED, next.enabled.map { it.name }.toSet())
            .putString(KEY_DEFAULT, next.defaultEntry?.name)
            .apply()
    }

    private companion object {
        const val PREFS = "identity_choice"
        const val KEY_ENABLED = "enabled"
        const val KEY_DEFAULT = "default"
    }
}

class IdentityChoiceController(
    private val store: IdentityPreferenceStore,
) {
    private val _choice = MutableStateFlow(store.load().normalized())
    val choice: StateFlow<IdentityChoice> = _choice.asStateFlow()

    fun current(): IdentityChoice = _choice.value

    fun save(choice: IdentityChoice) {
        val next = choice.normalized()
        store.save(next)
        _choice.value = next
    }

    companion object {
        fun memory(initial: IdentityChoice = IdentityChoice()) =
            IdentityChoiceController(IdentityPreferenceStore.Memory(initial))

        fun transient() = IdentityChoiceController(IdentityPreferenceStore.Transient)
    }
}

/** 进程重建优先恢复当前页；否则用用户保存的默认项；首次进入再按已登录平台挑选。 */
internal fun resolveInitialIdentityEntry(
    savedName: String?,
    choice: IdentityChoice,
    loggedInPlatforms: Collection<Platform>,
): Pair<IdentityEntry, Boolean> {
    val enabled = choice.normalized().enabled
    IdentityEntry.entries.firstOrNull { it.name == savedName && it in enabled }?.let { return it to true }
    choice.defaultEntry?.takeIf { it in enabled }?.let { return it to true }
    for (platform in ID_CODE_PLATFORMS) {
        if (platform !in loggedInPlatforms) continue
        entryForPlatform(platform, enabled)?.let { return it to false }
    }
    val fallback = enabled.firstOrNull() ?: IdentityEntry.SF
    return fallback to false
}

internal fun entryForPlatform(platform: Platform, enabled: Set<IdentityEntry>): IdentityEntry? {
    val primary = IdentityEntry.primary(platform)
    if (primary in enabled) return primary
    return IdentityEntry.entries.firstOrNull { it.platform == platform && it in enabled }
}

internal fun IdentityEntry.loadingMessage(): String = when (this) {
    IdentityEntry.CAINIAO -> "正在获取菜鸟驿站身份码"
    else -> "正在获取$title"
}
