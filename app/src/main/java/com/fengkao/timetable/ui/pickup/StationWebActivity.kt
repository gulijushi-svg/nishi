package com.fengkao.timetable.ui.pickup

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

/** Compatibility path for Android 9+ WebViews without profile support.
 * Non-exported. No URL, code, phone number or login data crosses the process boundary.
 */
class StationWebActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        if (!(application as TimetableApp).stationDirectoryReady) {
            Toast.makeText(this, "请启用或更新 Android System WebView 后重试", Toast.LENGTH_LONG).show()
            finish()
            return
        }
        val check: (() -> Unit)? = if (intent.getBooleanExtra(CAN_CHECK, false)) ({
            setResult(Activity.RESULT_OK)
            finish()
        }) else null
        setContent {
            TimetableTheme {
                StationWebContent(account = null, onClose = ::finish, onCheck = check, available = true)
            }
        }
    }

    internal companion object { const val CAN_CHECK = "can_check" }
}

@Composable
internal fun IsolatedStationWindow(onClose: () -> Unit, onCheck: (() -> Unit)?) {
    val context = LocalContext.current
    val launch = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        if (it.resultCode == Activity.RESULT_OK && onCheck != null) onCheck() else onClose()
    }
    LaunchedEffect(Unit) {
        val intent = Intent(context, StationWebActivity::class.java)
            .putExtra(StationWebActivity.CAN_CHECK, onCheck != null)
        try {
            launch.launch(intent)
        } catch (_: android.content.ActivityNotFoundException) {
            Toast.makeText(context, "无法启动内置网页，请更新系统网页组件", Toast.LENGTH_LONG).show()
            onClose()
        }
    }
}
