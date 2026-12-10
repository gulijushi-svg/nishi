package com.fengkao.timetable.ui.pocket

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fengkao.timetable.data.pocket.PocketActivity
import com.fengkao.timetable.data.pocket.PocketActivityDetail

val Brand = Color(0xFF1B7F4E)
val PageBg = Color(0xFFF3F6F4)
val Ink = Color(0xFF1C1B1F)
val InkMid = Color(0xFF5C6560)
val InkGray = Color(0xFF8A938C)

fun pocketColors() = lightColorScheme(
    primary = Brand,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFD7F3E3),
    onPrimaryContainer = Color(0xFF0E3D26),
    background = PageBg,
    surface = Color.White,
)

@Composable
fun ActivityRow(activity: PocketActivity, onClick: () -> Unit) {
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(16.dp),
        modifier = Modifier.fillMaxWidth().clickable(onClickLabel = activity.name, role = Role.Button, onClick = onClick),
    ) {
        Column(Modifier.padding(horizontal = 14.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(activity.name, color = Ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
            val meta = listOfNotNull(
                activity.statusName.takeIf { it.isNotBlank() },
                activity.startTime.takeIf { it.isNotBlank() }?.let { if (it.length >= 16) it.substring(0, 16) else it },
                activity.address.takeIf { it.isNotBlank() },
            ).joinToString(" · ")
            if (meta.isNotBlank()) Text(meta, color = InkMid, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            val extra = listOfNotNull(
                activity.credit.takeIf { it.isNotBlank() && it != "0" }?.let { "学时 $it" },
                activity.puAmount.takeIf { it.isNotBlank() && it != "0" }?.let { "银豆 $it" },
                "参与 ${activity.joinUserCount.ifBlank { "0" }}" + activity.allowUserCount.takeIf { it.isNotBlank() }?.let { "/$it" }.orEmpty(),
            ).joinToString(" · ")
            Text(extra, color = InkGray, fontSize = 12.sp)
        }
    }
}

@Composable
fun PocketNote(message: String, error: Boolean, onDismiss: () -> Unit) {
    Surface(
        color = if (error) MaterialTheme.colorScheme.errorContainer else MaterialTheme.colorScheme.primaryContainer,
        shape = RoundedCornerShape(12.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(Modifier.padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(
                message,
                color = if (error) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onPrimaryContainer,
                fontSize = 13.sp,
                modifier = Modifier.weight(1f),
            )
            TextButton(onClick = onDismiss) { Text("关闭") }
        }
    }
}

fun detailRows(detail: PocketActivityDetail): List<Pair<String, String>> = listOf(
    "活动时间" to listOf(detail.startTime, detail.endTime).filter { it.isNotBlank() }.joinToString(" ~ "),
    "报名时间" to listOf(detail.joinStartTime, detail.joinEndTime).filter { it.isNotBlank() }.joinToString(" ~ "),
    "活动时长" to detail.duration,
    "活动地点" to detail.address,
    "签到方式" to detail.signTypeName,
    "签到地点" to detail.signInAddress,
    "签到开始" to detail.signStartTime,
    "签退地点" to detail.signOutAddress,
    "签退开始" to detail.signOutStartTime,
    "签退要求" to detail.signOutRule,
    "实践学时" to detail.credit.takeIf { it.isNotBlank() }?.let { "$it 学时" }.orEmpty(),
    "PU银豆" to detail.puAmount,
    "可报名人数" to detail.allowUserCount,
    "已报名人数" to detail.joinUserCount,
    "已签到/已签退" to "${detail.signInUserCount} / ${detail.signOutUserCount}",
    "报名范围" to detail.joinScope,
    "主办方" to detail.creatorName,
    "联系人" to detail.contact,
    "活动评分" to detail.averageStar.takeIf { it.isNotBlank() }?.let { "$it 星" }.orEmpty(),
).filter { it.second.isNotBlank() }
