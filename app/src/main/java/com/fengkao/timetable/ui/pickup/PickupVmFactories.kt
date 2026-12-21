package com.fengkao.timetable.ui.pickup

import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.createSavedStateHandle
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.fengkao.timetable.data.pickup.PickupGraph

/**
 * ViewModel 工厂（替代原来的 Hilt 注入）。
 *
 * 依赖都来自 [PickupGraph] 的单例，工厂只负责把构造参数传进去。
 */
object PickupVmFactories {

    fun express(): ViewModelProvider.Factory = viewModelFactory {
        initializer {
            ExpressViewModel(
                PickupGraph.registry,
                PickupGraph.session,
                com.fengkao.timetable.data.pickup.storage.DeviceExpressStore(
                    PickupGraph.appContextOrNull() ?: error("PickupGraph 未初始化"),
                ),
            )
        }
    }

    fun identity(): ViewModelProvider.Factory = viewModelFactory {
        initializer {
            IdCodeViewModel(
                PickupGraph.registry,
                PickupGraph.session,
                savedState = createSavedStateHandle(),
                identityChoices = PickupGraph.identityChoices,
            )
        }
    }

    fun mine(): ViewModelProvider.Factory = viewModelFactory {
        initializer {
            PickupAccountViewModel(
                PickupGraph.registry,
                PickupGraph.session,
                PickupGraph.pddQrClient,
                PickupGraph.appContextOrNull() ?: error("PickupGraph 未初始化"),
            )
        }
    }
}
