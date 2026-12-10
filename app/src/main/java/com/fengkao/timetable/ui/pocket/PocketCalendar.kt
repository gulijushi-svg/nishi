package com.fengkao.timetable.ui.pocket

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fengkao.timetable.data.pocket.activitiesOnDay
import com.fengkao.timetable.data.pocket.monthLabel
import java.time.LocalDate
import java.time.ZoneId

private val Zone = ZoneId.of("Asia/Shanghai")
private val Week = listOf("日", "一", "二", "三", "四", "五", "六")

@Composable
fun CalendarPage(state: PocketUiState, model: PocketViewModel, onOpen: (Long) -> Unit) {
    val today = remember { LocalDate.now(Zone) }
    var year by rememberSaveable { mutableIntStateOf(today.year) }
    var month by rememberSaveable { mutableIntStateOf(today.monthValue) }
    var day by rememberSaveable { mutableIntStateOf(today.dayOfMonth) }
    var mine by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(year, month, mine) { model.loadMonth(year, month, mine) }
    val length = remember(year, month) { LocalDate.of(year, month, 1).lengthOfMonth() }
    val selected = day.coerceIn(1, length)
    val firstLead = remember(year, month) { LocalDate.of(year, month, 1).dayOfWeek.value % 7 }
    val marked = remember(state.monthItems) {
        state.monthItems.mapNotNull { item ->
            item.startTime.takeIf { it.length >= 10 }?.substring(8, 10)?.toIntOrNull()
        }.toSet()
    }
    val events = remember(state.monthItems, year, month, selected) {
        activitiesOnDay(state.monthItems, LocalDate.of(year, month, selected))
    }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = {
                val previous = LocalDate.of(year, month, 1).minusMonths(1)
                year = previous.year
                month = previous.monthValue
                day = 1
            }) { Text("上月") }
            Text(monthLabel(year, month), modifier = Modifier.weight(1f), textAlign = TextAlign.Center, color = Ink, fontWeight = FontWeight.SemiBold)
            TextButton(onClick = {
                val next = LocalDate.of(year, month, 1).plusMonths(1)
                year = next.year
                month = next.monthValue
                day = 1
            }) { Text("下月") }
        }
        Row(Modifier.padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(selected = !mine, onClick = { mine = false }, label = { Text("全部活动") })
            FilterChip(selected = mine, onClick = { mine = true }, label = { Text("我的活动") })
            TextButton(onClick = {
                year = today.year
                month = today.monthValue
                day = today.dayOfMonth
            }) { Text("今天") }
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp)) {
            Week.forEach { label ->
                Text(label, modifier = Modifier.weight(1f), textAlign = TextAlign.Center, color = InkGray, fontSize = 12.sp)
            }
        }
        Column(Modifier.padding(horizontal = 8.dp)) {
            val cells = firstLead + length
            val rows = (cells + 6) / 7
            for (row in 0 until rows) {
                Row(Modifier.fillMaxWidth()) {
                    for (column in 0 until 7) {
                        val index = row * 7 + column
                        val number = index - firstLead + 1
                        Box(Modifier.weight(1f).padding(2.dp), contentAlignment = Alignment.Center) {
                            if (number in 1..length) {
                                val chosen = number == selected
                                Column(
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    modifier = Modifier
                                        .clip(CircleShape)
                                        .background(if (chosen) Brand else Color.Transparent)
                                        .clickable { day = number }
                                        .padding(vertical = 6.dp),
                                ) {
                                    Text(
                                        number.toString(),
                                        color = if (chosen) Color.White else if (number == today.dayOfMonth && month == today.monthValue && year == today.year) Brand else Ink,
                                        fontSize = 14.sp,
                                        fontWeight = if (number == today.dayOfMonth) FontWeight.Bold else FontWeight.Normal,
                                    )
                                    Box(
                                        Modifier.padding(top = 2.dp).clip(CircleShape).background(if (number in marked && !chosen) Color(0xFFE37B00) else Color.Transparent).padding(2.dp),
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
        if (state.monthLoading) {
            Text("正在加载这个月的活动", color = InkMid, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp))
        }
        state.message?.takeIf { state.error }?.let { PocketNote(it, true) { model.dismissMessage(); model.loadMonth(year, month, mine, force = true) } }
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (events.isEmpty() && !state.monthLoading) {
                item(key = "empty") { Text("当天没有活动", color = InkMid, fontSize = 14.sp) }
            }
            items(events, key = { it.id }) { activity ->
                ActivityRow(activity) { onOpen(activity.id) }
            }
        }
    }
}
