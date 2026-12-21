package com.fengkao.timetable.ui.pickup

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.fengkao.timetable.data.pickup.model.PlatformLoginState

@Composable
internal fun IdentityChoiceDialog(
    choice: IdentityChoice,
    loginStates: Map<com.fengkao.timetable.data.pickup.model.Platform, PlatformLoginState>,
    onDismiss: () -> Unit,
    onToggle: (IdentityEntry, Boolean) -> Unit,
) {
    val normalized = choice.normalized()
    AlertDialog(
        onDismissRequest = onDismiss,
        shape = RoundedCornerShape(20.dp),
        title = { Text("选择显示的平台", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    "勾选后，身份码页只显示这些取件平台。至少保留 1 个。",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    style = MaterialTheme.typography.bodyMedium,
                )
                Spacer(Modifier.height(8.dp))
                IdentityEntry.entries.forEach { entry ->
                    val checked = entry in normalized.enabled
                    val lastEnabled = checked && normalized.enabled.size == 1
                    val account = loginStates[entry.platform]
                    Row(
                        Modifier.fillMaxWidth().padding(vertical = 2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Checkbox(
                            checked = checked,
                            onCheckedChange = { if (!lastEnabled) onToggle(entry, it) },
                            enabled = !lastEnabled,
                        )
                        Column(Modifier.weight(1f)) {
                            Text(entry.label, fontWeight = FontWeight.Medium)
                            Text(
                                when {
                                    account?.needRelogin == true -> "需重新登录"
                                    account?.loggedIn == true -> "已登录"
                                    entry == IdentityEntry.CAINIAO -> "可用网页或淘宝登录"
                                    else -> "未登录"
                                },
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                style = MaterialTheme.typography.labelSmall,
                            )
                        }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) { Text("完成", fontWeight = FontWeight.SemiBold) }
        },
    )
}
