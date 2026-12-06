// CURSOR-OWNED: shared persistence helpers for feature screens. Does not change NishiCore or AppEnvironment.
import NishiCore
import SwiftUI

enum NishiFormat {
    static let shanghai = TimeZone(identifier: "Asia/Shanghai") ?? .current

    static let shanghaiCalendar: Calendar = {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = shanghai
        cal.firstWeekday = 2
        return cal
    }()

    static func dateTime(millis: Int64) -> String {
        guard millis > 0 else { return "" }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "zh_CN")
        formatter.timeZone = shanghai
        formatter.dateFormat = "M月d日 HH:mm"
        return formatter.string(from: Date(timeIntervalSince1970: Double(millis) / 1000))
    }

    static func day(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "zh_CN")
        formatter.timeZone = shanghai
        formatter.dateFormat = "yyyy年M月d日"
        return formatter.string(from: date)
    }

    static func clock(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "zh_CN")
        formatter.timeZone = shanghai
        formatter.dateFormat = "HH:mm"
        return formatter.string(from: date)
    }

    static func score(_ value: Double, digits: Int = 1) -> String {
        String(format: "%.\(digits)f", value)
    }

    static func gpa(_ value: Double?) -> String {
        guard let value else { return "--" }
        return String(format: "%.2f", value)
    }
}

struct NishiBanner: View {
    let text: String
    var tint: Color = NishiTheme.signalRed

    var body: some View {
        Text(text)
            .font(.footnote)
            .foregroundStyle(tint)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(12)
            .background(tint.opacity(0.12), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}

@MainActor
enum NishiFeatureStore {
    static func updateSettings(
        _ env: AppEnvironment,
        syncWidget: Bool = false,
        realignWeek: Bool = false,
        _ mutate: (inout AppSettings) -> Void
    ) {
        var settings = env.settings
        mutate(&settings)
        env.settings = settings
        if realignWeek {
            env.selectedWeek = TermCalculator.clampWeek(
                TermCalculator.weekOf(termStart: settings.termStartDate),
                termWeeks: settings.termWeeks
            )
        }
        if !env.isDemoMode {
            env.localStore.saveSettings(settings)
        }
        if (syncWidget || realignWeek) && !env.isDemoMode {
            env.syncWidgetSnapshot()
        }
    }

    static func toggleID(
        _ env: AppEnvironment,
        _ id: String,
        _ keyPath: WritableKeyPath<AppSettings, [String]>
    ) {
        updateSettings(env) { settings in
            var values = settings[keyPath: keyPath]
            if let index = values.firstIndex(of: id) {
                values.remove(at: index)
            } else {
                values.append(id)
            }
            settings[keyPath: keyPath] = values
        }
    }

    static func markNoticeRead(_ env: AppEnvironment, id: String, read: Bool) {
        updateSettings(env) { settings in
            var values = settings.xuexitongReadIds.filter { $0 != id }
            if read {
                values.append(id)
            }
            settings.xuexitongReadIds = values
        }
    }

    static func setNoticeArchived(_ env: AppEnvironment, id: String, archived: Bool) {
        updateSettings(env) { settings in
            var values = settings.xuexitongArchivedIds.filter { $0 != id }
            if archived {
                values.append(id)
                if !settings.xuexitongReadIds.contains(id) {
                    settings.xuexitongReadIds.append(id)
                }
            }
            settings.xuexitongArchivedIds = values
        }
    }

    static func upsertGrades(_ env: AppEnvironment, _ snapshot: GradeSnapshot) {
        var snapshots = env.gradeSnapshots.filter { $0.xnm != snapshot.xnm || $0.term != snapshot.term }
        snapshots.append(snapshot)
        snapshots.sort { lhs, rhs in
            if lhs.xnm != rhs.xnm { return lhs.xnm > rhs.xnm }
            return lhs.term > rhs.term
        }
        env.gradeSnapshots = snapshots
        if !env.isDemoMode {
            env.localStore.saveGradeSnapshots(snapshots)
        }
    }

    static func applyFetchedNotices(_ env: AppEnvironment, _ fetched: [XuexitongNotice]) {
        let merged = NoticeMerge.merge(
            fetched: fetched,
            old: env.notices,
            locallyRead: Set(env.settings.xuexitongReadIds),
            firstBaseline: !env.settings.xuexitongBaselineDone
        )
        env.notices = merged.notices
        if !env.isDemoMode {
            env.localStore.saveNotices(merged.notices)
        }
    }

    static func saveElectricity(_ env: AppEnvironment, _ snapshot: ElectricitySnapshot) {
        env.electricitySnapshot = snapshot
        if !env.isDemoMode {
            env.localStore.saveElectricitySnapshot(snapshot)
        }
    }

    static func clearCaches(_ env: AppEnvironment) {
        env.notices = []
        env.gradeSnapshots = []
        env.changes = []
        env.electricitySnapshot = ElectricitySnapshot()
        if !env.isDemoMode {
            env.localStore.saveNotices([])
            env.localStore.saveGradeSnapshots([])
            env.localStore.saveChanges([])
            env.localStore.saveElectricitySnapshot(ElectricitySnapshot())
        }
    }

    static func signOutXuexitong(_ env: AppEnvironment) {
        env.signOutXuexitong()
    }
}

@MainActor
enum NishiSessionActions {
    @discardableResult
    static func syncXuexitong(env: AppEnvironment, account: String, password: String) async throws -> CachedSchedule {
        let trimmed = account.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !password.isEmpty else {
            throw NishiError.invalidInput("请输入学习通账号和密码")
        }
        let startEpoch = env.sessionEpoch
        let startDemo = env.isDemoMode
        let previousPhone = env.keychain.loadString(forKey: KeychainKey.xuexitongPhone)

        try await env.xuexitongService.login(account: trimmed, password: password)
        try Task.checkCancellation()
        guard env.isValidSession(epoch: startEpoch, demo: startDemo) else {
            throw CancellationError()
        }

        if !startDemo {
            if let previousPhone, !previousPhone.isEmpty, previousPhone != trimmed {
                NishiFeatureStore.updateSettings(env) { settings in
                    settings.xuexitongReadIds = []
                    settings.xuexitongArchivedIds = []
                    settings.doneTaskKeys = []
                    settings.xuexitongBaselineDone = false
                    settings.xuexitongLastFetchAt = 0
                }
                env.notices = []
                env.localStore.saveNotices([])
            }
            try env.keychain.saveString(trimmed, forKey: KeychainKey.xuexitongPhone)
            try await env.persistXuexitongCookies()
        }

        let schedule = try await env.xuexitongService.fetchFullSchedule()
        try Task.checkCancellation()
        guard env.isValidSession(epoch: startEpoch, demo: startDemo) else {
            throw CancellationError()
        }

        // Persist fetched schedule immediately so a subsequent notices failure does not lose it.
        env.schedule = schedule
        if !startDemo {
            env.localStore.saveSchedule(schedule)
        }
        let hasMetadata = schedule.xnm > 0
            || (schedule.firstWeekDate ?? 0) > 0
            || (schedule.maxWeek ?? 0) > 0
            || !(schedule.sectionTimes?.isEmpty ?? true)
        if hasMetadata {
            NishiFeatureStore.updateSettings(env, syncWidget: !startDemo, realignWeek: true) { settings in
                applySyncedScheduleMetadata(schedule, to: &settings)
            }
        } else if !startDemo {
            env.syncWidgetSnapshot()
        }

        // Best-effort notice sync after schedule is already safely persisted.
        if let notices = try? await env.xuexitongService.fetchNotices(maxPages: 2),
           !Task.isCancelled,
           env.isValidSession(epoch: startEpoch, demo: startDemo) {
            let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
            let merged = NoticeMerge.merge(
                fetched: notices,
                old: env.notices,
                locallyRead: Set(env.settings.xuexitongReadIds),
                firstBaseline: !env.settings.xuexitongBaselineDone
            )
            env.notices = merged.notices
            if !startDemo {
                env.localStore.saveNotices(merged.notices)
            }
            NishiFeatureStore.updateSettings(env) { settings in
                settings.xuexitongBaselineDone = true
                settings.xuexitongLastFetchAt = nowMs
            }
        }

        return schedule
    }

    @discardableResult
    static func loginAcademic(env: AppEnvironment, account: String, password: String) async throws -> GradeSnapshot {
        let trimmed = account.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !password.isEmpty else {
            throw NishiError.invalidInput("请输入学号和教务密码")
        }
        let startEpoch = env.sessionEpoch
        let startDemo = env.isDemoMode

        try await env.academicService.login(account: trimmed, password: password)
        try Task.checkCancellation()
        guard env.isValidSession(epoch: startEpoch, demo: startDemo) else {
            throw CancellationError()
        }

        if !startDemo {
            try env.keychain.saveString(trimmed, forKey: KeychainKey.academicAccount)
        }
        try await env.persistAcademicCookies()

        let snapshot = try await env.academicService.fetchGrades(term: env.settings.currentTerm)
        try Task.checkCancellation()
        guard env.isValidSession(epoch: startEpoch, demo: startDemo) else {
            throw CancellationError()
        }
        NishiFeatureStore.upsertGrades(env, snapshot)
        return snapshot
    }

    @discardableResult
    static func importAcademicCookie(
        env: AppEnvironment,
        header: String,
        account: String? = nil
    ) async throws -> GradeSnapshot {
        let startEpoch = env.sessionEpoch
        let startDemo = env.isDemoMode
        var cookie = header.trimmingCharacters(in: .whitespacesAndNewlines)
        if cookie.isEmpty, startDemo {
            cookie = "JSESSIONID=demo-session"
        }
        guard cookie.contains("=") else {
            throw NishiError.invalidInput("没有读取到教务 Cookie，请先在网页中完成登录")
        }
        if !startDemo, !cookie.uppercased().contains("JSESSIONID") {
            throw NishiError.invalidInput("页面里还没有 JSESSIONID，请先完成教务登录")
        }

        // Validate candidate cookie BEFORE persisting it to Keychain or replacing the active session.
        let snapshot: GradeSnapshot
        if startDemo {
            snapshot = try await env.academicService.fetchGrades(term: env.settings.currentTerm)
        } else {
            let verifier = AcademicClient()
            await verifier.seedSessionCookie(cookie)
            snapshot = try await verifier.fetchGrades(term: env.settings.currentTerm)
        }

        try Task.checkCancellation()
        guard env.isValidSession(epoch: startEpoch, demo: startDemo) else {
            throw CancellationError()
        }

        try await env.persistAcademicCookies(cookie)
        if !startDemo, let account {
            let trimmed = account.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                try env.keychain.saveString(trimmed, forKey: KeychainKey.academicAccount)
            }
        }
        NishiFeatureStore.upsertGrades(env, snapshot)
        return snapshot
    }

    static func applySyncedScheduleMetadata(
        _ schedule: CachedSchedule,
        to settings: inout AppSettings,
        nowMs: Int64 = Int64(Date().timeIntervalSince1970 * 1000)
    ) {
        let termChanged = schedule.xnm > 0 && (settings.xnm != schedule.xnm || settings.term != schedule.term)
        if schedule.xnm > 0 {
            settings.xnm = schedule.xnm
            settings.term = schedule.term
        }
        if let firstWeekRaw = schedule.firstWeekDate, firstWeekRaw > 0 {
            let seconds = firstWeekRaw > 10_000_000_000 ? Double(firstWeekRaw) / 1000.0 : Double(firstWeekRaw)
            let anchor = TermCalculator.weekStart(termStart: Date(timeIntervalSince1970: seconds), week: 1)
            settings.termStartTimestamp = anchor.timeIntervalSince1970
        } else if termChanged {
            settings.termStartTimestamp = TermCalculator.defaultTermStart(xnm: schedule.xnm, term: schedule.term).timeIntervalSince1970
        }
        if let maxWeek = schedule.maxWeek, maxWeek > 0 {
            settings.termWeeks = min(max(maxWeek, 1), 30)
        }
        if let fetchedTimes = schedule.sectionTimes, !fetchedTimes.isEmpty {
            let seed = settings.periodTimes.isEmpty ? defaultPeriodTimes() : settings.periodTimes
            var byPeriod = Dictionary(uniqueKeysWithValues: seed.map { ($0.period, $0) })
            for item in fetchedTimes where item.period > 0 {
                byPeriod[item.period] = item
            }
            settings.periodTimes = byPeriod.values.sorted { $0.period < $1.period }
        }
        settings.lastScheduleSyncAt = nowMs
    }
}
