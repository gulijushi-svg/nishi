package com.fengkao.timetable.ui.service

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Bolt
import androidx.compose.material.icons.outlined.LocalLaundryService
import androidx.compose.material.icons.outlined.LocalShipping
import androidx.compose.material.icons.outlined.WaterDrop
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.activity.compose.BackHandler
import com.fengkao.timetable.ui.navigation.LocalPageActive
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fengkao.timetable.ui.electricity.ElectricityScreen
import com.fengkao.timetable.ui.electricity.ElectricityViewModel
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.ui.pickup.ExpressHub
import com.fengkao.timetable.ui.pickup.PickupAccountScreen
import com.fengkao.timetable.ui.glass.GlassElevation
import com.fengkao.timetable.ui.glass.liquidGlassSurface
import com.fengkao.timetable.ui.theme.Accents
import com.fengkao.timetable.ui.theme.AppType
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkGray
import com.fengkao.timetable.ui.theme.InkMid
import com.fengkao.timetable.ui.theme.IsDark
import com.fengkao.timetable.ui.theme.appBackground
import com.fengkao.timetable.ui.theme.bottomBarClearance
import com.fengkao.timetable.ui.wash.WashScreen
import com.fengkao.timetable.ui.wash.WashViewModel
import com.fengkao.timetable.ui.water.ServiceKind
import com.fengkao.timetable.ui.water.WaterScreen
import com.fengkao.timetable.ui.water.WaterViewModel
import com.kyant.backdrop.Backdrop
import com.kyant.backdrop.backdrops.layerBackdrop
import com.kyant.backdrop.backdrops.rememberLayerBackdrop
import kotlin.math.roundToInt

/** 服务页选中的服务，切换 Tab 后保留。 */
object ServiceSelection {
    var index by mutableIntStateOf(0)
}

/**
 * 校园服务：喝水、洗衣、宿舍电费与快递取件合到一页，用底栏同款液态玻璃分段栏切换。
 * 洗衣入口来自「胖乖生活」客户端功能整合。快递取件对齐多平台取件码汇总。
 */
@Composable
fun ServiceScreen(
    waterModel: WaterViewModel,
    washModel: WashViewModel,
    initialService: Int? = null,
    onBack: (() -> Unit)? = null,
) {
    var accountPlatform by rememberSaveable { mutableStateOf<Platform?>(null) }
    var showIdentity by rememberSaveable { mutableStateOf(false) }
    val manageExpress = accountPlatform != null
    LaunchedEffect(initialService) {
        if (initialService != null) ServiceSelection.index = initialService.coerceIn(0, 3)
    }
    val expressState = androidx.compose.runtime.saveable.rememberSaveableStateHolder()
    BackHandler(enabled = manageExpress && LocalPageActive.current) { accountPlatform = null }
    val backdrop = rememberLayerBackdrop()
    Box(Modifier.fillMaxSize()) {
        // 折射源只包含页面底色：分段栏用它做玻璃垫层，避免和自身内容互相采样。
        Box(Modifier.fillMaxSize().background(appBackground()))
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            Row(
                Modifier.fillMaxWidth().padding(start = 4.dp, end = 20.dp, top = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (manageExpress || onBack != null) {
                    IconButton(onClick = { if (manageExpress) accountPlatform = null else onBack?.invoke() }) {
                        Icon(Icons.AutoMirrored.Outlined.ArrowBack, "返回", tint = InkDark)
                    }
                }
                Text(
                    if (manageExpress) "快递账号" else "校园服务",
                    modifier = Modifier.padding(start = if (onBack == null) 16.dp else 2.dp, top = 4.dp, bottom = 4.dp)
                        .semantics { heading() },
                    style = AppType.title1,
                    color = InkDark,
                )
            }
            ServiceSwitcher(
                selected = ServiceSelection.index,
                onSelect = { accountPlatform = null; ServiceSelection.index = it },
                backdrop = backdrop,
                modifier = Modifier.padding(horizontal = 20.dp).padding(top = 10.dp, bottom = 10.dp),
            )
            Box(Modifier.weight(1f)) {
                if (manageExpress) {
                    Column(
                        Modifier.fillMaxSize().verticalScroll(rememberScrollState())
                            .padding(horizontal = 16.dp)
                            .padding(bottom = bottomBarClearance()),
                    ) {
                        PickupAccountScreen(
                            initialPlatform = accountPlatform ?: Platform.TAOBAO,
                            onShowCainiao = { showIdentity = true; accountPlatform = null },
                        )
                    }
                } else when (ServiceSelection.index) {
                    // 服务子页直接切换，避免同时组合两个页面；切换栏自身仍有弹簧位移动画。
                    0 -> WaterScreen(waterModel, embedded = true)
                    1 -> WashScreen(washModel, embedded = true)
                    2 -> {
                        // 电费页只在用户真正打开时创建 ViewModel，避免冷启动就发网络请求。
                        val electricityModel: ElectricityViewModel = viewModel()
                        ElectricityScreen(electricityModel)
                    }
                    else -> expressState.SaveableStateProvider("express") {
                        ExpressHub(
                            embedded = true, onOpenAccounts = { accountPlatform = it },
                            showIdentity = showIdentity, onShowIdentity = { showIdentity = it },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ServiceSwitcher(
    selected: Int,
    onSelect: (Int) -> Unit,
    backdrop: Backdrop,
    modifier: Modifier = Modifier,
) {
    val items = listOf(
        Triple(ServiceKind.Drinking.ink, Icons.Outlined.WaterDrop, "喝水"),
        Triple(ServiceKind.Laundry.ink, Icons.Outlined.LocalLaundryService, "洗衣"),
        Triple(Accents.Power.fg, Icons.Outlined.Bolt, "电费"),
        Triple(Accents.Express.fg, Icons.Outlined.LocalShipping, "快递"),
    )
    BoxWithConstraints(
        modifier.fillMaxWidth().height(44.dp),
    ) {
        val density = LocalDensity.current
        val lensWidth = with(density) { (constraints.maxWidth - 6.dp.toPx()) / items.size }
        val position = remember { Animatable(selected.toFloat()) }
        LaunchedEffect(selected) {
            position.animateTo(selected.toFloat(), spring(dampingRatio = 0.86f, stiffness = 520f))
        }
        // 玻璃底槽：外层圆角 22dp，内层药丸 19dp + 3dp 间距，保持同心圆角。
        // 不再额外铺一层直角 drawRect 底色，避免方形底色从圆角四周露出。
        Box(
            Modifier
                .fillMaxSize()
                .clip(RoundedCornerShape(22.dp))
                .liquidGlassSurface(
                    backdrop = backdrop,
                    elevation = GlassElevation.Control,
                    corner = 22.dp,
                    shadowAlpha = 0.10f,
                ),
        ) {}
        // 选中药丸：白玻璃滑块，位置随选择滑动
        Box(
            Modifier
                .padding(3.dp)
                .offset { IntOffset((lensWidth * position.value).roundToInt(), 0) }
                .width(with(density) { lensWidth.toDp() })
                .fillMaxHeight()
                .shadow(6.dp, RoundedCornerShape(19.dp))
                .clip(RoundedCornerShape(19.dp))
                .background(if (IsDark) Color.White.copy(alpha = 0.16f) else Color.White.copy(alpha = 0.92f)),
        )
        Row(Modifier.fillMaxSize()) {
            items.forEachIndexed { index, (ink, icon, label) ->
                val active = index == selected
                val interaction = remember { MutableInteractionSource() }
                Row(
                    Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        // 分段栏自己给滑动反馈，不要系统水波纹
                        .clickable(interactionSource = interaction, indication = null) { onSelect(index) },
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(icon, null, Modifier.size(16.dp), tint = if (active) ink else InkGray)
                    Spacer(Modifier.width(4.dp))
                    Text(
                        label,
                        fontSize = 14.sp,
                        maxLines = 1,
                        fontWeight = FontWeight.SemiBold,
                        color = if (active) InkDark else InkMid,
                    )
                }
            }
        }
    }
}
