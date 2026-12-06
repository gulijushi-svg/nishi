// CURSOR-OWNED: shared persistence helpers for feature screens. Does not change NishiCore or AppEnvironment.
import NishiCore
import SwiftUI

enum NishiFormat {
    static let shanghai = TimeZone(identifier: "Asia/Shanghai") ?? .current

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
        if syncWidget || realignWeek {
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

    static func saveElectricity(_ env: AppEnvironment, _ snapshot: ElectricitySnapshot) {
        env.electricitySnapshot = snapshot
        if !env.isDemoMode {
            env.localStore.saveElectricitySnapshot(snapshot)
        }
    }

    /// Keep notices that fell off the latest page fetch. Completion and archive
    /// keys stay useful only while the original notice is still in the cache.
    static func applyFetchedNotices(_ env: AppEnvironment, _ fetched: [XuexitongNotice]) {
        let merged = NoticeMerge.merge(
            fetched: fetched,
            old: env.notices,
            locallyRead: Set(env.settings.xuexitongReadIds),
            firstBaseline: env.notices.isEmpty
        ).notices
        env.notices = merged
        if !env.isDemoMode {
            env.localStore.saveNotices(merged)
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
        let empty = CachedSchedule()
        env.schedule = empty
        env.notices = []
        if !env.isDemoMode {
            env.localStore.saveSchedule(empty)
            env.localStore.saveNotices([])
            env.keychain.delete(forKey: KeychainKey.xuexitongPhone)
            env.keychain.delete(forKey: KeychainKey.xuexitongPassword)
            env.keychain.delete(forKey: KeychainKey.xuexitongCookies)
        }
        env.syncWidgetSnapshot()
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
        try await env.xuexitongService.login(account: trimmed, password: password)
        let schedule = try await env.xuexitongService.fetchFullSchedule()
        let notices = try await env.xuexitongService.fetchNotices(maxPages: 2)
        env.schedule = schedule
        NishiFeatureStore.applyFetchedNotices(env, notices)
        if !env.isDemoMode {
            env.localStore.saveSchedule(schedule)
            try? env.keychain.saveString(trimmed, forKey: KeychainKey.xuexitongPhone)
        }
        if schedule.xnm > 0 {
            NishiFeatureStore.updateSettings(env, syncWidget: true, realignWeek: true) { settings in
                settings.xnm = schedule.xnm
                settings.term = schedule.term
                settings.lastScheduleSyncAt = Int64(Date().timeIntervalSince1970 * 1000)
            }
        } else {
            env.syncWidgetSnapshot()
        }
        return schedule
    }

    @discardableResult
    static func loginAcademic(env: AppEnvironment, account: String, password: String) async throws -> GradeSnapshot {
        let trimmed = account.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !password.isEmpty else {
            throw NishiError.invalidInput("请输入学号和教务密码")
        }
        try await env.academicService.login(account: trimmed, password: password)
        if !env.isDemoMode {
            try? env.keychain.saveString(trimmed, forKey: KeychainKey.academicAccount)
        }
        let snapshot = try await env.academicService.fetchGrades(term: env.settings.currentTerm)
        NishiFeatureStore.upsertGrades(env, snapshot)
        return snapshot
    }

    @discardableResult
    static func importAcademicCookie(
        env: AppEnvironment,
        header: String,
        account: String? = nil
    ) async throws -> GradeSnapshot {
        var cookie = header.trimmingCharacters(in: .whitespacesAndNewlines)
        if cookie.isEmpty, env.isDemoMode {
            cookie = "JSESSIONID=demo-session"
        }
        guard cookie.contains("=") else {
            throw NishiError.invalidInput("没有读取到教务 Cookie，请先在网页中完成登录")
        }
        if !env.isDemoMode, !cookie.uppercased().contains("JSESSIONID") {
            throw NishiError.invalidInput("页面里还没有 JSESSIONID，请先完成教务登录")
        }
        await env.academicService.seedSessionCookie(cookie)
        if !env.isDemoMode {
            try? env.keychain.saveString(cookie, forKey: KeychainKey.academicCookies)
            if let account {
                let trimmed = account.trimmingCharacters(in: .whitespacesAndNewlines)
                if !trimmed.isEmpty {
                    try? env.keychain.saveString(trimmed, forKey: KeychainKey.academicAccount)
                }
            }
        }
        let snapshot = try await env.academicService.fetchGrades(term: env.settings.currentTerm)
        NishiFeatureStore.upsertGrades(env, snapshot)
        return snapshot
    }
}
