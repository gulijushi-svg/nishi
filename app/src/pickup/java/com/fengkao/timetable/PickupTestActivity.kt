package com.fengkao.timetable

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.ui.Modifier
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fengkao.timetable.ui.home.HomeServicePage
import com.fengkao.timetable.ui.theme.TimetableTheme

/** 直接复用首页的快递页面。快递账号与权限均由用户在测试包内自行设置。 */
class PickupTestActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            TimetableTheme {
                Box(Modifier.navigationBarsPadding()) {
                    HomeServicePage(
                        index = 3,
                        washModel = viewModel(),
                        onBack = {
                            startActivity(Intent(this@PickupTestActivity, MainActivity::class.java))
                            finish()
                        },
                        waterContent = {},
                    )
                }
            }
        }
    }
}
