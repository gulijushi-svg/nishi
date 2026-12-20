package com.fengkao.timetable.demo

import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.fengkao.timetable.data.pickup.PickupGraph
import com.fengkao.timetable.data.pickup.PlatformRegistry
import com.fengkao.timetable.ui.pickup.PickupAccountViewModel
import com.fengkao.timetable.data.pickup.SessionRepository
import com.fengkao.timetable.data.pickup.model.*
import com.fengkao.timetable.data.pickup.platform.api.CapturedRequest
import com.fengkao.timetable.data.pickup.platform.api.PlatformAdapter
import com.fengkao.timetable.data.pickup.storage.DeviceExpressStore
import com.fengkao.timetable.data.pickup.storage.PickupCredentialStore
import com.fengkao.timetable.data.pickup.storage.SavedCredential
import com.fengkao.timetable.ui.pickup.ExpressViewModel
import com.fengkao.timetable.ui.pickup.IdCodeViewModel
import com.fengkao.timetable.data.pickup.platform.taobao.CainiaoOutboundProvider

/** 只用于无联网权限的 demo 变体。虚构数据只留在内存，不包含平台可用的身份码。 */
internal fun installPickupSample(activity: DemoActivity, unbound: Boolean = false) {
    val session = SessionRepository(object : PickupCredentialStore {
        override fun load(platform: String) = SavedCredential(platform, "offline", emptyMap(), 1)
        override fun save(cred: SavedCredential) = Unit
        override fun clear(platform: String) = Unit
    })
    val station = activity.intent.getStringExtra("station")
    val registry = PlatformRegistry(Platform.entries.associateWith { SamplePlatform(it, unbound, station) })
    val provider = ViewModelProvider(activity, viewModelFactory {
        initializer { ExpressViewModel(registry, session, DeviceExpressStore(activity.applicationContext)) }
        initializer { IdCodeViewModel(registry, session) }
        initializer { PickupAccountViewModel(registry, session, PickupGraph.pddQrClient, activity.applicationContext) }
    })
    provider[ExpressViewModel::class.java]
    provider[IdCodeViewModel::class.java]
    provider[PickupAccountViewModel::class.java]
}

private class SamplePlatform(
    override val platform: Platform,
    private val unbound: Boolean,
    private val station: String?,
) : PlatformAdapter, CainiaoOutboundProvider {
    private var revision = 0
    override suspend fun fetchIdentityCode(cred: Credential) = sampleCode(platform.name, platform == Platform.TAOBAO)
    private var checks = 0
    override suspend fun fetchCainiaoOutbound(cred: Credential): IdentityCode {
        val required = when (station) {
            "expired" -> throw PlatformError.NeedRelogin(platform)
            "unavailable" -> throw PlatformError.ParseFailed(platform, "演示")
            "bind-on-return" -> if (checks++ == 0) StationRequirement.MOBILE else null
            else -> StationRequirement.entries.firstOrNull { it.name == station }
        }
        if (required != null) throw PlatformError.NeedActivate(platform, "演示", required)
        return sampleCode("CAINIAO", false)
    }

    private fun sampleCode(label: String, qr: Boolean): IdentityCode {
        if (unbound && platform == Platform.TAOBAO) throw PlatformError.NeedActivate(platform, "演示")
        return IdentityCode(
            platform, if (qr) CodeType.QR else CodeType.BARCODE,
            "DEMO-$label-NOT-VALID-${++revision}", System.currentTimeMillis() + 60_000,
        )
    }

    override suspend fun fetchExpressList(cred: Credential, page: Int): List<ExpressItem> {
        if (page > 1) return emptyList()
        val number = "DEMO1000000${platform.ordinal}"
        val status = when (platform) {
            Platform.SF -> ExpressStatus.WAIT_PICKUP
            Platform.TAOBAO -> ExpressStatus.IN_TRANSIT
            Platform.PDD -> ExpressStatus.PICKED
        }
        return listOf(ExpressItem(
            id = number, platform = platform, trackingNo = number, status = status,
            station = "演示校区 · 东门驿站", summary = "虚构包裹 · 离线演示",
            pickupCode = if (status == ExpressStatus.WAIT_PICKUP) "A-12-0345" else null,
        ))
    }

    override suspend fun fetchDetail(cred: Credential, item: ExpressItem) = ExpressDetail(
        trackingNo = item.id, courier = platform.label, goodsName = item.summary,
        tracks = listOf(TrackPoint("已入库", "今天 12:00", "演示包裹已到达东门驿站")),
    )
    override suspend fun fetchPickupCode(cred: Credential, expressId: String): PickupCode? = null
    override suspend fun checkAlive(cred: Credential) = true
    override suspend fun sendSmsCode(phone: String) = error("离线演示")
    override suspend fun loginWithSmsCode(phone: String, smsCode: String) = error("离线演示")
    override fun loginUrl() = ""
    override fun detectLoginSuccess(req: CapturedRequest, cookies: Map<String, String>) = null
}
