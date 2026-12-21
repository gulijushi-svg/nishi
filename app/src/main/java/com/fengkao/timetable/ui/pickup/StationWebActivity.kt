package com.fengkao.timetable.ui.pickup

import com.fengkao.timetable.data.pickup.StationLease
import android.os.ResultReceiver
import android.os.Handler
import android.os.Looper
import android.content.Context
import android.content.ActivityNotFoundException
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.platform.LocalContext
import com.fengkao.timetable.TimetableApp
import com.fengkao.timetable.ui.theme.TimetableTheme

/** Both entries are private to this APK. The station window never reads or injects cookies.
 * Only a dedicated Taobao login can return its own session through a one-shot in-memory callback.
 */
open class StationWebActivity : ComponentActivity() {
    @Suppress("DEPRECATION")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        val slot = StationLease.parse(intent.getStringExtra(SLOT))
        if (!(application as TimetableApp).stationDirectoryReady || slot == null ||
            slot.alternate != (this is StationAltActivity)
        ) {
            Toast.makeText(this, "请启用或更新 Android System WebView 后重试", Toast.LENGTH_LONG).show()
            finish()
            return
        }
        val receiver = intent.getParcelableExtra<ResultReceiver>(LOGIN)
        if (receiver != null) {
            setContent {
                TimetableTheme {
                    PrivateTaobaoLogin(slot, onDismiss = ::finish) { header ->
                        receiver.send(Activity.RESULT_OK, Bundle().apply { putString(HEADER, header) })
                        setResult(Activity.RESULT_OK)
                        finish()
                    }
                }
            }
            return
        }
        val check: (() -> Unit)? = if (intent.getBooleanExtra(CAN_CHECK, false)) ({
            setResult(Activity.RESULT_OK)
            finish()
        }) else null
        setContent {
            TimetableTheme {
                StationWebContent(slot, intent.getBooleanExtra(GUEST, true), ::finish, check, available = true)
            }
        }
    }

    internal companion object {
        const val CAN_CHECK = "can_check"
        const val SLOT = "slot"
        const val GUEST = "guest"
        const val LOGIN = "taobao_login"
        const val HEADER = "verified_header"
        fun intent(context: Context, slot: StationLease): Intent =
            Intent(context, if (slot.alternate) StationAltActivity::class.java else StationWebActivity::class.java)
                .putExtra(SLOT, slot.value)
    }
}

class StationAltActivity : StationWebActivity()

@Composable
internal fun IsolatedStationWindow(slot: StationLease, guest: Boolean, onClose: () -> Unit, onCheck: (() -> Unit)?) {
    val context = LocalContext.current
    val launch = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        if (it.resultCode == Activity.RESULT_OK && onCheck != null) onCheck() else onClose()
    }
    var launched by rememberSaveable(slot.value) { mutableStateOf(false) }
    LaunchedEffect(slot) {
        if (launched) return@LaunchedEffect
        launched = true
        val intent = StationWebActivity.intent(context, slot)
            .putExtra(StationWebActivity.GUEST, guest)
            .putExtra(StationWebActivity.CAN_CHECK, onCheck != null)
        try {
            launch.launch(intent)
        } catch (_: android.content.ActivityNotFoundException) {
            Toast.makeText(context, "无法启动内置网页，请更新系统网页组件", Toast.LENGTH_LONG).show()
            onClose()
        }
    }
}

@Composable
internal fun IsolatedTaobaoLogin(slot: StationLease, vm: PickupAccountViewModel, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val receiver = remember(slot, vm) {
        object : ResultReceiver(Handler(Looper.getMainLooper())) {
            private var delivered = false
            override fun onReceiveResult(resultCode: Int, data: Bundle?) {
                if (delivered || resultCode != Activity.RESULT_OK) return
                delivered = true
                val header = data?.getString(StationWebActivity.HEADER) ?: return
                vm.tbRiskCheckPassed(header, slot)
            }
        }
    }
    val launch = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        if (it.resultCode != Activity.RESULT_OK) onDismiss()
    }
    var launched by rememberSaveable(slot.value) { mutableStateOf(false) }
    LaunchedEffect(slot) {
        if (launched) return@LaunchedEffect
        launched = true
        try {
            launch.launch(StationWebActivity.intent(context, slot).putExtra(StationWebActivity.LOGIN, receiver.asIpcReceiver()))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(context, "独立网页登录页不可用，请更新系统 WebView", Toast.LENGTH_LONG).show()
            onDismiss()
        }
    }
}

private fun ResultReceiver.asIpcReceiver(): ResultReceiver {
    val parcel = android.os.Parcel.obtain()
    return try {
        writeToParcel(parcel, 0)
        parcel.setDataPosition(0)
        ResultReceiver.CREATOR.createFromParcel(parcel)
    } finally {
        parcel.recycle()
    }
}
