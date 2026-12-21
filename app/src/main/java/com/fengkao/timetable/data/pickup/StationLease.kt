package com.fengkao.timetable.data.pickup

import com.fengkao.timetable.data.pickup.model.Credential
import com.fengkao.timetable.data.pickup.model.Platform
import java.util.UUID

/**
 * A random handle saved in the same encrypted record as the verified login. Nothing
 * identifying the user goes in WebView profile names, activity arguments or disk markers.
 * A second slot isolates a candidate until verification has succeeded.
 */
@ConsistentCopyVisibility
internal data class StationLease private constructor(val value: String) {
    val alternate: Boolean get() = value.startsWith("b-")
    val profileName: String get() = if (alternate) "pickup-station-alt" else "pickup-station-web"

    companion object {
        private const val KEY = "nishiStationSlot"
        private val PATTERN = Regex("[ab]-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")

        fun parse(value: String?): StationLease? = value?.takeIf(PATTERN::matches)?.let(::StationLease)

        fun fresh(previous: StationLease? = null): StationLease =
            StationLease((if (previous == null || previous.alternate) "a-" else "b-") + UUID.randomUUID())

        fun current(credential: Credential?): StationLease? {
            if (credential?.platform != Platform.TAOBAO) return null
            return parse(credential.extra[KEY])
        }

        fun sameOwner(next: Credential, previous: Credential?): Boolean {
            val id = next.extra["unb"]?.trim()
            return next.platform == Platform.TAOBAO && previous?.platform == Platform.TAOBAO &&
                !id.isNullOrEmpty() && id.all { it in '0'..'9' } && id.any { it != '0' } &&
                id == previous.extra["unb"]?.trim()
        }

        fun bind(
            credential: Credential,
            previous: Credential?,
            candidate: StationLease? = null,
        ): Credential {
            require(credential.platform == Platform.TAOBAO)
            val before = current(previous)
            val same = sameOwner(credential, previous)
            // Never guess identity from mobile suffixes, nicknames, a cookie fragment or a timestamp.
            val chosen = candidate ?: before?.takeIf { same } ?: fresh(before)
            return credential.copy(extra = credential.extra + (KEY to chosen.value))
        }
    }
}
