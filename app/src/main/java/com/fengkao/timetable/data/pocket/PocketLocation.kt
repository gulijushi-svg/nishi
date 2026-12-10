package com.fengkao.timetable.data.pocket

import android.annotation.SuppressLint
import android.content.Context
import android.location.Address
import android.location.Geocoder
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import android.os.Looper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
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

fun pocketPlaceText(place: PocketPlace): String {
    val line = place.line.trim()
    if (line.isNotBlank()) return line
    return listOf(place.admin, place.locality, place.district, place.street, place.name)
        .map { it.trim() }
        .filter { it.isNotBlank() }
        .distinct()
        .joinToString("")
}

object PocketLocation {
    @SuppressLint("MissingPermission")
    suspend fun address(context: Context): String = withContext(Dispatchers.IO) {
        val manager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val providers = listOf(LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER)
            .filter { runCatching { manager.isProviderEnabled(it) }.getOrDefault(false) }
        if (providers.isEmpty()) throw PocketException("请先打开系统定位")
        val fresh = providers
            .mapNotNull { runCatching { manager.getLastKnownLocation(it) }.getOrNull() }
            .filter { System.currentTimeMillis() - it.time < 120_000 }
            .maxByOrNull { it.time }
        val location = fresh ?: withTimeout(15_000) { request(manager, providers.first()) }
            ?: throw PocketException("暂时没有定位结果，请到开阔处重试，或手动填写地点")
        val place = withTimeout(8_000) { geocode(context, location) }
        pocketPlaceText(place).ifBlank {
            throw PocketException("已定位，但系统没有解析出地址，请手动填写地点")
        }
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
            }
            continuation.invokeOnCancellation { manager.removeUpdates(listener) }
            @Suppress("DEPRECATION")
            manager.requestSingleUpdate(provider, listener, Looper.getMainLooper())
        }
    }

    private suspend fun geocode(context: Context, location: Location): PocketPlace {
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
            @Suppress("DEPRECATION")
            geocoder.getFromLocation(location.latitude, location.longitude, 1).orEmpty()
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
