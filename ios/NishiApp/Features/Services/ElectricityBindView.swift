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
    @State private var showRebind = false
    @State private var heroRoomID: String?

    private var rooms: [ElectricityRoom] { env.electricitySnapshot?.rooms ?? [] }

    private var heroRoom: ElectricityRoom? {
        if let heroRoomID, let match = rooms.first(where: { $0.id == heroRoomID }) {
            return match
        }
        return rooms.first
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let room = heroRoom {
                    heroCard(room)
                    if rooms.count > 1 {
                        roomPicker
                    }
                    Button {
                        showRebind = true
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 4) {
                                Text("楼栋搜索与更换宿舍")
                                    .font(.body.weight(.semibold))
                                    .foregroundStyle(NishiTheme.inkPrimary)
                                Text("已绑定的宿舍留在上面，换绑从这里进入")
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.inkSecondary)
                            }
                            Spacer()
                            Image(systemName: "chevron.right")
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(NishiTheme.inkTertiary)
                        }
                        .padding(18)
                        .nishiCard(cornerRadius: 20)
                    }
                    .buttonStyle(.plain)
                } else {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("绑定宿舍电费")
                            .font(.title3.weight(.bold))
                        Text("搜索楼栋并选择房间。绑定后，这里会改成余电卡片。")
                            .font(.subheadline)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                    .padding(18)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .nishiCard(cornerRadius: 20)
                    bindForm
                }
                if heroRoom != nil, let message {
                    NishiBanner(text: message, tint: messageIsError ? NishiTheme.signalRed : NishiTheme.inkSecondary)
                }
            }
            .padding(16)
        }
        .background(NishiTheme.canvasBackground)
        .navigationTitle("宿舍电费")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $showRebind) {
            NavigationStack {
                ScrollView {
                    bindForm
                        .padding(16)
                }
                .background(NishiTheme.canvasBackground)
                .navigationTitle("更换宿舍")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("完成") { showRebind = false }
                    }
                }
            }
            .environment(env)
        }
        .onAppear {
            if account.isEmpty {
                account = env.keychain.loadString(forKey: KeychainKey.electricityAccount)
                    ?? env.schedule?.student.studentId
                    ?? ""
            }
        }
    }

    private func heroCard(_ room: ElectricityRoom) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top, spacing: 12) {
                NishiIconBadge(systemName: "bolt.fill", tint: NishiTheme.signalOrange, size: 42)
                VStack(alignment: .leading, spacing: 4) {
                    Text(campusServiceRoomTitle(room.roomName))
                        .font(.headline)
                        .foregroundStyle(NishiTheme.inkPrimary)
                        .fixedSize(horizontal: false, vertical: true)
                    Text("剩余电量")
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
                Spacer(minLength: 8)
                NishiStatusPill(
                    text: room.isPoweredOn ? "供电" : "断电",
                    tint: room.isPoweredOn ? NishiTheme.signalGreen : NishiTheme.signalRed
                )
            }
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(NishiFormat.score(room.remainingKwh))
                    .font(.system(size: 48, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(NishiTheme.inkPrimary)
                Text("度")
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
            HStack {
                Text("已用 \(NishiFormat.score(room.usedKwh)) 度")
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
                Spacer()
                if let fetched = env.electricitySnapshot?.fetchedAt, fetched > 0 {
                    Text(NishiFormat.dateTime(millis: fetched))
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkTertiary)
                }
                Button {
                    Task { await refreshBoundRooms() }
                } label: {
                    Image(systemName: "arrow.clockwise")
                        .font(.body.weight(.semibold))
                        .frame(width: 36, height: 36)
                }
                .buttonStyle(.bordered)
                .disabled(isLoading)
                .accessibilityLabel("刷新余电")
            }
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .nishiCard(cornerRadius: 20)
    }

    private var roomPicker: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(rooms) { room in
                    let selected = room.id == heroRoom?.id
                    Button {
                        heroRoomID = room.id
                    } label: {
                        Text(campusServiceRoomTitle(room.roomName))
                            .font(.caption.weight(.semibold))
                            .lineLimit(1)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                            .foregroundStyle(selected ? NishiTheme.inkPrimary : NishiTheme.inkSecondary)
                            .background(selected ? NishiTheme.secondarySurface : NishiTheme.cardBackground, in: Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private var bindForm: some View {
        VStack(alignment: .leading, spacing: 16) {
            if let message {
                NishiBanner(text: message, tint: messageIsError ? NishiTheme.signalRed : NishiTheme.inkSecondary)
            }
            VStack(alignment: .leading, spacing: 8) {
                Text("户号")
                    .font(.headline)
                TextField("学号或电费户号", text: $account)
                    .keyboardType(.numberPad)
                    .textContentType(.username)
                    .padding(14)
                    .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                Text("户号为 4–32 位数字。搜索楼栋可以不填，绑定房间时必填。")
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
                Button(isLoading ? "正在查询" : "查询已绑定房间") {
                    Task { await refreshBoundRooms() }
                }
                .buttonStyle(.bordered)
                .disabled(isLoading)
            }
            .padding(18)
            .nishiCard(cornerRadius: 20)

            VStack(alignment: .leading, spacing: 8) {
                Text("楼栋搜索")
                    .font(.headline)
                TextField("例如怡馨3号楼、西区三号楼", text: $query)
                    .textInputAutocapitalization(.never)
                    .padding(14)
                    .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                Button(isLoading ? "正在搜索" : "搜索楼栋") {
                    Task { await searchBuildings() }
                }
                .buttonStyle(.borderedProminent)
                .disabled(isLoading)
            }
            .padding(18)
            .nishiCard(cornerRadius: 20)

            VStack(alignment: .leading, spacing: 10) {
                Text(buildings.isEmpty ? "搜索结果" : "匹配楼栋 \(buildings.count)")
                    .font(.headline)
                if buildings.isEmpty {
                    Text("输入楼栋关键字后搜索。留空则列出当前校区的楼栋。")
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                } else {
                    ForEach(buildings) { item in
                        NavigationLink {
                            ElectricityFloorList(account: account, building: item)
                        } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(item.building.name)
                                        .font(.body.weight(.semibold))
                                        .foregroundStyle(NishiTheme.inkPrimary)
                                    Text(item.zone.name)
                                        .font(.caption)
                                        .foregroundStyle(NishiTheme.inkSecondary)
                                }
                                Spacer()
                                Image(systemName: "chevron.right")
                                    .font(.footnote.weight(.semibold))
                                    .foregroundStyle(NishiTheme.inkTertiary)
                            }
                            .padding(.vertical, 6)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .nishiCard(cornerRadius: 20)
        }
    }

    private func refreshBoundRooms() async {
        let epoch = env.sessionEpoch
        let normalized = ElectricityAccount.normalize(account)
        let watched = env.isDemoMode ? [] : WatchedElectricityStore.all()
        guard !normalized.isEmpty || !watched.isEmpty else {
            show("请输入 4–32 位数字户号", error: true)
            return
        }
        isLoading = true
        defer { isLoading = false }
        guard let merged = await ElectricityRoomRefresh.merged(
            service: env.electricityService,
            account: normalized,
            previous: env.electricitySnapshot?.rooms ?? [],
            watched: watched,
            queryServer: !normalized.isEmpty,
            stillCurrent: { epoch == env.sessionEpoch && !Task.isCancelled }
        ) else { return }
        NishiFeatureStore.saveElectricity(
            env,
            ElectricitySnapshot(rooms: merged.rooms, fetchedAt: Int64(Date().timeIntervalSince1970 * 1000))
        )
        if !normalized.isEmpty, let warning = persistAccount(normalized) {
            show(warning, error: true)
            return
        }
        switch merged.server {
        case .some(.success):
            show("已更新 \(merged.rooms.count) 间宿舍的电量", error: false)
        case .some(.notBound) where merged.rooms.isEmpty:
            show("这个户号还没有绑定房间", error: true)
        case .some(.roomNotFound) where merged.rooms.isEmpty:
            show("没有找到房间", error: true)
        case .some(.malformed), .some(.unrecognized):
            show(merged.rooms.isEmpty ? "电费数据暂时无法识别" : "已更新本地关注的 \(merged.rooms.count) 间宿舍", error: merged.rooms.isEmpty)
        case .some(.notBound), .some(.roomNotFound), .none:
            if merged.rooms.isEmpty, let text = merged.serverError {
                show(text, error: true)
            } else if !watched.isEmpty {
                show("已更新本地关注的 \(merged.rooms.count) 间宿舍", error: false)
            } else if let text = merged.serverError {
                show(text, error: true)
            }
        }
    }

    private func searchBuildings() async {
        let epoch = env.sessionEpoch
        isLoading = true
        message = nil
        defer { isLoading = false }
        let zones: [ElectricityArea]
        do {
            zones = try await env.electricityService.zones(account: account)
        } catch {
            if nishiIsCancellation(error) || epoch != env.sessionEpoch { return }
            show(error.localizedDescription, error: true)
            return
        }
        guard epoch == env.sessionEpoch else { return }
        var found: [ElectricityZoneBuilding] = []
        var seen = Set<String>()
        var skippedZone = false
        for zone in zones {
            for command in electricityCommands(zone.command) {
                do {
                    let list = try await env.electricityService.buildings(account: account, zoneId: zone.id, command: command)
                    guard epoch == env.sessionEpoch else { return }
                    let taggedZone = ElectricityArea(id: zone.id, name: zone.name, command: command, roomVerify: zone.roomVerify)
                    for building in list where ElectricityBuildingSearch.matches(query: query, zoneName: zone.name, buildName: building.name) {
                        let item = ElectricityZoneBuilding(zone: taggedZone, building: building)
                        if seen.insert(item.id).inserted {
                            found.append(item)
                        }
                    }
                } catch {
                    if nishiIsCancellation(error) { return }
                    skippedZone = true
                }
            }
        }
        guard epoch == env.sessionEpoch else { return }
        buildings = found
        if found.isEmpty {
            show(skippedZone ? "部分校区查询失败，没有匹配的楼栋" : "没有匹配的楼栋", error: true)
        } else if skippedZone {
            show("找到 \(found.count) 栋楼，失败的校区已跳过", error: false)
        } else {
            show("找到 \(found.count) 栋楼", error: false)
        }
    }

    private func electricityCommands(_ primary: String) -> [String] {
        let first = primary.isEmpty ? ElectricityClient.defaultCommand : primary
        let alternate = "OWNWaterElecService"
        return first == alternate ? [first] : [first, alternate]
    }

    private func persistAccount(_ normalized: String) -> String? {
        guard !env.isDemoMode else { return nil }
        return NishiKeychainWrite.save(env, normalized, forKey: KeychainKey.electricityAccount)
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
        let epoch = env.sessionEpoch
        defer { bindingID = nil }
        let outcome: ElectricityBindOutcome
        do {
            outcome = try await env.electricityService.bindRoom(
                account: normalized,
                zoneId: building.zone.id,
                buildId: building.building.id,
                floorId: floor.id,
                roomNum: roomNum,
                command: commandName
            )
        } catch {
            if nishiIsCancellation(error) || epoch != env.sessionEpoch { return }
            outcome = .unavailable
        }
        guard epoch == env.sessionEpoch else { return }
        switch outcome {
        case .success(let roomName):
            let warning = persistAccount(normalized)
            message = warning.map { "已绑定 \(roomName)。\($0)" } ?? "已绑定 \(roomName)"
            messageIsError = warning != nil
            await refreshAfterBind(account: normalized, room: room, epoch: epoch)
        case .failed(let text):
            if await watchRoom(account: normalized, room: room, epoch: epoch) { return }
            message = text.isEmpty ? "绑定失败" : text
            messageIsError = true
        case .unavailable:
            if await watchRoom(account: normalized, room: room, epoch: epoch) { return }
            message = "电费绑定服务暂时不可用，也没有读到房间电表"
            messageIsError = true
        }
    }

    private func watchRoom(account: String, room: ElectricityArea, epoch: Int) async -> Bool {
        for candidate in roomVerifyCandidates(room) {
            let parsed = try? await env.electricityService.roomDetail(account: account, roomVerify: candidate)
            guard epoch == env.sessionEpoch else { return false }
            guard case .success(let snapshot)? = parsed, let matched = snapshot.rooms.first else { continue }
            var rooms = env.electricitySnapshot?.rooms ?? []
            let verify = matched.roomVerify.isEmpty ? candidate : matched.roomVerify
            rooms.removeAll { $0.roomVerify == verify && !verify.isEmpty }
            let stored = ElectricityRoom(
                roomName: matched.roomName.isEmpty ? room.name : matched.roomName,
                usedKwh: matched.usedKwh,
                remainingKwh: matched.remainingKwh,
                isPoweredOn: matched.isPoweredOn,
                roomVerify: verify
            )
            if !env.isDemoMode {
                WatchedElectricityStore.remember(verify: verify, name: stored.roomName)
            }
            rooms.append(stored)
            guard epoch == env.sessionEpoch else { return false }
            NishiFeatureStore.saveElectricity(
                env,
                ElectricitySnapshot(rooms: rooms, fetchedAt: Int64(Date().timeIntervalSince1970 * 1000))
            )
            let warning = persistAccount(account)
            message = warning.map { "已关注 \(stored.roomName)，重启后仍可查询。\($0)" } ?? "已关注 \(stored.roomName)，重启后仍可查询"
            messageIsError = warning != nil
            return true
        }
        return false
    }

    private func roomVerifyCandidates(_ room: ElectricityArea) -> [String] {
        var values: [String] = []
        func add(_ value: String) {
            let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty, !values.contains(trimmed) else { return }
            values.append(trimmed)
        }
        add(room.roomVerify)
        let cleaned = room.name.replacingOccurrences(of: "房间", with: "").trimmingCharacters(in: .whitespacesAndNewlines)
        for key in [cleaned, String(room.id)] where !key.isEmpty {
            add("\(building.zone.id)-\(building.building.id)--\(floor.id)-\(key)")
            add("\(building.zone.id)-\(building.building.id)-\(floor.id)-\(key)")
        }
        return values
    }

    private func refreshAfterBind(account: String, room: ElectricityArea, epoch: Int) async {
        let watched = env.isDemoMode ? [] : WatchedElectricityStore.all()
        guard let merged = await ElectricityRoomRefresh.merged(
            service: env.electricityService,
            account: account,
            previous: env.electricitySnapshot?.rooms ?? [],
            watched: watched,
            queryServer: true,
            stillCurrent: { epoch == env.sessionEpoch && !Task.isCancelled }
        ) else { return }
        if case .some(.success) = merged.server {
            NishiFeatureStore.saveElectricity(
                env,
                ElectricitySnapshot(rooms: merged.rooms, fetchedAt: Int64(Date().timeIntervalSince1970 * 1000))
            )
            return
        }
        _ = await watchRoom(account: account, room: room, epoch: epoch)
    }

    private func persistAccount(_ normalized: String) -> String? {
        guard !env.isDemoMode else { return nil }
        return NishiKeychainWrite.save(env, normalized, forKey: KeychainKey.electricityAccount)
    }

    private var commandName: String {
        let command = floor.command.isEmpty ? building.building.command : floor.command
        return command.isEmpty ? ElectricityClient.defaultCommand : command
    }
}

struct WatchedElectricityRoom: Equatable {
    var verify: String
    var name: String
}

enum WatchedElectricityStore {
    private struct Record: Codable {
        var roomVerify: String
        var roomName: String
    }

    private static let key = "nishi.electricity.watchedRooms"

    static func all() -> [WatchedElectricityRoom] {
        guard let data = UserDefaults.standard.data(forKey: key),
              let records = try? JSONDecoder().decode([Record].self, from: data) else { return [] }
        return records.map { WatchedElectricityRoom(verify: $0.roomVerify, name: $0.roomName) }
    }

    static func remember(verify: String, name: String) {
        let trimmed = verify.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        var records = all().map { Record(roomVerify: $0.verify, roomName: $0.name) }
        records.removeAll { $0.roomVerify == trimmed }
        records.append(Record(roomVerify: trimmed, roomName: name))
        if let data = try? JSONEncoder().encode(records) {
            UserDefaults.standard.set(data, forKey: key)
        }
    }
}

enum ElectricityRoomRefresh {
    struct Outcome {
        var rooms: [ElectricityRoom]
        var server: ElectricityParseResult?
        var serverError: String?
    }

    static func merged(
        service: any ElectricityServicing,
        account: String,
        previous: [ElectricityRoom],
        watched: [WatchedElectricityRoom],
        queryServer: Bool,
        stillCurrent: () -> Bool
    ) async -> Outcome? {
        var base = previous
        var server: ElectricityParseResult?
        var serverError: String?
        if queryServer && !account.isEmpty {
            do {
                let parsed = try await service.fetchRooms(account: account)
                guard stillCurrent() else { return nil }
                server = parsed
                if case .success(let snapshot) = parsed {
                    base = snapshot.rooms
                }
            } catch {
                if nishiIsCancellation(error) || !stillCurrent() { return nil }
                serverError = error.localizedDescription
            }
        }
        var missed: [String] = []
        for item in watched {
            guard stillCurrent() else { return nil }
            let parsed = try? await service.roomDetail(account: account, roomVerify: item.verify)
            guard stillCurrent() else { return nil }
            if case .success(let snapshot)? = parsed, let matched = snapshot.rooms.first {
                let verify = matched.roomVerify.isEmpty ? item.verify : matched.roomVerify
                let room = ElectricityRoom(
                    roomName: matched.roomName.isEmpty ? item.name : matched.roomName,
                    usedKwh: matched.usedKwh,
                    remainingKwh: matched.remainingKwh,
                    isPoweredOn: matched.isPoweredOn,
                    roomVerify: verify
                )
                if let index = base.firstIndex(where: { $0.roomVerify == verify || $0.roomVerify == item.verify }) {
                    base[index] = room
                } else {
                    base.append(room)
                }
            } else {
                missed.append(item.verify)
            }
        }
        if case .some(.success) = server {
            for verify in missed where !base.contains(where: { $0.roomVerify == verify }) {
                if let old = previous.first(where: { $0.roomVerify == verify }) {
                    base.append(old)
                }
            }
        }
        guard stillCurrent() else { return nil }
        return Outcome(rooms: base, server: server, serverError: serverError)
    }
}

fileprivate func campusServiceRoomTitle(_ raw: String) -> String {
    var parts = raw
        .split(separator: "_", omittingEmptySubsequences: true)
        .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
        .filter { !$0.isEmpty }
    guard !parts.isEmpty else { return raw }
    if var last = parts.last, last.hasSuffix("房间") {
        last = String(last.dropLast(2)).trimmingCharacters(in: .whitespacesAndNewlines)
        if last.isEmpty {
            parts.removeLast()
        } else {
            parts[parts.count - 1] = last
        }
    }
    return parts.joined(separator: " · ")
}
