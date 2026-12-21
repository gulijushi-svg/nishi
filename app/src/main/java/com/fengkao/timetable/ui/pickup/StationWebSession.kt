package com.fengkao.timetable.ui.pickup

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.webkit.CookieManager
import android.webkit.WebStorage
import android.webkit.WebView
import androidx.webkit.ProfileStore
import androidx.webkit.WebStorageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.fengkao.timetable.TimetableApp
import com.fengkao.timetable.data.pickup.PickupGraph
import com.fengkao.timetable.data.pickup.StationLease
import com.fengkao.timetable.data.pickup.model.Platform

/** All WebView operations run on the UI thread in the owning process. A stale or absent
 * marker always requires a completed wipe before loading any page in that slot. */
internal object StationWebSession {
    private val slots = listOf("pickup-station-web", "pickup-station-alt")
    private val revisions = mutableMapOf<String, Long>()
    private val clearing = mutableMapOf<String, MutableList<() -> Unit>>()

    fun supportsProfiles(): Boolean = runCatching {
        WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)
    }.getOrDefault(false)

    fun freshGuest(): StationLease =
        StationLease.fresh(StationLease.current(PickupGraph.session.credentials.value[Platform.TAOBAO]))

    fun current(expected: Long?): StationLease? {
        val credential = PickupGraph.session.credentials.value[Platform.TAOBAO]
        return StationLease.current(credential?.takeIf { it.capturedAt == expected })
    }

    private fun privateProcess(context: Context): Boolean =
        (context.applicationContext as? TimetableApp)?.stationDirectoryReady == true

    private fun slotPrefs(context: Context, slot: String) = context.getSharedPreferences(
        "station_marker_" + (if (privateProcess(context)) "directory_" else "profile_") + slot, Context.MODE_PRIVATE,
    )

    fun prepare(view: WebView, lease: StationLease): CookieManager {
        val cookies = if (privateProcess(view.context)) {
            CookieManager.getInstance()
        } else {
            check(supportsProfiles())
            WebViewCompat.setProfile(view, lease.profileName)
            WebViewCompat.getProfile(view).cookieManager
        }
        cookies.setAcceptThirdPartyCookies(view, true)
        return cookies
    }

    fun attach(view: WebView, lease: StationLease, ready: () -> Unit) {
        val ctx = view.context.applicationContext
        val slot = lease.profileName
        val prefs = slotPrefs(ctx, slot)
        val ticket = next(slot)
        if (prefs.getString("owner", null) == lease.value && slot !in clearing) {
            ready()
            return
        }
        clearSlot(ctx, slot) {
            if (ticket == revisions[slot]) {
                // A failed disk write degrades to fresh login on restart, never to another owner.
                prefs.edit().putString("owner", lease.value).commit()
                ready()
            }
        }
    }

    fun release(context: Context, lease: StationLease) {
        runCatching { clearLocal(context.applicationContext, lease.profileName, lease.value) {} }
    }

    fun discard(context: Context, lease: StationLease) {
        release(context, lease)
        requestPrivateClear(context, lease.alternate, lease.value)
    }

    fun signOut(context: Context) {
        val ctx = context.applicationContext
        slots.forEachIndexed { index, slot ->
            runCatching { clearLocal(ctx, slot, null) {} }
            requestPrivateClear(ctx, index == 1, null)
        }
    }

    private fun requestPrivateClear(context: Context, alternate: Boolean, expected: String?) {
        if (Build.VERSION.SDK_INT < 28 || privateProcess(context)) return
        val receiver = if (alternate) StationAltClearReceiver::class.java else StationClearReceiver::class.java
        runCatching { context.sendBroadcast(Intent(context, receiver).putExtra("expected", expected)) }
    }

    private fun next(slot: String): Long = ((revisions[slot] ?: 0L) + 1L).also { revisions[slot] = it }

    fun clearLocal(context: Context, slot: String, expected: String?, done: () -> Unit) {
        if (expected != null && slotPrefs(context, slot).getString("owner", null) != expected) {
            done()
            return
        }
        next(slot)
        clearSlot(context, slot, done)
    }

    private fun clearSlot(context: Context, slot: String, done: () -> Unit) {
        slotPrefs(context, slot).edit().remove("owner").commit()
        clearing[slot]?.let { it.add(done); return }
        clearing[slot] = mutableListOf(done)
        fun complete() { clearing.remove(slot)?.forEach { it() } }
        try {
            val profile = if (privateProcess(context)) null else {
                if (!supportsProfiles()) { complete(); return }
                ProfileStore.getInstance().getProfile(slot) ?: run { complete(); return }
            }
            val storage = profile?.webStorage ?: WebStorage.getInstance()
            val cookies = profile?.cookieManager ?: CookieManager.getInstance()
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DELETE_BROWSING_DATA)) {
                WebStorageCompat.deleteBrowsingData(storage, Runnable { cookies.flush(); complete() })
            } else {
                storage.deleteAllData()
                cookies.removeAllCookies { cookies.flush(); complete() }
            }
        } catch (error: RuntimeException) {
            // Never load a previous account's page when clearing failed.
            clearing.remove(slot)
            throw error
        }
    }
}

open class StationClearReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if ((context.applicationContext as? TimetableApp)?.stationDirectoryReady != true) return
        val pending = goAsync()
        val slot = if (this is StationAltClearReceiver) "pickup-station-alt" else "pickup-station-web"
        runCatching {
            StationWebSession.clearLocal(context.applicationContext, slot, intent.getStringExtra("expected")) { pending.finish() }
        }.onFailure { pending.finish() }
    }
}

class StationAltClearReceiver : StationClearReceiver()
