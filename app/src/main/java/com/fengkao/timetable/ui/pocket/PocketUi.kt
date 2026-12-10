package com.fengkao.timetable.ui.pocket

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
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
import com.fengkao.timetable.ui.theme.CardWhite
import com.fengkao.timetable.ui.theme.Hairline
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkGray as ThemeInkGray
import com.fengkao.timetable.ui.theme.InkMid as ThemeInkMid
import com.fengkao.timetable.ui.theme.IsDark
import com.fengkao.timetable.ui.theme.SageBg

/** 跟随泥石全局深浅色主题的 PU 口袋语义色，深色下保证 WCAG AA 对比度。 */
val Brand: Color get() = if (IsDark) Color(0xFF4ADE80) else Color(0xFF1B7F4E)
val BrandSoft: Color get() = if (IsDark) Color(0xFF143524) else Color(0xFFD7F3E3)
val OnBrandSoft: Color get() = if (IsDark) Color(0xFF86EFAC) else Color(0xFF0E3D26)
val PageBg: Color get() = SageBg
val CardBg: Color get() = CardWhite
val CardBorder: Color get() = Hairline
val Ink: Color get() = InkDark
val InkMid: Color get() = ThemeInkMid
val InkGray: Color get() = ThemeInkGray
val DotAccent: Color get() = if (IsDark) Color(0xFFF59E0B) else Color(0xFFE37B00)

private val PocketLightScheme = lightColorScheme(
    primary = Color(0xFF1B7F4E),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFD7F3E3),
    onPrimaryContainer = Color(0xFF0E3D26),
    background = Color(0xFFF5F5F7),
    onBackground = Color(0xFF1D1D1F),
    surface = Color(0xFFFFFFFF),
    onSurface = Color(0xFF1D1D1F),
    surfaceVariant = Color(0xFFE9EFEA),
    onSurfaceVariant = Color(0xB83C3C43),
    outlineVariant = Color(0xFFD8E0DA),
    error = Color(0xFFD64541),
    errorContainer = Color(0xFFFDECEC),
    onErrorContainer = Color(0xFF8F1D1A),
)

private val PocketDarkScheme = darkColorScheme(
    primary = Color(0xFF4ADE80),
    onPrimary = Color(0xFF052E16),
    primaryContainer = Color(0xFF143524),
    onPrimaryContainer = Color(0xFF86EFAC),
    background = Color(0xFF060608),
    onBackground = Color(0xF5FFFFFF),
    surface = Color(0xFF1C1C20),
    onSurface = Color(0xF5FFFFFF),
    surfaceVariant = Color(0xFF232825),
    onSurfaceVariant = Color(0xBDEBEBF5),
    surfaceContainerHigh = Color(0xFF2A2D2B),
    surfaceContainerHighest = Color(0xFF303432),
    outlineVariant = Color(0xFF2A322D),
    error = Color(0xFFFF6B61),
    errorContainer = Color(0xFF3B1A1A),
    onErrorContainer = Color(0xFFFFB4AE),
)

fun pocketColors() = if (IsDark) PocketDarkScheme else PocketLightScheme

@Composable
fun PocketPill(text: String, tint: Color = Brand, bg: Color = BrandSoft) {
    Box(
        Modifier
            .background(bg, CircleShape)
            .padding(horizontal = 8.dp, vertical = 3.dp),
    ) {
        Text(text, color = tint, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
    }
}

@Composable
fun ActivityRow(activity: PocketActivity, onClick: () -> Unit) {
    Surface(
        color = CardBg,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(0.5.dp, CardBorder),
        modifier = Modifier.fillMaxWidth().clickable(onClickLabel = activity.name, role = Role.Button, onClick = onClick),
    ) {
        Column(Modifier.padding(horizontal = 14.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    activity.name,
                    color = Ink,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                if (activity.statusName.isNotBlank()) {
                    PocketPill(activity.statusName, tint = OnBrandSoft, bg = BrandSoft)
                }
            }
            val meta = listOfNotNull(
                activity.startTime.takeIf { it.isNotBlank() }?.let { if (it.length >= 16) it.substring(0, 16) else it },
                activity.address.takeIf { it.isNotBlank() },
            ).joinToString(" · ")
            if (meta.isNotBlank()) {
                Text(meta, color = InkMid, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            val extra = listOfNotNull(
                activity.credit.takeIf { it.isNotBlank() && it != "0" && it != "0.0" }?.let { "学时 $it" },
                activity.puAmount.takeIf { it.isNotBlank() && it != "0" && it != "0.0" }?.let { "银豆 $it" },
                "参与 ${activity.joinUserCount.ifBlank { "0" }}" + activity.allowUserCount.takeIf { it.isNotBlank() }?.let { "/$it" }.orEmpty(),
            ).joinToString(" · ")
            Text(extra, color = InkGray, fontSize = 12.sp)
        }
    }
}

@Composable
fun PocketNote(
    message: String,
    error: Boolean,
    onDismiss: () -> Unit,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
) {
    Surface(
        color = if (error) MaterialTheme.colorScheme.errorContainer else MaterialTheme.colorScheme.primaryContainer,
        shape = RoundedCornerShape(12.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(
                message,
                color = if (error) MaterialTheme.colorScheme.onErrorContainer else MaterialTheme.colorScheme.onPrimaryContainer,
                fontSize = 13.sp,
                lineHeight = 18.sp,
                modifier = Modifier.weight(1f),
            )
            if (actionLabel != null && onAction != null) {
                TextButton(onClick = onAction) { Text(actionLabel) }
            }
            TextButton(onClick = onDismiss) { Text("关闭") }
        }
    }
}

@Composable
fun PocketEmptyBlock(title: String, hint: String = "", retryLabel: String? = null, onRetry: (() -> Unit)? = null) {
    Column(
        Modifier.fillMaxWidth().padding(vertical = 28.dp, horizontal = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(title, color = Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
        if (hint.isNotBlank()) Text(hint, color = InkMid, fontSize = 13.sp)
        if (retryLabel != null && onRetry != null) {
            OutlinedButton(onClick = onRetry) { Text(retryLabel) }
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
