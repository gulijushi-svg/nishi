import Foundation
import NishiCore
import Observation

enum ExpressTab: String, CaseIterable, Identifiable, Hashable, Sendable {
    case wait
    case transit
    case picked

    var id: String { rawValue }

    var label: String {
        switch self {
        case .wait: return "待取件"
        case .transit: return "运输中"
        case .picked: return "已签收"
        }
    }
}

struct StationGroup: Identifiable, Equatable, Sendable {
    let stationName: String
    let items: [ExpressItem]

    var id: String { stationName }
}

struct ExpressUiState: Equatable {
    var loading: Bool = false
    var crossLookup: Bool = false
    var loggedInPlatforms: Set<PickupPlatform> = []
    var stations: [StationGroup] = []
    var inTransit: [StationGroup] = []
    var picked: [StationGroup] = []
    var tab: ExpressTab = .wait
    var error: String?
    var partialError: String?

    // Detail sheet
    var detailFor: ExpressItem?
    var detail: ExpressDetail?
    var detailLoading: Bool = false
    var detailError: String?

    // Waybill search
    var searching: Bool = false
    var lastSearchedNo: String?
    var searchNotice: String?
    var searchResult: PickupCode?
    var needSuffixFor: String?
    var needSuffixPlatform: PickupPlatform?
    var searchSuggestLogin: Bool = false

    // Local pasted/manual pickup codes
    var smsPickups: [SmsPickup] = []
    var smsPickedIds: Set<String> = []
    var showingOfflineCache: Bool = false

    var waitCount: Int {
        stations.reduce(0) { $0 + $1.items.count }
            + smsPickups.filter { !smsPickedIds.contains($0.id) }.count
    }

    var transitCount: Int {
        inTransit.reduce(0) { $0 + $1.items.count }
    }

    var pickedCount: Int {
        picked.reduce(0) { $0 + $1.items.count }
            + smsPickups.filter { smsPickedIds.contains($0.id) }.count
    }

    func count(for tab: ExpressTab) -> Int {
        switch tab {
        case .wait: return waitCount
        case .transit: return transitCount
        case .picked: return pickedCount
        }
    }
}

extension ExpressItem {
    func updating(
        station: String? = nil,
        stationAddress: String?? = nil,
        trackingNo: String?? = nil,
        pickupCode: String?? = nil,
        pickupCodeSource: PickupPlatform?? = nil,
        summary: String?? = nil,
        imageUrl: String?? = nil,
        status: ExpressStatus? = nil,
        arrivedAt: Int64?? = nil,
        fetchDeadline: Int64?? = nil,
        raw: String?? = nil
    ) -> ExpressItem {
        ExpressItem(
            id: id,
            platform: platform,
            station: station ?? self.station,
            stationAddress: stationAddress ?? self.stationAddress,
            trackingNo: trackingNo ?? self.trackingNo,
            pickupCode: pickupCode ?? self.pickupCode,
            pickupCodeSource: pickupCodeSource ?? self.pickupCodeSource,
            summary: summary ?? self.summary,
            imageUrl: imageUrl ?? self.imageUrl,
            status: status ?? self.status,
            arrivedAt: arrivedAt ?? self.arrivedAt,
            fetchDeadline: fetchDeadline ?? self.fetchDeadline,
            raw: raw ?? self.raw
        )
    }

    var isClosedStatus: Bool {
        status == .picked || status == .timeout
    }

    func withoutPickupCode(status newStatus: ExpressStatus? = nil) -> ExpressItem {
        updating(pickupCode: .some(nil), pickupCodeSource: .some(nil), status: newStatus ?? status)
    }
}

/// Multi-platform package aggregation, waybill lookup, detail caching, and local paste/manual pickup ViewModel.
/// 1:1 port of Android `ExpressViewModel.kt`.
@MainActor
@Observable
final class PickupExpressViewModel {
    private nonisolated static let maxPages = 3
    private nonisolated static let pageSize = 10
    private nonisolated static let keyCrossLookup = "cross_lookup"
    private nonisolated static let keyTracked = "tracked_nos"
    private nonisolated static let keyPickupChannels = "pickup_channels"
    private nonisolated static let keyPickedOverrides = "picked_overrides"
    private nonisolated static let keyDeletedNos = "deleted_nos"
    private nonisolated static let detailCacheTTLTransitMs: Int64 = 60_000
    private nonisolated static let detailCacheTTLTerminalMs: Int64 = 24 * 60 * 60 * 1_000
    private nonisolated static let overridesMax = 200
    private nonisolated static let deletedMax = 300
    private nonisolated static let packagePlatforms: Set<PickupPlatform> = [.sf, .taobao, .pdd]
    private nonisolated static let platformOrder: [PickupPlatform] = [.sf, .taobao, .pdd]
    private nonisolated static let fallbackOrder: [PickupPlatform] = [.taobao, .pdd, .sf]

    private(set) var ui: ExpressUiState

    @ObservationIgnored private let registry: PickupPlatformRegistry
    @ObservationIgnored private let sessionRepo: PickupSessionRepository
    @ObservationIgnored private let store: any ExpressLocalStoring
    @ObservationIgnored private let nowMs: @MainActor () -> Int64

    @ObservationIgnored private var tracked: [String: PickupPlatform] = [:]
    @ObservationIgnored private nonisolated let tasks = PickupTaskBag()

    private var refreshTask: Task<Void, Never>? {
        get { tasks.task(forKey: "refresh") }
        set { tasks.set(newValue, forKey: "refresh") }
    }
    private var searchTask: Task<Void, Never>? {
        get { tasks.task(forKey: "search") }
        set { tasks.set(newValue, forKey: "search") }
    }
    private var detailTask: Task<Void, Never>? {
        get { tasks.task(forKey: "detail") }
        set { tasks.set(newValue, forKey: "detail") }
    }
    private var sessionStreamTask: Task<Void, Never>? {
        get { tasks.task(forKey: "sessionStream") }
        set { tasks.set(newValue, forKey: "sessionStream") }
    }
    private var storeUpdatesTask: Task<Void, Never>? {
        get { tasks.task(forKey: "storeUpdates") }
        set { tasks.set(newValue, forKey: "storeUpdates") }
    }

    @ObservationIgnored private var detailCache: [String: (timestamp: Int64, detail: ExpressDetail)] = [:]
    @ObservationIgnored private var rawItems: [PickupPlatform: [ExpressItem]] = [:]
    @ObservationIgnored private var lastRefreshAt: Int64 = 0
    @ObservationIgnored private var refreshGeneration: UInt64 = 0
    @ObservationIgnored private var detailGeneration: UInt64 = 0
    @ObservationIgnored private var searchGeneration: UInt64 = 0

    init(
        registry: PickupPlatformRegistry,
        sessionRepo: PickupSessionRepository,
        store: any ExpressLocalStoring,
        nowMs: (@MainActor () -> Int64)? = nil,
        autoRefresh: Bool = true
    ) {
        self.registry = registry
        self.sessionRepo = sessionRepo
        self.store = store
        self.nowMs = nowMs ?? { PickupClock.nowMs() }
        self.ui = ExpressUiState(crossLookup: !store.read(key: Self.keyCrossLookup).isEmpty)
        self.tracked = loadTracked()
        saveTracked(self.tracked)
        restoreOfflineCacheIfAvailable()
        loadSmsPickups()
        startObservingSession()
        startObservingLocalStore()
        if autoRefresh {
            refresh(force: true)
        }
    }

    convenience init(graph: PickupGraph, autoRefresh: Bool = true) {
        self.init(
            registry: graph.registry,
            sessionRepo: graph.session,
            store: graph.localStore,
            autoRefresh: autoRefresh
        )
    }

    deinit {
        tasks.cancelAll()
    }

    func setTab(_ tab: ExpressTab) {
        ui.tab = tab
    }

    func setCrossLookup(_ enabled: Bool) {
        guard enabled != ui.crossLookup else { return }
        store.write(key: Self.keyCrossLookup, values: enabled ? ["yes"] : [])
        ui.crossLookup = enabled
        refreshTask?.cancel()
        refreshTask = nil
        refresh(force: true)
    }

    func clearSearchResult() {
        ui.lastSearchedNo = nil
        ui.searchResult = nil
        ui.searchNotice = nil
        ui.searchSuggestLogin = false
    }

    func clearSearch() {
        searchGeneration &+= 1
        searchTask?.cancel()
        searchTask = nil
        ui.searching = false
        ui.lastSearchedNo = nil
        ui.searchResult = nil
        ui.searchNotice = nil
        ui.needSuffixFor = nil
        ui.needSuffixPlatform = nil
        ui.searchSuggestLogin = false
    }

    // MARK: - Refresh

    func refresh(force: Bool = false) {
        if let refreshTask, !refreshTask.isCancelled, ui.loading {
            if !force { return }
            refreshTask.cancel()
        }
        let now = nowMs()
        if !force && lastRefreshAt > 0 && now >= lastRefreshAt && (now - lastRefreshAt) < 30_000 {
            return
        }
        lastRefreshAt = now
        loadSmsPickups()

        let creds = sessionRepo.credentials
        let loggedIn = Set(creds.keys.filter { Self.packagePlatforms.contains($0) })
        if loggedIn.isEmpty {
            ui.loading = false
            ui.error = nil
            ui.partialError = nil
            ui.loggedInPlatforms = []
            return
        }

        let silent = !force && !ui.stations.isEmpty
        ui.loading = !silent
        ui.error = nil
        ui.partialError = nil
        ui.loggedInPlatforms = loggedIn
        ui.searchResult = nil
        ui.searchNotice = nil

        refreshGeneration &+= 1
        let gen = refreshGeneration
        refreshTask?.cancel()
        refreshTask = Task { @MainActor [weak self] in
            guard let self else { return }
            await self.runRefresh(gen: gen, silent: silent, creds: creds)
        }
    }

    func refreshAndWait(force: Bool = true) async {
        refresh(force: force)
        await refreshTask?.value
    }

    private func runRefresh(gen: UInt64, silent: Bool, creds: [PickupPlatform: PickupCredential]) async {
        rawItems.removeAll()
        var errors: [String] = []
        var unavailable = Set<PickupPlatform>()

        await withTaskGroup(of: (PickupPlatform, Result<[ExpressItem], Error>).self) { group in
            for platform in Self.platformOrder {
                guard let cred = creds[platform], let adapter = registry.adapter(for: platform) else { continue }
                group.addTask {
                    do {
                        var collected: [ExpressItem] = []
                        for page in 1...Self.maxPages {
                            try Task.checkCancellation()
                            let batch = try await adapter.fetchExpressList(cred: cred, page: page)
                            try Task.checkCancellation()
                            collected.append(contentsOf: batch)
                            if batch.count < Self.pageSize { break }
                        }
                        return (platform, .success(collected))
                    } catch {
                        return (platform, .failure(error))
                    }
                }
            }

            for await (platform, result) in group {
                guard !Task.isCancelled, gen == refreshGeneration else { return }
                guard let cred = creds[platform] else { continue }
                switch result {
                case .success(let items):
                    guard sessionRepo.isCurrent(cred) else { continue }
                    sessionRepo.markChecked(cred, alive: true)
                    rawItems[platform] = items
                    publishPartial()
                case .failure(let error):
                    if error is CancellationError { return }
                    unavailable.insert(platform)
                    let label = platform.label
                    switch error {
                    case PlatformError.needRelogin:
                        sessionRepo.markChecked(cred, alive: false)
                        clearUnavailablePlatform(platform)
                        errors.append("\(label)登录已失效，请重新登录")
                    case PlatformError.needActivate:
                        clearUnavailablePlatform(platform)
                        errors.append(stationAuthorizationNotice(platform))
                    case PlatformError.rateLimited:
                        errors.append("\(label)请求过于频繁，请稍后再试")
                    default:
                        errors.append("\(label)加载失败，请稍后重试")
                    }
                }
            }
        }

        guard !Task.isCancelled, gen == refreshGeneration else { return }
        await finalizeRefresh(gen: gen, silent: silent, creds: creds, errors: errors, unavailable: unavailable)
        loadSmsPickups()
    }

    private func clearUnavailablePlatform(_ platform: PickupPlatform) {
        rawItems[platform] = []
        let prefix = "\(platform.rawValue):"
        detailCache = detailCache.filter { !$0.key.hasPrefix(prefix) }
        if let current = ui.detailFor, current.platform == platform || current.pickupCodeSource == platform {
            dismissDetail()
        }
        publishPartial()
    }

    private func publishPartial() {
        let latest = Self.platformOrder.flatMap { rawItems[$0] ?? [] }
        let known = Set(latest.compactMap { $0.trackingNo?.uppercased() })
        let existingItems = (ui.stations + ui.inTransit + ui.picked).flatMap(\.items)
        let pending = existingItems.filter { item in
            let platformReturned = rawItems[item.platform] != nil
            let trackingSeen = item.trackingNo.map { known.contains($0.uppercased()) } ?? false
            let sourceReturned = item.pickupCodeSource.map { rawItems[$0] != nil } ?? false
            return !platformReturned && !trackingSeen && !sourceReturned
        }
        let (wait, transit, picked) = segmentsOf(dedupeByTrackingNo(latest + pending))
        ui.loading = true
        ui.stations = groupByStation(wait)
        ui.inTransit = groupByStation(transit)
        ui.picked = groupByStation(picked)
        if let searched = ui.lastSearchedNo,
           picked.contains(where: { ($0.trackingNo ?? $0.id).caseInsensitiveCompare(searched) == .orderedSame }) {
            clearSearch()
        }
        if !ui.smsPickups.isEmpty {
            loadSmsPickups()
        }
    }

    private func finalizeRefresh(
        gen: UInt64,
        silent: Bool,
        creds: [PickupPlatform: PickupCredential],
        errors: [String],
        unavailable: Set<PickupPlatform>
    ) async {
        let deduped = dedupeByTrackingNo(Self.platformOrder.flatMap { rawItems[$0] ?? [] })
        var blocked = unavailable
        var needsAuthorization = Set<PickupPlatform>()
        let completed: [ExpressItem]
        if ui.crossLookup {
            completed = await backfillPickupCodes(
                items: deduped,
                creds: creds,
                unavailable: &blocked,
                needsAuthorization: &needsAuthorization
            )
        } else {
            completed = deduped
        }
        guard !Task.isCancelled, gen == refreshGeneration else { return }

        let byNo = Dictionary(uniqueKeysWithValues: completed.compactMap { item in
            item.trackingNo.map { ($0, item) }
        })
        var trackedItems: [ExpressItem] = []
        var toRemove = Set<String>()
        let excluded = Set(loadOverrides().keys).union(loadDeleted().keys).union(pickedMessageNumbers())

        for (no, plat) in tracked {
            if excluded.contains(no) {
                toRemove.insert(no)
                continue
            }
            if let inList = byNo[no] {
                if inList.isClosedStatus { toRemove.insert(no) }
                continue
            }
            guard let cred = creds[plat], let adapter = registry.adapter(for: plat) else { continue }
            if blocked.contains(plat) || (plat == .sf && cred.extra["mimp"] == "1") { continue }
            guard WaybillNumbers.isComplete(no) else { continue }
            do {
                let rawCode = try await adapter.lookupAfterList(cred: cred, expressId: no)
                guard !Task.isCancelled, gen == refreshGeneration else { return }
                guard let code = PickupCodes.match(rawCode, no: no, platform: plat) else { continue }
                guard tracked[no] == plat else { continue }
                trackedItems.append(ExpressItem(
                    id: no,
                    platform: plat,
                    station: "跟踪单号",
                    trackingNo: no,
                    pickupCode: code.code
                ))
            } catch is CancellationError {
                return
            } catch PlatformError.rateLimited {
                blocked.insert(plat)
            } catch PlatformError.needActivate {
                blocked.insert(plat)
                needsAuthorization.insert(plat)
            } catch PlatformError.needRelogin {
                blocked.insert(plat)
                sessionRepo.markChecked(cred, alive: false)
            } catch {
                continue
            }
        }

        if !toRemove.isEmpty {
            for no in toRemove { tracked.removeValue(forKey: no) }
            saveTracked(tracked)
        }

        let mergedAll = dedupeByTrackingNo(completed + trackedItems)
        let (wait, transit, picked) = segmentsOf(mergedAll)
        let groups = groupByStation(wait)
        let transitGroups = groupByStation(transit)
        let pickedGroups = groupByStation(picked)
        let allEmpty = groups.isEmpty && transitGroups.isEmpty && pickedGroups.isEmpty

        let extraNotices = blocked.subtracting(unavailable).map { plat -> String in
            if needsAuthorization.contains(plat) {
                return stationAuthorizationNotice(plat)
            }
            if sessionRepo.loginState(for: plat).needRelogin {
                return "\(plat.label)登录已失效，请重新登录"
            }
            return "\(plat.label)请求过于频繁，请稍后再试"
        }
        let notices = errors + extraNotices

        let anyRelogin = creds.keys.contains { sessionRepo.loginState(for: $0).needRelogin }
        let keepOld = silent && allEmpty && rawItems.isEmpty && unavailable.count == creds.count && !anyRelogin

        ui.loading = false
        if !keepOld {
            ui.stations = groups
            ui.inTransit = transitGroups
            ui.picked = pickedGroups
            ui.showingOfflineCache = false
            if !mergedAll.isEmpty {
                store.saveCachedPackages(mergedAll)
            } else if !anyRelogin && errors.isEmpty {
                store.saveCachedPackages([])
            }
        }
        ui.error = (!keepOld && allEmpty && !notices.isEmpty) ? notices.joined(separator: "\n") : nil
        if keepOld {
            ui.partialError = "刷新失败，当前显示上次结果"
        } else if !allEmpty && !notices.isEmpty {
            ui.partialError = notices.joined(separator: "；")
        } else {
            ui.partialError = nil
        }
    }

    // MARK: - Segmentation, Deduplication & Backfill

    private func segmentsOf(_ items: [ExpressItem]) -> (wait: [ExpressItem], transit: [ExpressItem], picked: [ExpressItem]) {
        let overrides = Set(loadOverrides().keys).union(pickedMessageNumbers())
        let deleted = loadDeleted()
        var wait: [ExpressItem] = []
        var transit: [ExpressItem] = []
        var picked: [ExpressItem] = []

        for item in items {
            let no = item.trackingNo ?? item.id
            if deleted[no] != nil || deleted[item.id] != nil { continue }
            let hasRealCode = isUsablePickupCode(item.pickupCode)
            let display = hasRealCode ? item : item.withoutPickupCode()
            if overrides.contains(no) {
                picked.append(item.withoutPickupCode(status: .picked))
            } else if item.isClosedStatus {
                picked.append(item.withoutPickupCode())
            } else if item.status == .waitPickup || hasRealCode {
                wait.append(display.updating(status: .waitPickup))
            } else {
                transit.append(display)
            }
        }
        return (wait, transit, picked)
    }

    private func groupByStation(_ items: [ExpressItem]) -> [StationGroup] {
        var order: [String] = []
        var buckets: [String: [ExpressItem]] = [:]
        for item in items {
            let name = item.station.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "未知驿站" : item.station
            if buckets[name] == nil {
                order.append(name)
                buckets[name] = []
            }
            buckets[name]?.append(item)
        }
        return order.map { StationGroup(stationName: $0, items: buckets[$0] ?? []) }
    }

    private func dedupeByTrackingNo(_ items: [ExpressItem]) -> [ExpressItem] {
        var order: [String] = []
        var byKey: [String: ExpressItem] = [:]
        for item in items {
            let trimmedNo = item.trackingNo?.trimmingCharacters(in: .whitespacesAndNewlines)
            let key: String
            if let trimmedNo, !trimmedNo.isEmpty {
                key = trimmedNo.uppercased()
            } else {
                key = "\(item.platform.rawValue):\(item.id)"
            }
            if let existing = byKey[key] {
                byKey[key] = mergeDuplicate(existing, item)
            } else {
                order.append(key)
                byKey[key] = item
            }
        }
        return order.compactMap { byKey[$0] }
    }

    private func mergeDuplicate(_ a: ExpressItem, _ b: ExpressItem) -> ExpressItem {
        let aHasCode = isUsablePickupCode(a.pickupCode)
        let bHasCode = isUsablePickupCode(b.pickupCode)
        let main: ExpressItem
        let other: ExpressItem
        if aHasCode {
            main = a; other = b
        } else if bHasCode {
            main = b; other = a
        } else if a.status == .waitPickup {
            main = a; other = b
        } else {
            main = b; other = a
        }

        let mergedStatus: ExpressStatus
        if a.status == .picked || b.status == .picked {
            mergedStatus = .picked
        } else if a.status == .timeout || b.status == .timeout {
            mergedStatus = .timeout
        } else if a.status == .waitPickup || b.status == .waitPickup || aHasCode || bHasCode {
            mergedStatus = .waitPickup
        } else if a.status == .inTransit || b.status == .inTransit {
            mergedStatus = .inTransit
        } else {
            mergedStatus = main.status
        }

        let realCode: String? = isUsablePickupCode(a.pickupCode)
            ? a.pickupCode
            : (isUsablePickupCode(b.pickupCode) ? b.pickupCode : nil)
        let minArrived = [main.arrivedAt, other.arrivedAt].compactMap { $0 }.min()
        let station = main.station.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? other.station : main.station

        return main.updating(
            station: station,
            stationAddress: .some(main.stationAddress ?? other.stationAddress),
            pickupCode: .some(realCode ?? main.pickupCode ?? other.pickupCode),
            pickupCodeSource: .some(main.pickupCodeSource ?? other.pickupCodeSource),
            summary: .some(main.summary ?? other.summary),
            imageUrl: .some(main.imageUrl ?? other.imageUrl),
            status: mergedStatus,
            arrivedAt: .some(minArrived)
        )
    }

    private func backfillPickupCodes(
        items: [ExpressItem],
        creds: [PickupPlatform: PickupCredential],
        unavailable: inout Set<PickupPlatform>,
        needsAuthorization: inout Set<PickupPlatform>
    ) async -> [ExpressItem] {
        var channels = loadPickupChannels()
        var channelsDirty = false
        var out: [ExpressItem] = []
        let localNumbers = Set(store.messages().compactMap(\.trackingNo))
        let excluded = Set(loadDeleted().keys).union(loadOverrides().keys).union(localNumbers)

        for item in items {
            guard let no = item.trackingNo,
                  WaybillNumbers.isComplete(no),
                  !excluded.contains(no),
                  item.status == .waitPickup,
                  !isUsablePickupCode(item.pickupCode) else {
                out.append(item)
                continue
            }

            let recorded = channels[no]
            var candidates: [PickupPlatform] = []
            if let recorded, recorded != item.platform, !unavailable.contains(recorded), creds[recorded] != nil {
                candidates.append(recorded)
            }
            for p in Self.fallbackOrder {
                if p != item.platform && p != recorded && !unavailable.contains(p) && creds[p] != nil {
                    candidates.append(p)
                }
            }

            var filled: ExpressItem?
            for plat in candidates {
                if Task.isCancelled { return out }
                guard let cred = creds[plat], let adapter = registry.adapter(for: plat) else { continue }
                if plat == .sf && (!WaybillNumbers.isSf(no) || cred.extra["mimp"] == "1") { continue }
                let code: PickupCode?
                do {
                    let result = try await adapter.lookupAfterList(cred: cred, expressId: no)
                    code = PickupCodes.match(result, no: no, platform: plat)
                } catch is CancellationError {
                    return out
                } catch PlatformError.rateLimited {
                    unavailable.insert(plat)
                    code = nil
                } catch PlatformError.needActivate {
                    unavailable.insert(plat)
                    needsAuthorization.insert(plat)
                    code = nil
                } catch PlatformError.needRelogin {
                    unavailable.insert(plat)
                    sessionRepo.markChecked(cred, alive: false)
                    code = nil
                } catch {
                    code = nil
                }

                if let code {
                    filled = item.updating(pickupCode: .some(code.code), pickupCodeSource: .some(plat))
                    if channels[no] != plat {
                        channels[no] = plat
                        channelsDirty = true
                    }
                    break
                }
            }
            out.append(filled ?? item)
        }

        if channelsDirty {
            savePickupChannels(channels)
        }
        return out
    }

    // MARK: - Local SMS / Pasted / Manual Pickups

    func loadSmsPickups() {
        let active = ui.stations.flatMap(\.items).filter { isUsablePickupCode($0.pickupCode) }
        let closed = Set(ui.picked.flatMap(\.items).compactMap(\.trackingNo))
        let numbers = Set(active.compactMap(\.trackingNo)).union(closed).union(loadDeleted().keys)
        let messages = store.messages()
        let pickedIds = store.pickedIds()
        var overrides = Set(loadOverrides().keys)
        for msg in messages where pickedIds.contains(msg.id) {
            if let no = msg.trackingNo { overrides.insert(no) }
        }

        ui.smsPickups = messages.filter { local in
            if let no = local.trackingNo {
                return !numbers.contains(no)
            }
            return !active.contains { $0.pickupCode == local.code && $0.station == local.station }
        }
        let extraPicked = messages.compactMap { msg -> String? in
            guard let no = msg.trackingNo, overrides.contains(no) else { return nil }
            return msg.id
        }
        ui.smsPickedIds = pickedIds.union(extraPicked)
    }

    @discardableResult
    func addLocalPickup(_ pickup: SmsPickup) -> String {
        clearSearch()
        if let no = pickup.trackingNo {
            if ui.picked.contains(where: { $0.items.contains { $0.trackingNo == no } })
                || loadOverrides()[no] != nil {
                return "该包裹已签收或已过期"
            }
            unmarkDeleted(no)
        }
        let added = store.add(pickup)
        loadSmsPickups()
        if ui.smsPickedIds.contains(pickup.id) {
            setTab(.picked)
            return "此取件码已标记为已取出"
        }
        setTab(.wait)
        if added && ui.smsPickups.contains(where: { $0.id == pickup.id }) {
            return "已加入本机待取件"
        }
        return "待取件中已存在"
    }

    @discardableResult
    func addManualPickup(code: String, station: String, carrier: String, trackingNo: String?) -> String {
        let cleanCode = code.trimmingCharacters(in: .whitespacesAndNewlines)
        guard PickupCodes.usable(cleanCode) else {
            return "请输入有效的取件码（3–16 位字母/数字/短横线）"
        }
        let cleanStation = station.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanCarrier = carrier.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanTracking: String? = {
            guard let raw = trackingNo?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty else {
                return nil
            }
            let extracted = WaybillNumbers.extract(raw)
            return extracted.isEmpty ? nil : extracted
        }()
        let now = nowMs()
        let pickup = SmsPickup(
            id: SmsCodeExtractor.makeId(code: cleanCode, station: cleanStation, date: now),
            code: cleanCode,
            carrier: cleanCarrier,
            station: cleanStation,
            trackingNo: cleanTracking,
            receivedAt: now
        )
        return addLocalPickup(pickup)
    }

    func markSmsPicked(id: String) {
        guard let message = ui.smsPickups.first(where: { $0.id == id }) else { return }
        let no = message.trackingNo
        store.markPicked(id: id)
        if let no {
            if ui.lastSearchedNo == no { clearSearch() }
            if let online = (ui.stations + ui.inTransit).flatMap(\.items).first(where: { $0.trackingNo == no }) {
                markPicked(online)
            } else {
                stopTracking(no)
            }
        }
        loadSmsPickups()
    }

    func restoreSmsPicked(id: String) {
        guard let message = store.messages().first(where: { $0.id == id }) else { return }
        if let no = message.trackingNo {
            var overrides = loadOverrides()
            if overrides.removeValue(forKey: no) != nil {
                saveOverrides(overrides)
            }
        }
        // Re-inserting through delete + add clears pickedIds without modifying NishiCore.
        store.delete(id: id)
        store.add(message)
        loadSmsPickups()
    }

    func deleteSmsPickup(id: String) {
        if ui.smsPickups.contains(where: { $0.id == id && $0.trackingNo == ui.lastSearchedNo }) {
            clearSearch()
        }
        store.delete(id: id)
        loadSmsPickups()
    }

    // MARK: - Mark Picked / Restore / Delete / Detail

    func markPicked(_ item: ExpressItem) {
        let no = item.trackingNo ?? item.id
        recordPickup(no)
        if ui.lastSearchedNo == no { clearSearch() }
        for msg in store.messages() where msg.trackingNo == no {
            store.markPicked(id: msg.id)
        }
        let marked = item.withoutPickupCode(status: .picked)
        ui.stations = removeFromGroups(ui.stations, no: no)
        ui.inTransit = removeFromGroups(ui.inTransit, no: no)
        ui.picked = addToGroups(ui.picked, item: marked)
        loadSmsPickups()
    }

    func restorePicked(_ item: ExpressItem) {
        let no = item.trackingNo ?? item.id
        var overrides = loadOverrides()
        let wasManuallyMarked = overrides.removeValue(forKey: no) != nil
        if wasManuallyMarked {
            saveOverrides(overrides)
        }
        let original = rawItems[item.platform]?.first(where: { ($0.trackingNo ?? $0.id) == no })
        let restored = original ?? item.updating(status: .waitPickup)
        ui.picked = removeFromGroups(ui.picked, no: no)
        if restored.status == .inTransit {
            ui.inTransit = addToGroups(ui.inTransit, item: restored)
        } else {
            ui.stations = addToGroups(ui.stations, item: restored.updating(status: .waitPickup))
        }
        loadSmsPickups()
    }

    func deleteExpressItem(_ item: ExpressItem) {
        let no = item.trackingNo ?? item.id
        stopTracking(no)
        if ui.lastSearchedNo == no { clearSearch() }
        detailCache.removeValue(forKey: detailCacheKey(platform: item.platform, no: no))
        if ui.detailFor == item { dismissDetail() }
        for plat in Array(rawItems.keys) {
            rawItems[plat] = (rawItems[plat] ?? []).filter { ($0.trackingNo ?? $0.id) != no && $0.id != item.id }
        }
        var deleted = loadDeleted()
        let now = nowMs()
        deleted[no] = now
        deleted[item.id] = now
        saveDeleted(deleted)

        ui.stations = removeFromGroups(ui.stations, no: no)
        ui.inTransit = removeFromGroups(ui.inTransit, no: no)
        ui.picked = removeFromGroups(ui.picked, no: no)
        if let detailFor = ui.detailFor, (detailFor.trackingNo ?? detailFor.id) == no {
            dismissDetail()
        }
        loadSmsPickups()
    }

    func loadDetail(_ item: ExpressItem) {
        detailGeneration &+= 1
        let gen = detailGeneration
        detailTask?.cancel()
        ui.detailFor = item
        ui.detail = nil
        ui.detailLoading = true
        ui.detailError = nil

        detailTask = Task { @MainActor [weak self] in
            guard let self else { return }
            guard let cred = self.sessionRepo.credential(for: item.platform),
                  let adapter = self.registry.adapter(for: item.platform) else {
                guard gen == self.detailGeneration else { return }
                self.ui.detailLoading = false
                self.ui.detailError = "\(item.platform.label)未登录，无法查询详情"
                return
            }

            let now = self.nowMs()
            let key = self.detailCacheKey(platform: item.platform, no: item.trackingNo ?? item.id)
            if let cached = self.detailCache[key] {
                let ttl = item.isClosedStatus ? Self.detailCacheTTLTerminalMs : Self.detailCacheTTLTransitMs
                if now - cached.timestamp < ttl {
                    guard gen == self.detailGeneration else { return }
                    self.ui.detailLoading = false
                    self.ui.detail = cached.detail
                    return
                }
            }

            do {
                let fetched = try await adapter.fetchDetail(cred: cred, item: item)
                guard !Task.isCancelled, gen == self.detailGeneration, self.sessionRepo.isCurrent(cred) else { return }
                if let fetched {
                    self.detailCache[key] = (now, fetched)
                }
                self.ui.detailLoading = false
                self.ui.detail = fetched
                self.ui.detailError = fetched == nil ? "该包裹暂不支持物流详情" : nil
            } catch is CancellationError {
                return
            } catch {
                guard !Task.isCancelled, gen == self.detailGeneration, self.sessionRepo.isCurrent(cred) else { return }
                let prompt: String
                switch error {
                case PlatformError.needActivate:
                    prompt = self.stationAuthorizationNotice(item.platform)
                case PlatformError.needRelogin:
                    self.sessionRepo.markChecked(cred, alive: false)
                    prompt = "登录已失效，请重新登录"
                default:
                    prompt = "查询失败，请稍后重试"
                }
                self.ui.detailLoading = false
                self.ui.detailError = prompt
            }
        }
    }

    func dismissDetail() {
        detailGeneration &+= 1
        detailTask?.cancel()
        detailTask = nil
        ui.detailFor = nil
        ui.detail = nil
        ui.detailLoading = false
        ui.detailError = nil
    }

    // MARK: - Waybill Lookup (3-Tier Funnel)

    func extractTrackingNo(_ raw: String) -> String {
        if raw.count > 2000 || SmsCodeExtractor.containsVerificationCode(raw) {
            return ""
        }
        return WaybillNumbers.extract(raw)
    }

    func lookupByTrackingNo(
        _ rawInput: String,
        onFinished: (@MainActor (_ extractedNo: String, _ found: Bool) -> Void)? = nil
    ) {
        searchGeneration &+= 1
        let gen = searchGeneration
        searchTask?.cancel()
        searchTask = nil

        let no = extractTrackingNo(rawInput)
        if no.count < 6 {
            ui.searching = false
            ui.lastSearchedNo = nil
            ui.searchResult = nil
            ui.needSuffixFor = nil
            ui.needSuffixPlatform = nil
            ui.searchSuggestLogin = false
            ui.searchNotice = "未识别到有效运单号，请检查后重试"
            onFinished?(no, false)
            return
        }

        unmarkDeleted(no)
        ui.lastSearchedNo = no
        ui.searchResult = nil
        ui.searchNotice = nil
        ui.needSuffixFor = nil
        ui.needSuffixPlatform = nil
        ui.searchSuggestLogin = false

        // Tier 0: Local list + local SMS instant lookup
        let localItem = (ui.stations + ui.inTransit + ui.picked)
            .flatMap(\.items)
            .first { ($0.trackingNo ?? $0.id).caseInsensitiveCompare(no) == .orderedSame }
        if localItem?.isClosedStatus == true
            || loadOverrides()[no] != nil
            || ui.smsPickups.contains(where: { $0.trackingNo == no && ui.smsPickedIds.contains($0.id) }) {
            ui.searching = false
            ui.searchNotice = "该包裹已签收或已过期"
            onFinished?(no, true)
            return
        }
        if let localItem, let realCode = localItem.pickupCode, isUsablePickupCode(realCode) {
            let plat = localItem.pickupCodeSource ?? localItem.platform
            ui.searching = false
            ui.searchResult = PickupCode(expressId: no, platform: plat, code: realCode)
            let sourceName = localItem.station.isEmpty ? plat.label : localItem.station
            ui.searchNotice = "已从本地列表命中（\(sourceName)）"
            onFinished?(no, true)
            return
        }
        if let localSms = ui.smsPickups.first(where: {
            !ui.smsPickedIds.contains($0.id) && ($0.trackingNo?.caseInsensitiveCompare(no) == .orderedSame)
        }), !localSms.code.isEmpty {
            ui.searching = false
            ui.searchResult = PickupCode(expressId: no, platform: .taobao, code: localSms.code)
            let label = !localSms.station.isEmpty ? localSms.station : (!localSms.carrier.isEmpty ? localSms.carrier : "短信识别")
            ui.searchNotice = "已从本机识别（\(label)）"
            onFinished?(no, true)
            return
        }

        let creds = sessionRepo.credentials
        let isSf = WaybillNumbers.isSf(no)
        ui.searching = true

        searchTask = Task { @MainActor [weak self] in
            guard let self else { return }
            await self.runWaybillSearch(gen: gen, no: no, isSf: isSf, localItem: localItem, creds: creds, onFinished: onFinished)
        }
    }

    func lookupWithSuffix(_ suffix: String) {
        guard let no = ui.needSuffixFor else { return }
        let trimmed = suffix.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count == 4, trimmed.allSatisfy({ $0.isASCII && $0.isNumber }) else {
            ui.searchNotice = "请输入 4 位数字手机尾号"
            return
        }
        guard let cred = sessionRepo.credential(for: .sf) else {
            ui.searchNotice = "请先在「管理账号」登录顺丰"
            ui.searchSuggestLogin = true
            return
        }
        if cred.extra["mimp"] == "1" || !WaybillNumbers.isSf(no) {
            dismissSuffix()
            return
        }

        searchGeneration &+= 1
        let gen = searchGeneration
        searchTask?.cancel()
        ui.searching = true
        ui.searchNotice = nil
        ui.searchSuggestLogin = false

        searchTask = Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                guard let sf = self.registry.adapter(for: .sf) as? SfAdapter else {
                    self.ui.searching = false
                    self.ui.searchNotice = "当前不支持顺丰尾号验证查询"
                    return
                }
                let raw = try await sf.fetchPickupCodeWithSuffix(cred: cred, billCode: no, mobileSuffix: trimmed)
                guard !Task.isCancelled, gen == self.searchGeneration else { return }
                if let code = PickupCodes.match(raw, no: no, platform: .sf) {
                    self.addTracked(no: no, platform: .sf)
                    self.upsertIntoCurrentLists(ExpressItem(
                        id: no,
                        platform: .sf,
                        station: PickupPlatform.sf.label,
                        trackingNo: no,
                        pickupCode: code.code,
                        pickupCodeSource: .sf,
                        status: .waitPickup
                    ))
                    self.ui.searching = false
                    self.ui.searchResult = code
                    self.ui.needSuffixFor = nil
                    self.ui.needSuffixPlatform = nil
                    self.ui.searchNotice = "来自顺丰 · 已加入下方列表"
                } else {
                    self.ui.searching = false
                    self.ui.searchNotice = "未查到取件码，请核对尾号、运单号和取件状态"
                }
            } catch is CancellationError {
                return
            } catch {
                guard gen == self.searchGeneration else { return }
                self.ui.searching = false
                self.ui.searchNotice = "查询失败，请稍后重试"
            }
        }
    }

    func dismissSuffix() {
        searchGeneration &+= 1
        searchTask?.cancel()
        searchTask = nil
        ui.searching = false
        ui.needSuffixFor = nil
        ui.needSuffixPlatform = nil
        ui.searchNotice = nil
    }

    // MARK: - Private Search Implementation

    private func runWaybillSearch(
        gen: UInt64,
        no: String,
        isSf: Bool,
        localItem: ExpressItem?,
        creds: [PickupPlatform: PickupCredential],
        onFinished: (@MainActor (_ extractedNo: String, _ found: Bool) -> Void)?
    ) async {
        var failures: [PickupPlatform: String] = [:]
        var checked: [String] = []
        var unlogged: [String] = []

        let sfCred = isSf ? creds[.sf] : nil
        let campusSf = sfCred?.extra["mimp"] == "1"
        if isSf && sfCred == nil { unlogged.append("顺丰") }
        let tbCred = creds[.taobao]
        if tbCred == nil { unlogged.append("淘宝") }
        let pddCred = creds[.pdd]
        if pddCred == nil { unlogged.append("拼多多") }

        let sfAdapter = registry.adapter(for: .sf)
        let tbAdapter = registry.adapter(for: .taobao)
        let pddAdapter = registry.adapter(for: .pdd)

        async let sfResult: Result<PickupCode?, Error>? = {
            guard let c = sfCred, !campusSf, let adapter = sfAdapter else { return nil }
            do { return .success(try await adapter.fetchPickupCode(cred: c, expressId: no)) }
            catch { return .failure(error) }
        }()

        async let tbResult: Result<ExpressItem?, Error>? = {
            guard let c = tbCred, let adapter = tbAdapter else { return nil }
            do {
                if let taobao = adapter as? TaobaoAdapter {
                    return .success(try await taobao.lookupWaybill(cred: c, expressId: no))
                }
                if let code = PickupCodes.match(try await adapter.fetchPickupCode(cred: c, expressId: no), no: no, platform: .taobao) {
                    return .success(ExpressItem(id: no, platform: .taobao, station: "菜鸟驿站", trackingNo: no, pickupCode: code.code))
                }
                return .success(nil)
            } catch {
                return .failure(error)
            }
        }()

        async let pddResult: Result<PickupCode?, Error>? = {
            guard let c = pddCred, let adapter = pddAdapter else { return nil }
            do { return .success(try await adapter.fetchPickupCode(cred: c, expressId: no)) }
            catch { return .failure(error) }
        }()

        let sfRes = await sfResult
        let tbRes = await tbResult
        let pddRes = await pddResult
        guard !Task.isCancelled, gen == searchGeneration else { return }

        var sfCode: PickupCode?
        if let sfRes, let sfCred {
            switch sfRes {
            case .success(let code):
                checked.append("顺丰")
                sfCode = PickupCodes.match(code, no: no, platform: .sf)
            case .failure(let error):
                if error is CancellationError { return }
                failures[.sf] = mapSearchError(error, cred: sfCred)
            }
        }

        var tbItem: ExpressItem?
        if let tbRes, let tbCred {
            switch tbRes {
            case .success(let item):
                checked.append("淘宝")
                if let item, item.trackingNo?.caseInsensitiveCompare(no) == .orderedSame {
                    tbItem = item
                }
            case .failure(let error):
                if error is CancellationError { return }
                failures[.taobao] = mapSearchError(error, cred: tbCred)
            }
        }

        var pddCode: PickupCode?
        if let pddRes, let pddCred {
            switch pddRes {
            case .success(let code):
                checked.append("拼多多")
                pddCode = PickupCodes.match(code, no: no, platform: .pdd)
            case .failure(let error):
                if error is CancellationError { return }
                failures[.pdd] = mapSearchError(error, cred: pddCred)
            }
        }

        let tbCode: PickupCode? = tbItem.flatMap { item in
            guard item.status == .waitPickup, let c = item.pickupCode else { return nil }
            return PickupCodes.match(PickupCode(expressId: no, platform: .taobao, code: c), no: no, platform: .taobao)
        }

        let bestCode: PickupCode? = (tbItem?.isClosedStatus == true) ? nil : (sfCode ?? tbCode ?? pddCode)
        if let bestCode {
            addTracked(no: no, platform: bestCode.platform)
            let fromTb = bestCode.platform == .taobao
            let station: String
            if fromTb, let tbStation = tbItem?.station, !tbStation.isEmpty {
                station = tbStation
            } else if let localStation = localItem?.station, !localStation.isEmpty {
                station = localStation
            } else {
                station = "跟踪单号"
            }
            let item = ExpressItem(
                id: no,
                platform: bestCode.platform,
                station: station,
                stationAddress: (fromTb ? tbItem?.stationAddress : nil) ?? localItem?.stationAddress,
                trackingNo: no,
                pickupCode: bestCode.code,
                pickupCodeSource: bestCode.platform,
                summary: (fromTb ? tbItem?.summary : nil) ?? localItem?.summary,
                imageUrl: (fromTb ? tbItem?.imageUrl : nil) ?? localItem?.imageUrl,
                status: .waitPickup,
                arrivedAt: (fromTb ? tbItem?.arrivedAt : nil) ?? localItem?.arrivedAt,
                fetchDeadline: localItem?.fetchDeadline,
                raw: (fromTb ? tbItem?.raw : nil) ?? localItem?.raw
            )
            upsertIntoCurrentLists(item)
            ui.searching = false
            ui.searchResult = bestCode
            ui.searchNotice = "来自\(bestCode.platform.label) · 已加入下方列表"
            onFinished?(no, true)
            return
        }

        if let tbItem {
            if tbItem.isClosedStatus { stopTracking(no) } else { addTracked(no: no, platform: .taobao) }
            upsertIntoCurrentLists(tbItem)
            let desc: String
            switch tbItem.status {
            case .picked:
                desc = "菜鸟/淘宝显示该包裹已签收（\(tbItem.station)），已同步到列表"
            case .timeout:
                desc = "菜鸟/淘宝显示该包裹已过期"
            case .waitPickup:
                desc = "菜鸟/淘宝显示已入库（\(tbItem.station)）但接口未返回取件码，可打开菜鸟 App 查看"
            default:
                desc = "菜鸟/淘宝显示运输中（\(tbItem.station)），已加入跟踪"
            }
            ui.searching = false
            ui.searchNotice = desc
            onFinished?(no, tbItem.isClosedStatus)
            return
        }

        // Tier 2: SF 4-digit phone suffix prompt
        if sfCred != nil && !campusSf && failures[.sf] == nil {
            ui.searching = false
            ui.needSuffixFor = no
            ui.needSuffixPlatform = .sf
            ui.searchNotice = "顺丰列表未命中，可输入收件手机后 4 位验证查询"
            onFinished?(no, false)
            return
        }

        var messages: [String] = []
        var seenChecked = Set<String>()
        let uniqueChecked = checked.filter { seenChecked.insert($0).inserted }
        if !uniqueChecked.isEmpty {
            messages.append("\(uniqueChecked.joined(separator: "、"))未返回该单的取件码")
        }
        if campusSf {
            messages.append("顺丰校园账号仅提供待取列表，请在「待取件」中查看")
        }
        for platform in Self.platformOrder {
            if let failure = failures[platform] {
                messages.append(failure)
            }
        }
        if !unlogged.isEmpty {
            messages.append("未登录：\(unlogged.joined(separator: "、"))")
        }
        ui.searching = false
        ui.searchNotice = messages.isEmpty ? "未查到取件码" : messages.joined(separator: "\n")
        ui.searchSuggestLogin = !unlogged.isEmpty || failures.keys.contains { sessionRepo.loginState(for: $0).needRelogin }
        onFinished?(no, false)
    }

    private func mapSearchError(_ error: Error, cred: PickupCredential) -> String {
        let label = cred.platform.label
        switch error {
        case PlatformError.needRelogin:
            sessionRepo.markChecked(cred, alive: false)
            return "\(label)登录失效，请重新登录"
        case PlatformError.needActivate:
            return stationAuthorizationNotice(cred.platform)
        case PlatformError.rateLimited:
            return "\(label)请求过于频繁，请稍后再试"
        default:
            return "\(label)查询失败，请稍后重试"
        }
    }

    // MARK: - Observers & Persistence Helpers

    private func startObservingSession() {
        sessionStreamTask?.cancel()
        var previousCaptured = sessionRepo.credentials.mapValues(\.capturedAt)
        sessionStreamTask = Task { @MainActor [weak self] in
            guard let self else { return }
            for await snapshot in self.sessionRepo.stateStream() {
                if Task.isCancelled { return }
                let currentCaptured = snapshot.credentials.mapValues(\.capturedAt)
                if currentCaptured == previousCaptured { continue }
                previousCaptured = currentCaptured
                self.handleCredentialSetChanged()
            }
        }
    }

    private func startObservingLocalStore() {
        guard let fileStore = store as? ExpressLocalStore else { return }
        storeUpdatesTask?.cancel()
        storeUpdatesTask = Task { @MainActor [weak self] in
            guard let self else { return }
            for await _ in fileStore.updatesStream() {
                if Task.isCancelled { return }
                self.loadSmsPickups()
            }
        }
    }

    private func handleCredentialSetChanged() {
        refreshGeneration &+= 1
        searchGeneration &+= 1
        detailGeneration &+= 1
        refreshTask?.cancel()
        refreshTask = nil
        searchTask?.cancel()
        searchTask = nil
        detailTask?.cancel()
        detailTask = nil
        detailCache.removeAll()
        rawItems.removeAll()
        tracked = loadTracked()
        saveTracked(tracked)
        savePickupChannels([:])
        if sessionRepo.credentials.isEmpty {
            store.clearCachedPackages()
        }
        ui = ExpressUiState(crossLookup: ui.crossLookup)
        lastRefreshAt = 0
        loadSmsPickups()
        refresh(force: true)
    }

    private func restoreOfflineCacheIfAvailable() {
        let cached = store.loadCachedPackages()
        guard !cached.isEmpty else { return }
        let (wait, transit, picked) = segmentsOf(dedupeByTrackingNo(cached))
        ui.stations = groupByStation(wait)
        ui.inTransit = groupByStation(transit)
        ui.picked = groupByStation(picked)
        ui.showingOfflineCache = true
    }

    private func upsertIntoCurrentLists(_ item: ExpressItem) {
        let no = item.trackingNo ?? item.id
        let overrides = Set(loadOverrides().keys).union(pickedMessageNumbers())
        let cleanWait = removeFromGroups(ui.stations, no: no)
        let cleanTransit = removeFromGroups(ui.inTransit, no: no)
        let cleanPicked = removeFromGroups(ui.picked, no: no)
        let targetPicked = overrides.contains(no) || item.isClosedStatus
        let finalItem: ExpressItem
        if item.isClosedStatus {
            finalItem = item.withoutPickupCode()
        } else if targetPicked {
            finalItem = item.withoutPickupCode(status: .picked)
        } else if let code = item.pickupCode, !PickupCodes.usable(code) {
            finalItem = item.withoutPickupCode()
        } else {
            finalItem = item
        }
        if targetPicked {
            ui.stations = cleanWait
            ui.inTransit = cleanTransit
            ui.picked = addToGroups(cleanPicked, item: finalItem)
        } else if item.status == .waitPickup {
            ui.stations = addToGroups(cleanWait, item: finalItem)
            ui.inTransit = cleanTransit
            ui.picked = cleanPicked
        } else {
            ui.stations = cleanWait
            ui.inTransit = addToGroups(cleanTransit, item: finalItem)
            ui.picked = cleanPicked
        }
        loadSmsPickups()
    }

    private func removeFromGroups(_ groups: [StationGroup], no: String) -> [StationGroup] {
        groups.compactMap { group in
            let remaining = group.items.filter { ($0.trackingNo ?? $0.id) != no }
            return remaining.isEmpty ? nil : StationGroup(stationName: group.stationName, items: remaining)
        }
    }

    private func addToGroups(_ groups: [StationGroup], item: ExpressItem) -> [StationGroup] {
        let name = item.station.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "未知驿站" : item.station
        var out = groups
        if let idx = out.firstIndex(where: { $0.stationName == name }) {
            out[idx] = StationGroup(stationName: name, items: out[idx].items + [item])
        } else {
            out.insert(StationGroup(stationName: name, items: [item]), at: 0)
        }
        return out
    }

    private func pickedMessageNumbers() -> Set<String> {
        let picked = store.pickedIds()
        guard !picked.isEmpty else { return [] }
        return Set(store.messages().compactMap { picked.contains($0.id) ? $0.trackingNo : nil })
    }

    private func isUsablePickupCode(_ code: String?) -> Bool {
        guard let code, !code.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return false }
        return PickupCodes.usable(code)
    }

    private func stationAuthorizationNotice(_ platform: PickupPlatform) -> String {
        if platform == .taobao {
            return "菜鸟需要本人确认，请到「身份码 → 菜鸟」查看"
        }
        return "请在\(platform.label)确认取件授权"
    }

    private func detailCacheKey(platform: PickupPlatform, no: String) -> String {
        "\(platform.rawValue):\(no)"
    }

    private func recordPickup(_ no: String) {
        stopTracking(no)
        var overrides = loadOverrides()
        if overrides[no] == nil {
            overrides[no] = nowMs()
            saveOverrides(overrides)
        }
    }

    private func stopTracking(_ no: String) {
        guard tracked.removeValue(forKey: no) != nil else { return }
        saveTracked(tracked)
    }

    private func addTracked(no: String, platform: PickupPlatform) {
        guard tracked[no] != platform else { return }
        tracked[no] = platform
        saveTracked(tracked)
    }

    private func loadTracked() -> [String: PickupPlatform] {
        var result: [String: PickupPlatform] = [:]
        for entry in store.read(key: Self.keyTracked) {
            let fields = entry.split(separator: "|", omittingEmptySubsequences: false).map(String.init)
            guard fields.count == 3,
                  let platform = PickupPlatform(rawValue: fields[1]),
                  let current = sessionRepo.credential(for: platform),
                  let ownerTs = Int64(fields[2]),
                  current.capturedAt == ownerTs else {
                continue
            }
            result[fields[0]] = platform
        }
        return result
    }

    private func saveTracked(_ map: [String: PickupPlatform]) {
        let values = Set(map.compactMap { no, platform -> String? in
            guard let owner = sessionRepo.credential(for: platform) else { return nil }
            return "\(no)|\(platform.rawValue)|\(owner.capturedAt)"
        })
        store.write(key: Self.keyTracked, values: values)
    }

    private func loadPickupChannels() -> [String: PickupPlatform] {
        var result: [String: PickupPlatform] = [:]
        for entry in store.read(key: Self.keyPickupChannels) {
            guard let idx = entry.lastIndex(of: "|"), idx > entry.startIndex else { continue }
            let no = String(entry[..<idx])
            let platRaw = String(entry[entry.index(after: idx)...])
            if let platform = PickupPlatform(rawValue: platRaw) {
                result[no] = platform
            }
        }
        return result
    }

    private func savePickupChannels(_ map: [String: PickupPlatform]) {
        store.write(key: Self.keyPickupChannels, values: Set(map.map { "\($0.key)|\($0.value.rawValue)" }))
    }

    private func loadOverrides() -> [String: Int64] {
        loadTimestampMap(key: Self.keyPickedOverrides)
    }

    private func saveOverrides(_ map: [String: Int64]) {
        saveTimestampMap(key: Self.keyPickedOverrides, map: map, limit: Self.overridesMax)
    }

    private func loadDeleted() -> [String: Int64] {
        loadTimestampMap(key: Self.keyDeletedNos)
    }

    private func saveDeleted(_ map: [String: Int64]) {
        saveTimestampMap(key: Self.keyDeletedNos, map: map, limit: Self.deletedMax)
    }

    private func unmarkDeleted(_ no: String) {
        var deleted = loadDeleted()
        if deleted.removeValue(forKey: no) != nil {
            saveDeleted(deleted)
        }
    }

    private func loadTimestampMap(key: String) -> [String: Int64] {
        var result: [String: Int64] = [:]
        for entry in store.read(key: key) {
            guard let idx = entry.lastIndex(of: "|"), idx > entry.startIndex else { continue }
            let keyPart = String(entry[..<idx])
            let tsPart = String(entry[entry.index(after: idx)...])
            if let ts = Int64(tsPart) {
                result[keyPart] = ts
            }
        }
        return result
    }

    private func saveTimestampMap(key: String, map: [String: Int64], limit: Int) {
        let top = map.sorted { $0.value > $1.value }.prefix(limit)
        store.write(key: key, values: Set(top.map { "\($0.key)|\($0.value)" }))
    }
}
