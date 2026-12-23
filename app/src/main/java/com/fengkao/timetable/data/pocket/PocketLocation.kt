package com.fengkao.timetable.data.pocket

import android.annotation.SuppressLint
import com.fengkao.timetable.data.nishi.NishiDomain
import com.fengkao.timetable.data.nishi.NishiRollout
import com.fengkao.timetable.generated.pocket.PocketPlace as GenPocketPlace
import com.fengkao.timetable.generated.pocket.pocketPlaceText as genPocketPlaceText
import android.content.Context
import android.location.Address
import android.location.Geocoder
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Looper
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.io.IOException
import java.util.Locale
import java.util.concurrent.Executor
import kotlin.coroutines.resume

data class PocketPlace(
    val line: String = "",
    val admin: String = "",
    val locality: String = "",
    val district: String = "",
    val street: String = "",
    val name: String = "",
)

fun pocketPlaceText(place: PocketPlace): String = NishiRollout.execute(
    domain = NishiDomain.POCKET,
    native = {
        val line = place.line.trim()
        if (line.isNotBlank()) line
        else listOf(place.admin, place.locality, place.district, place.street, place.name)
            .map { it.trim() }
            .filter { it.isNotBlank() }
            .distinct()
            .joinToString("")
    },
    generated = {
        genPocketPlaceText(
            GenPocketPlace(
                line = place.line,
                admin = place.admin,
                locality = place.locality,
                district = place.district,
                street = place.street,
                name = place.name,
            ),
        )
    },
)

object PocketLocation {
    @SuppressLint("MissingPermission")
    suspend fun address(context: Context): String = withContext(Dispatchers.IO) {
        val manager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val candidates = buildList {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                add(LocationManager.FUSED_PROVIDER)
            }
            add(LocationManager.NETWORK_PROVIDER)
            add(LocationManager.GPS_PROVIDER)
        }.filter { runCatching { manager.isProviderEnabled(it) }.getOrDefault(false) }

        if (candidates.isEmpty()) throw PocketException("请先打开系统定位")

        val fresh = candidates
            .mapNotNull { runCatching { manager.getLastKnownLocation(it) }.getOrNull() }
            .filter { System.currentTimeMillis() - it.time < 120_000 }
            .maxByOrNull { it.time }

        // 依次尝试可用定位源：无 GMS 的国内机型上网络定位可能无结果，自动回退到 GPS。
        val location = fresh ?: requestWithFallback(manager, candidates)
            ?: throw PocketException("暂时没有定位结果，请到开阔处重试，或手动填写地点")

        val place = withTimeoutOrNull(8_000) { geocode(context, location) }
            ?: throw PocketException("地址解析超时，请手动填写地点")

        pocketPlaceText(place).ifBlank {
            throw PocketException("已定位，但系统没有解析出地址，请手动填写地点")
        }
    }

    @SuppressLint("MissingPermission")
    private suspend fun requestWithFallback(manager: LocationManager, providers: List<String>): Location? {
        for (provider in providers) {
            val timeoutMs = if (provider == LocationManager.GPS_PROVIDER) 10_000L else 6_000L
            val result = try {
                withTimeoutOrNull(timeoutMs) { request(manager, provider) }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                null
            }
            if (result != null) return result
        }
        return null
    }

    @SuppressLint("MissingPermission")
    private suspend fun request(manager: LocationManager, provider: String): Location? {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return suspendCancellableCoroutine { continuation ->
                val signal = CancellationSignal()
                continuation.invokeOnCancellation { signal.cancel() }
                manager.getCurrentLocation(provider, signal, Executor { it.run() }) { location ->
                    if (continuation.isActive) continuation.resume(location)
                }
            }
        }
        return suspendCancellableCoroutine { continuation ->
            val listener = object : LocationListener {
                override fun onLocationChanged(location: Location) {
                    manager.removeUpdates(this)
                    if (continuation.isActive) continuation.resume(location)
                }

                // API 26-28 上这三个回调是抽象方法，显式空实现避免 Android 8.x 抛出 AbstractMethodError。
                @Deprecated("Deprecated in Android API 29")
                override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}

                override fun onProviderEnabled(provider: String) {}

                override fun onProviderDisabled(provider: String) {
                    manager.removeUpdates(this)
                    if (continuation.isActive) continuation.resume(null)
                }
            }
            continuation.invokeOnCancellation { manager.removeUpdates(listener) }
            @Suppress("DEPRECATION")
            manager.requestSingleUpdate(provider, listener, Looper.getMainLooper())
        }
    }

    private suspend fun geocode(context: Context, location: Location): PocketPlace {
        if (!Geocoder.isPresent()) return PocketPlace()
        val geocoder = Geocoder(context, Locale.CHINA)
        val addresses = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            suspendCancellableCoroutine { continuation ->
                geocoder.getFromLocation(location.latitude, location.longitude, 1, object : Geocoder.GeocodeListener {
                    override fun onGeocode(addresses: MutableList<Address>) {
                        if (continuation.isActive) continuation.resume(addresses)
                    }

                    override fun onError(errorMessage: String?) {
                        if (continuation.isActive) continuation.resume(emptyList())
                    }
                })
            }
        } else {
            try {
                @Suppress("DEPRECATION")
                geocoder.getFromLocation(location.latitude, location.longitude, 1).orEmpty()
            } catch (_: IOException) {
                emptyList()
            }
        }
        return addresses.firstOrNull()?.toPlace() ?: PocketPlace()
    }
}

private fun Address.toPlace() = PocketPlace(
    line = getAddressLine(0).orEmpty(),
    admin = adminArea.orEmpty(),
    locality = locality.orEmpty(),
    district = subLocality.orEmpty(),
    street = thoroughfare.orEmpty(),
    name = featureName.orEmpty(),
)
