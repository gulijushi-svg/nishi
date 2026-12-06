// CURSOR-OWNED: dorm electricity lookup, building search, and room binding.
import NishiCore
import SwiftUI

struct ElectricityBindView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var account = ""
    @State private var query = ""
    @State private var buildings: [ElectricityZoneBuilding] = []
    @State private var isLoading = false
    @State private var message: String?
    @State private var messageIsError = false

    var body: some View {
        List {
            Section("已绑定") {
                if let rooms = env.electricitySnapshot?.rooms, !rooms.isEmpty {
                    ForEach(rooms) { room in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(room.roomName)
                                .font(.body.weight(.semibold))
                            Text("剩余 \(NishiFormat.score(room.remainingKwh)) 度 · 已用 \(NishiFormat.score(room.usedKwh)) 度")
                                .font(.caption)
                                .foregroundStyle(NishiTheme.inkSecondary)
                        }
                    }
                } else {
                    Text("尚未绑定房间")
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
                Button(isLoading ? "正在查询" : "刷新已绑定房间") {
                    Task { await refreshBoundRooms() }
                }
                .disabled(isLoading)
            }

            Section("户号") {
                TextField("学号或电费户号", text: $account)
                    .keyboardType(.numberPad)
                    .textContentType(.username)
                Text("户号为 4–32 位数字。搜索楼栋可以不填，绑定房间时必填。")
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }

            Section("楼栋搜索") {
                TextField("例如怡馨3号楼、西区三号楼", text: $query)
                    .textInputAutocapitalization(.never)
                Button(isLoading ? "正在搜索" : "搜索楼栋") {
                    Task { await searchBuildings() }
                }
                .disabled(isLoading)
            }

            Section(buildings.isEmpty ? "搜索结果" : "匹配楼栋 \(buildings.count)") {
                if buildings.isEmpty {
                    Text(message ?? "输入楼栋关键字后搜索。留空则列出当前校区的楼栋。")
                        .font(.caption)
                        .foregroundStyle(messageIsError ? NishiTheme.signalRed : NishiTheme.inkSecondary)
                } else {
                    ForEach(buildings) { item in
                        NavigationLink {
                            ElectricityFloorList(account: account, building: item)
                        } label: {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(item.building.name)
                                    .font(.body.weight(.semibold))
                                Text(item.zone.name)
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.inkSecondary)
                            }
                        }
                    }
                }
            }
        }
        .navigationTitle("宿舍电费")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            if account.isEmpty {
                account = env.keychain.loadString(forKey: KeychainKey.electricityAccount)
                    ?? env.schedule?.student.studentId
                    ?? ""
            }
        }
    }

    private func refreshBoundRooms() async {
        let normalized = ElectricityAccount.normalize(account)
        guard !normalized.isEmpty else {
            show("请输入 4–32 位数字户号", error: true)
            return
        }
        isLoading = true
        defer { isLoading = false }
        do {
            let parsed = try await env.electricityService.fetchRooms(account: normalized)
            switch parsed {
            case .success(let snapshot):
                NishiFeatureStore.saveElectricity(env, snapshot)
                persistAccount(normalized)
                show("已更新 \(snapshot.rooms.count) 间宿舍的电量", error: false)
            case .notBound:
                show("这个户号还没有绑定房间", error: true)
            case .roomNotFound:
                show("没有找到房间", error: true)
            case .malformed, .unrecognized:
                show("电费数据暂时无法识别", error: true)
            }
        } catch {
            show(error.localizedDescription, error: true)
        }
    }

    private func searchBuildings() async {
        isLoading = true
        message = nil
        defer { isLoading = false }
        do {
            let zones = try await env.electricityService.zones(account: account)
            var found: [ElectricityZoneBuilding] = []
            for zone in zones {
                let command = zone.command.isEmpty ? ElectricityClient.defaultCommand : zone.command
                let list = try await env.electricityService.buildings(account: account, zoneId: zone.id, command: command)
                for building in list where ElectricityBuildingSearch.matches(query: query, zoneName: zone.name, buildName: building.name) {
                    found.append(ElectricityZoneBuilding(zone: zone, building: building))
                }
            }
            buildings = found
            if found.isEmpty {
                show("没有匹配的楼栋", error: true)
            } else {
                show("找到 \(found.count) 栋楼", error: false)
            }
        } catch {
            buildings = []
            show(error.localizedDescription, error: true)
        }
    }

    private func persistAccount(_ normalized: String) {
        guard !env.isDemoMode else { return }
        try? env.keychain.saveString(normalized, forKey: KeychainKey.electricityAccount)
    }

    private func show(_ text: String, error: Bool) {
        message = text
        messageIsError = error
    }
}

private struct ElectricityFloorList: View {
    @Environment(AppEnvironment.self) private var env
    let account: String
    let building: ElectricityZoneBuilding
    @State private var floors: [ElectricityArea] = []
    @State private var errorMessage: String?
    @State private var isLoading = true

    var body: some View {
        List {
            if let errorMessage {
                Section { NishiBanner(text: errorMessage) }
            }
            Section(building.zone.name) {
                if isLoading {
                    ProgressView("正在读取楼层")
                } else if floors.isEmpty {
                    Text("这栋楼没有返回楼层")
                        .foregroundStyle(NishiTheme.inkSecondary)
                } else {
                    ForEach(floors) { floor in
                        NavigationLink {
                            ElectricityRoomList(account: account, building: building, floor: floor)
                        } label: {
                            Text(floor.name.isEmpty ? "楼层 \(floor.id)" : floor.name)
                        }
                    }
                }
            }
        }
        .navigationTitle(building.building.name)
        .navigationBarTitleDisplayMode(.inline)
        .task {
            await loadFloors()
        }
    }

    private func loadFloors() async {
        isLoading = true
        defer { isLoading = false }
        do {
            let command = building.building.command.isEmpty ? building.zone.command : building.building.command
            floors = try await env.electricityService.floors(
                account: account,
                buildId: building.building.id,
                command: command.isEmpty ? ElectricityClient.defaultCommand : command
            )
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

private struct ElectricityRoomList: View {
    @Environment(AppEnvironment.self) private var env
    let account: String
    let building: ElectricityZoneBuilding
    let floor: ElectricityArea
    @State private var rooms: [ElectricityArea] = []
    @State private var isLoading = true
    @State private var bindingID: Int?
    @State private var message: String?
    @State private var messageIsError = false

    var body: some View {
        List {
            if let message {
                Section {
                    NishiBanner(text: message, tint: messageIsError ? NishiTheme.signalRed : NishiTheme.signalGreen)
                }
            }
            Section(floor.name.isEmpty ? "房间" : floor.name) {
                if isLoading {
                    ProgressView("正在读取房间")
                } else if rooms.isEmpty {
                    Text("这一层没有返回房间")
                        .foregroundStyle(NishiTheme.inkSecondary)
                } else {
                    ForEach(rooms) { room in
                        Button {
                            Task { await bind(room) }
                        } label: {
                            HStack {
                                Text(room.name.isEmpty ? "房间 \(room.id)" : room.name)
                                    .foregroundStyle(NishiTheme.inkPrimary)
                                Spacer()
                                if bindingID == room.id {
                                    ProgressView()
                                } else {
                                    Text("绑定")
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(NishiTheme.accentBlue)
                                }
                            }
                        }
                        .disabled(bindingID != nil)
                    }
                }
            }
        }
        .navigationTitle("选择房间")
        .navigationBarTitleDisplayMode(.inline)
        .task { await loadRooms() }
    }

    private func loadRooms() async {
        isLoading = true
        defer { isLoading = false }
        do {
            let command = commandName
            rooms = try await env.electricityService.rooms(account: account, floorId: floor.id, command: command)
        } catch {
            message = error.localizedDescription
            messageIsError = true
        }
    }

    private func bind(_ room: ElectricityArea) async {
        let normalized = ElectricityAccount.normalize(account)
        guard !normalized.isEmpty else {
            message = "请返回上一页填写 4–32 位数字户号"
            messageIsError = true
            return
        }
        let roomNum = room.id > 0 ? room.id : (Int(room.name.filter(\.isNumber)) ?? 0)
        guard roomNum > 0 else {
            message = "这个房间没有可用的房间号"
            messageIsError = true
            return
        }
        bindingID = room.id
        defer { bindingID = nil }
        do {
            let outcome = try await env.electricityService.bindRoom(
                account: normalized,
                zoneId: building.zone.id,
                buildId: building.building.id,
                floorId: floor.id,
                roomNum: roomNum,
                command: commandName
            )
            switch outcome {
            case .success(let roomName):
                message = "已绑定 \(roomName)"
                messageIsError = false
                if !env.isDemoMode {
                    try? env.keychain.saveString(normalized, forKey: KeychainKey.electricityAccount)
                }
                try await refreshAfterBind(account: normalized, room: room)
            case .failed(let text):
                message = text.isEmpty ? "绑定失败" : text
                messageIsError = true
            case .unavailable:
                message = "电费绑定服务暂时不可用"
                messageIsError = true
            }
        } catch {
            message = error.localizedDescription
            messageIsError = true
        }
    }

    private func refreshAfterBind(account: String, room: ElectricityArea) async throws {
        let listed = try await env.electricityService.fetchRooms(account: account)
        if case .success(let snapshot) = listed {
            NishiFeatureStore.saveElectricity(env, snapshot)
            return
        }
        let verify = room.roomVerify
        guard !verify.isEmpty else { return }
        let detail = try await env.electricityService.roomDetail(account: account, roomVerify: verify)
        if case .success(let snapshot) = detail {
            NishiFeatureStore.saveElectricity(env, snapshot)
        }
    }

    private var commandName: String {
        let command = floor.command.isEmpty ? building.building.command : floor.command
        return command.isEmpty ? ElectricityClient.defaultCommand : command
    }
}
