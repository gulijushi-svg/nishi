package com.fengkao.timetable.ui.electricity

import com.fengkao.timetable.launchAcademic

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fengkao.timetable.TimetableApp
import com.fengkao.timetable.data.electricity.ElectricityAccountRoom
import com.fengkao.timetable.data.electricity.ElectricityArea
import com.fengkao.timetable.data.electricity.ElectricityBindOutcome
import com.fengkao.timetable.data.electricity.ElectricityBuildingSearch
import com.fengkao.timetable.data.electricity.ElectricityZoneBuilding
import kotlinx.coroutines.launch

private enum class BindMode { TREE, ACCOUNT_NUM }

@Composable
fun ElectricityBindDialog(
    account: String,
    onDismiss: () -> Unit,
    onBound: () -> Unit,
) {
    val context = LocalContext.current
    val container = (context.applicationContext as TimetableApp).container
    val repository = container.electricityRepository
    val scope = rememberCoroutineScope()

    var bindModeName by rememberSaveable { mutableStateOf(BindMode.TREE.name) }
    val bindMode = BindMode.valueOf(bindModeName)

    var step by rememberSaveable { mutableIntStateOf(0) }
    var zones by remember { mutableStateOf<List<ElectricityArea>>(emptyList()) }
    var allBuildings by remember { mutableStateOf<List<ElectricityZoneBuilding>>(emptyList()) }
    var builds by remember { mutableStateOf<List<ElectricityArea>>(emptyList()) }
    var floors by remember { mutableStateOf<List<ElectricityArea>>(emptyList()) }
    var rooms by remember { mutableStateOf<List<ElectricityArea>>(emptyList()) }
    var zone by remember { mutableStateOf<ElectricityArea?>(null) }
    var build by remember { mutableStateOf<ElectricityArea?>(null) }
    var floor by remember { mutableStateOf<ElectricityArea?>(null) }
    var room by remember { mutableStateOf<ElectricityArea?>(null) }

    var searchQuery by rememberSaveable { mutableStateOf("") }
    var accountNumQuery by rememberSaveable { mutableStateOf("") }
    var foundByAccount by remember { mutableStateOf<ElectricityAccountRoom?>(null) }
    var accountInput by rememberSaveable { mutableStateOf(account) }
    var busy by remember { mutableStateOf(false) }
    var loadingAllBuilds by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun fail(message: String) {
        busy = false
        error = message
    }

    fun loadZonesAndPreloadBuildings() {
        busy = true
        error = null
        scope.launchAcademic {
            val loadedZones = repository.zones(accountInput)
            zones = loadedZones
            busy = false
            if (loadedZones.isEmpty()) {
                error = "没有获取到校区列表，请检查网络后重试"
                return@launchAcademic
            }
            loadingAllBuilds = true
            allBuildings = repository.allZoneBuildings(accountInput, loadedZones)
            loadingAllBuilds = false
        }
    }

    LaunchedEffect(Unit) {
        loadZonesAndPreloadBuildings()
    }

    fun selectZoneBuilding(pickedZone: ElectricityArea, pickedBuild: ElectricityArea) {
        zone = pickedZone
        build = pickedBuild
        searchQuery = ""
        step = 2
        busy = true
        error = null
        scope.launchAcademic {
            floors = repository.floors(accountInput, pickedBuild.id, pickedBuild.command)
            busy = false
            if (floors.isEmpty()) fail("没有获取到楼层列表")
        }
    }

    fun choose(item: ElectricityArea) {
        when (step) {
            0 -> {
                zone = item
                searchQuery = ""
                step = 1
                busy = true
                error = null
                scope.launchAcademic {
                    val cached = allBuildings.filter {
                        it.zone.id == item.id && it.zone.command == item.command
                    }.map { it.building }
                    builds = cached.ifEmpty { repository.builds(accountInput, item.id, item.command) }
                    busy = false
                    if (builds.isEmpty()) fail("没有获取到楼栋列表")
                }
            }
            1 -> {
                val z = zone ?: return
                selectZoneBuilding(z, item)
            }
            2 -> {
                floor = item
                searchQuery = ""
                step = 3
                busy = true
                error = null
                scope.launchAcademic {
                    rooms = repository.rooms(accountInput, item.id, item.command)
                    busy = false
                    if (rooms.isEmpty()) fail("没有获取到房间列表")
                }
            }
            3 -> {
                room = item
                searchQuery = ""
                step = 4
                error = null
            }
        }
    }

    fun searchByAccountNum() {
        val num = accountNumQuery.trim()
        if (num.isBlank()) {
            error = "请输入房间电表户号或房间编号"
            return
        }
        busy = true
        error = null
        foundByAccount = null
        scope.launchAcademic {
            val found = repository.accountRoom(accountInput, num)
            busy = false
            if (found == null) {
                error = "未查到该户号对应的房间，可改用「按楼栋选择」搜索西区/楼栋号"
            } else {
                foundByAccount = found
            }
        }
    }

    fun bindSelected() {
        busy = true
        error = null
        scope.launchAcademic {
            if (accountInput.isNotBlank()) {
                container.settings.setElectricityAccount(accountInput)
            }
            val outcome = if (bindMode == BindMode.ACCOUNT_NUM) {
                val target = foundByAccount
                if (target == null) {
                    fail("请先查询房间户号")
                    return@launchAcademic
                }
                repository.bindOrWatchRoom(
                    account = accountInput,
                    zone = target.zoneId?.let { ElectricityArea(it, "", target.command) },
                    build = target.buildId?.let { ElectricityArea(it, "", target.command) },
                    floor = target.floorId?.let { ElectricityArea(it, "", target.command) },
                    room = ElectricityArea(target.roomNum, target.roomName, target.command, target.roomVerify),
                    preferredVerify = target.roomVerify,
                )
            } else {
                val r = room ?: run {
                    fail("请先选择房间")
                    return@launchAcademic
                }
                repository.bindOrWatchRoom(
                    account = accountInput,
                    zone = zone,
                    build = build,
                    floor = floor,
                    room = r,
                )
            }
            when (outcome) {
                is ElectricityBindOutcome.Success -> {
                    busy = false
                    onBound()
                }
                is ElectricityBindOutcome.Failed -> {
                    if (outcome.message.contains("人员信息不存在")) {
                        fail("完美校园没有这个账号，请核对学号，或先在完美校园 App 完成认证")
                    } else {
                        fail(outcome.message)
                    }
                }
                ElectricityBindOutcome.Unavailable -> fail("绑定接口暂时不可用，请稍后再试")
            }
        }
    }

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(if (bindMode == BindMode.TREE && step == 4) "确认绑定" else "绑定宿舍房间") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = accountInput,
                    onValueChange = { accountInput = it.filter(Char::isDigit).take(32) },
                    label = { Text("完美校园账号 / 学号（选填，绑定时使用）") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = bindMode == BindMode.TREE,
                        onClick = {
                            bindModeName = BindMode.TREE.name
                            error = null
                        },
                        label = { Text("按楼栋选择") },
                    )
                    FilterChip(
                        selected = bindMode == BindMode.ACCOUNT_NUM,
                        onClick = {
                            bindModeName = BindMode.ACCOUNT_NUM.name
                            error = null
                        },
                        label = { Text("按户号查找") },
                    )
                }
                if (busy) {
                    CircularProgressIndicator(Modifier.padding(8.dp))
                }
                error?.let {
                    Text(it, color = MaterialTheme.colorScheme.error, fontSize = 12.sp)
                }
                if (bindMode == BindMode.ACCOUNT_NUM) {
                    Row(
                        Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        OutlinedTextField(
                            value = accountNumQuery,
                            onValueChange = { accountNumQuery = it.take(32) },
                            label = { Text("电表户号 / 房间号") },
                            singleLine = true,
                            modifier = Modifier.weight(1f),
                        )
                        OutlinedButton(onClick = ::searchByAccountNum, enabled = !busy) {
                            Text("查询")
                        }
                    }
                    foundByAccount?.let { item ->
                        Text(
                            "已找到：${item.roomName}",
                            color = MaterialTheme.colorScheme.primary,
                            fontSize = 13.sp,
                        )
                    }
                } else {
                    if (step in 0..3) {
                        OutlinedTextField(
                            value = searchQuery,
                            onValueChange = { searchQuery = it.take(30) },
                            placeholder = {
                                Text(
                                    when (step) {
                                        0, 1 -> "搜索校区或楼栋（如 西区三号楼 / 怡馨 / 3#）"
                                        2 -> "筛选楼层"
                                        else -> "筛选房间号（如 301 / 402）"
                                    },
                                    fontSize = 12.sp,
                                )
                            },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    when (step) {
                        0 -> {
                            if (searchQuery.isNotBlank()) {
                                val matched = allBuildings.filter {
                                    ElectricityBuildingSearch.matches(searchQuery, it.zone.name, it.building.name)
                                }
                                GlobalBuildingList(
                                    items = matched,
                                    loading = loadingAllBuilds,
                                    onSelect = { selectZoneBuilding(it.zone, it.building) },
                                )
                            } else {
                                OptionList(
                                    items = zones,
                                    title = "选择校区 / 公寓区",
                                    labelOf = { z -> z.name },
                                    onSelect = ::choose,
                                )
                                if (zones.isEmpty() && !busy) {
                                    TextButton(onClick = ::loadZonesAndPreloadBuildings) {
                                        Text("重新加载校区列表")
                                    }
                                }
                            }
                        }
                        1 -> {
                            val z = zone
                            val currentMatches = builds.filter {
                                ElectricityBuildingSearch.matches(searchQuery, z?.name.orEmpty(), it.name)
                            }
                            if (searchQuery.isNotBlank() && currentMatches.isEmpty() && allBuildings.isNotEmpty()) {
                                val crossZone = allBuildings.filter {
                                    ElectricityBuildingSearch.matches(searchQuery, it.zone.name, it.building.name)
                                }
                                GlobalBuildingList(
                                    items = crossZone,
                                    loading = loadingAllBuilds,
                                    title = "其他校区匹配楼栋",
                                    onSelect = { selectZoneBuilding(it.zone, it.building) },
                                )
                            } else {
                                OptionList(
                                    items = currentMatches,
                                    title = "选择楼栋（${z?.name.orEmpty()}）",
                                    labelOf = { b ->
                                        val hint = ElectricityBuildingSearch.aliasHint(z?.name.orEmpty(), b.name)
                                        if (hint != null) "${b.name}（$hint）" else b.name
                                    },
                                    onSelect = ::choose,
                                )
                            }
                        }
                        2 -> {
                            val zName = zone?.name.orEmpty()
                            val bName = build?.name.orEmpty()
                            if (ElectricityBuildingSearch.isWestBuilding3(zName, bName)) {
                                Text(
                                    "西区三号楼提示：1–3层为男生宿舍，4–6层为女生宿舍",
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    fontSize = 11.sp,
                                )
                            }
                            val filtered = floors.filter {
                                searchQuery.isBlank() || ElectricityBuildingSearch.matches(searchQuery, "", it.name)
                            }
                            OptionList(filtered, "选择楼层（$bName）", { it.name }, ::choose)
                        }
                        3 -> {
                            val filtered = rooms.filter {
                                searchQuery.isBlank() || it.name.contains(searchQuery.trim(), ignoreCase = true)
                            }
                            OptionList(filtered, "选择房间", { it.name }, ::choose)
                        }
                        4 -> Text(
                            listOfNotNull(zone?.name, build?.name, floor?.name, room?.name)
                                .filter { it.isNotBlank() }
                                .joinToString(" · "),
                        )
                    }
                }
            }
        },
        confirmButton = {
            val canConfirm = (bindMode == BindMode.TREE && step == 4) ||
                (bindMode == BindMode.ACCOUNT_NUM && foundByAccount != null)
            if (canConfirm) {
                TextButton(onClick = ::bindSelected, enabled = !busy) { Text("绑定此房间") }
            } else {
                TextButton(onClick = onDismiss, enabled = !busy) { Text("取消") }
            }
        },
        dismissButton = {
            if (bindMode == BindMode.TREE && step in 1..4) {
                TextButton(
                    onClick = {
                        error = null
                        step -= 1
                    },
                    enabled = !busy,
                ) { Text("上一步") }
            } else if (bindMode == BindMode.ACCOUNT_NUM && foundByAccount != null) {
                TextButton(onClick = onDismiss, enabled = !busy) { Text("取消") }
            }
        },
    )
}

@Composable
private fun OptionList(
    items: List<ElectricityArea>,
    title: String,
    labelOf: (ElectricityArea) -> String,
    onSelect: (ElectricityArea) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(title, style = MaterialTheme.typography.labelLarge)
        LazyColumn(Modifier.fillMaxWidth().heightIn(max = 260.dp)) {
            itemsIndexed(items, key = { idx, item -> "${item.command}_${item.id}_$idx" }) { _, item ->
                TextButton(
                    onClick = { onSelect(item) },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(labelOf(item), modifier = Modifier.fillMaxWidth())
                }
            }
        }
    }
}

@Composable
private fun GlobalBuildingList(
    items: List<ElectricityZoneBuilding>,
    loading: Boolean,
    title: String = "匹配楼栋",
    onSelect: (ElectricityZoneBuilding) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(
            if (loading) "$title（正在加载全部校区楼栋…）" else title,
            style = MaterialTheme.typography.labelLarge,
        )
        if (items.isEmpty() && !loading) {
            Text(
                "没有找到匹配的楼栋，可清空搜索逐级查看，或切换到「按户号查找」",
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                fontSize = 12.sp,
            )
        } else {
            LazyColumn(Modifier.fillMaxWidth().heightIn(max = 260.dp)) {
                itemsIndexed(
                    items,
                    key = { idx, item -> "${item.zone.command}_${item.zone.id}_${item.building.id}_$idx" },
                ) { _, item ->
                    TextButton(
                        onClick = { onSelect(item) },
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(item.displayLabel, modifier = Modifier.fillMaxWidth())
                    }
                }
            }
        }
    }
}
