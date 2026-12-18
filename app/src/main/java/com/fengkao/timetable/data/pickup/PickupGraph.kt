package com.fengkao.timetable.data.pickup

import android.content.Context
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.storage.CredentialStore
import com.fengkao.timetable.data.pickup.platform.api.PlatformAdapter
import com.fengkao.timetable.data.pickup.platform.jd.JdAdapter
import com.fengkao.timetable.data.pickup.platform.pdd.PddAdapter
import com.fengkao.timetable.data.pickup.platform.pdd.PddAntiContent
import com.fengkao.timetable.data.pickup.platform.pdd.PddQrClient
import com.fengkao.timetable.data.pickup.platform.ryll.RyllAdapter
import com.fengkao.timetable.data.pickup.platform.sf.SfAdapter
import com.fengkao.timetable.data.pickup.platform.taobao.TaobaoAdapter

/**
 * 取件码聚合模块的手写依赖图。
 *
 * 原本这套代码用 Hilt，但 Hilt 2.57 的元数据解析只认到 Kotlin 2.2、2.61 又要求 AGP 9，
 * 与主工程的 Kotlin 2.4 / AGP 8.13 都对不上，所以在移植时改成显式构造：
 * 单例仍然只有一份，生命周期跟进程一致。
 */
object PickupGraph {

    @Volatile
    private var appContext: Context? = null

    fun init(context: Context) {
        if (appContext == null) appContext = context.applicationContext
    }

    private fun ctx(): Context = appContext
        ?: error("PickupGraph 未初始化：应在 Application.onCreate 里调用 PickupGraph.init(this)")

    val credentials: CredentialStore by lazy { CredentialStore(ctx()) }

    val antiContent: PddAntiContent by lazy { PddAntiContent(ctx()) }

    val pdd: PddAdapter by lazy { PddAdapter(antiContent) }
    val taobao: TaobaoAdapter by lazy { TaobaoAdapter() }
    val jd: JdAdapter by lazy { JdAdapter() }
    val sf: SfAdapter by lazy {
        SfAdapter(onCookieRefreshed = { newCookie ->
            session.updateTokenQuietly(Platform.SF, newCookie)
        })
    }
    val ryll: RyllAdapter by lazy { RyllAdapter() }

    val registry: PlatformRegistry by lazy {
        PlatformRegistry(
            mapOf<Platform, PlatformAdapter>(
                Platform.PDD to pdd,
                Platform.TAOBAO to taobao,
                Platform.JD to jd,
                Platform.SF to sf,
                Platform.RYLL to ryll,
            ),
        )
    }

    val session: SessionRepository by lazy { SessionRepository(credentials) }

    val pddQrClient: PddQrClient by lazy { PddQrClient(antiContent) }

    fun appContextOrNull(): Context? = appContext
}
