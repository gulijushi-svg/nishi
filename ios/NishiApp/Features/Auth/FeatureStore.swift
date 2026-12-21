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
        upsertManyGrades(env, [snapshot], allowEmptyOverwrite: true)
    }

    static func upsertManyGrades(
        _ env: AppEnvironment,
        _ incoming: [GradeSnapshot],
        allowEmptyOverwrite: Bool = false
    ) {
        guard !incoming.isEmpty else { return }
        var snapshots = env.gradeSnapshots
        for snapshot in incoming {
            if let existingIndex = snapshots.firstIndex(where: { $0.xnm == snapshot.xnm && $0.term == snapshot.term }) {
                if !allowEmptyOverwrite && snapshot.records.isEmpty && !snapshots[existingIndex].records.isEmpty {
                    continue
                }
                snapshots[existingIndex] = snapshot
            } else {
                snapshots.append(snapshot)
            }
        }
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
                env.discardXuexitongSchedule()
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
        guard !schedule.courses.isEmpty else { throw NishiError.server("未获取到有效课程，已保留原课表") }
        env.replaceSchedule(schedule, source: .xuexitong)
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

        let fetched = try await fetchAcademicBundle(using: env.academicService, preferredTerm: env.settings.currentTerm)
        try Task.checkCancellation()
        guard env.isValidSession(epoch: startEpoch, demo: startDemo) else {
            throw CancellationError()
        }

        return commitAcademicBundle(
            env: env,
            schedule: fetched.schedule,
            student: fetched.student,
            gradeSnapshots: fetched.grades,
            account: trimmed
        )
    }

    @discardableResult
    static func importAcademicCookie(
        env: AppEnvironment,
        header: String,
        account: String? = nil
    ) async throws -> GradeSnapshot {
        try await importAcademicSession(env: env, header: header, webBundle: nil, account: account)
    }

    @discardableResult
    static func importAcademicSession(
        env: AppEnvironment,
        header: String,
        webBundle: AcademicWebInPageBundle?,
        account: String? = nil
    ) async throws -> GradeSnapshot {
        let startEpoch = env.sessionEpoch
        let startDemo = env.isDemoMode
        var cookie = header.trimmingCharacters(in: .whitespacesAndNewlines)
        if cookie.isEmpty, startDemo {
            cookie = "JSESSIONID=demo-session"
        }

        let preferredTerm = env.settings.currentTerm
        var schedule: CachedSchedule?
        var student: StudentInfo?
        var gradeSnapshots: [GradeSnapshot] = []

        if let webBundle {
            let parsed = parseWebInPageBundle(webBundle, fallbackTerm: preferredTerm)
            schedule = parsed.schedule
            student = parsed.student
            gradeSnapshots = parsed.grades
        }

        let hasWebData = !(schedule?.courses.isEmpty ?? true)
            || hasNonEmptyStudent(student)
            || !gradeSnapshots.isEmpty

        if startDemo {
            let fetched = try await fetchAcademicBundle(using: env.academicService, preferredTerm: preferredTerm)
            schedule = fetched.schedule
            student = fetched.student
            gradeSnapshots = fetched.grades
        } else if !hasWebData {
            guard cookie.contains("=") else {
                throw NishiError.invalidInput("没有读取到教务会话，请先在网页中完成登录")
            }
            if !cookie.uppercased().contains("JSESSIONID") {
                throw NishiError.invalidInput("页面里还没有 JSESSIONID，请先完成教务登录")
            }
            let verifier = AcademicClient()
            await verifier.seedSessionCookie(cookie)
            let fetched = try await fetchAcademicBundle(using: verifier, preferredTerm: preferredTerm)
            schedule = fetched.schedule
            student = fetched.student
            gradeSnapshots = fetched.grades
        } else if cookie.contains("=") {
            // Supplement any missing pieces (e.g., schedule or multi-term grades) if cookie works externally too.
            let verifier = AcademicClient()
            await verifier.seedSessionCookie(cookie)
            if schedule?.courses.isEmpty != false, let netSchedule = try? await verifier.fetchSchedule(term: nil) {
                schedule = netSchedule
            }
            if !hasNonEmptyStudent(student), let netStudent = try? await verifier.fetchStudentInfo() {
                student = netStudent
            }
            if gradeSnapshots.allSatisfy(\.records.isEmpty), let netGrades = try? await verifier.fetchAllGrades(preferredTerm: preferredTerm) {
                if !netGrades.isEmpty {
                    gradeSnapshots = netGrades
                }
            }
        }

        try Task.checkCancellation()
        guard env.isValidSession(epoch: startEpoch, demo: startDemo) else {
            throw CancellationError()
        }

        if !cookie.isEmpty {
            try await env.persistAcademicCookies(cookie)
        } else {
            env.hasAcademicSession = true
        }

        return commitAcademicBundle(
            env: env,
            schedule: schedule,
            student: student,
            gradeSnapshots: gradeSnapshots,
            account: account
        )
    }

    private static func fetchAcademicBundle(
        using service: any AcademicServicing,
        preferredTerm: TermSpec
    ) async throws -> (schedule: CachedSchedule?, student: StudentInfo?, grades: [GradeSnapshot]) {
        var schedule: CachedSchedule?
        var student: StudentInfo?
        var grades: [GradeSnapshot] = []
        var firstError: Error?

        do {
            schedule = try await service.fetchSchedule(term: nil)
        } catch NishiError.sessionExpired(let msg) {
            throw NishiError.sessionExpired(msg)
        } catch {
            if error is CancellationError { throw error }
            firstError = firstError ?? error
        }

        do {
            student = try await service.fetchStudentInfo()
        } catch NishiError.sessionExpired(let msg) {
            throw NishiError.sessionExpired(msg)
        } catch {
            if error is CancellationError { throw error }
            firstError = firstError ?? error
        }

        let gradeTarget = (schedule?.xnm ?? 0) > 0
            ? TermSpec(xnm: schedule!.xnm, term: schedule!.term)
            : preferredTerm
        do {
            grades = try await service.fetchAllGrades(preferredTerm: gradeTarget)
        } catch NishiError.sessionExpired(let msg) {
            throw NishiError.sessionExpired(msg)
        } catch {
            if error is CancellationError { throw error }
            firstError = firstError ?? error
        }

        let gotAnything = !(schedule?.courses.isEmpty ?? true)
            || hasNonEmptyStudent(schedule?.student)
            || hasNonEmptyStudent(student)
            || !grades.isEmpty
        if !gotAnything, let firstError {
            throw firstError
        }
        return (schedule, student, grades)
    }

    static func parseWebInPageBundle(
        _ bundle: AcademicWebInPageBundle,
        fallbackTerm: TermSpec
    ) -> (schedule: CachedSchedule?, student: StudentInfo?, grades: [GradeSnapshot]) {
        let resolvedTerm: TermSpec = {
            if let xnm = Int(bundle.xnm.trimmingCharacters(in: .whitespacesAndNewlines)), xnm >= 2000 {
                let t: Int
                switch bundle.xqm.trimmingCharacters(in: .whitespacesAndNewlines) {
                case "3": t = 1
                case "12": t = 2
                case "16": t = 3
                default: t = Int(bundle.xqm) ?? fallbackTerm.term
                }
                return TermSpec(xnm: xnm, term: (1...3).contains(t) ? t : 1)
            }
            return fallbackTerm
        }()

        var schedule: CachedSchedule?
        var student: StudentInfo?
        var grades: [GradeSnapshot] = []

        if !bundle.scheduleBody.isEmpty {
            let wrapped: [String: Any] = [
                "xnm": String(resolvedTerm.xnm),
                "xqm": bundle.xqm.isEmpty ? (resolvedTerm.term == 2 ? "12" : (resolvedTerm.term == 3 ? "16" : "3")) : bundle.xqm,
                "data": bundle.scheduleBody,
            ]
            schedule = WebScheduleParser.parse(raw: wrapped)
            student = mergeStudent(student ?? StudentInfo(), WebScheduleParser.parseStudent(from: Data(bundle.scheduleBody.utf8)))
        }

        if !bundle.studentBody.isEmpty {
            let parsedStudent = WebScheduleParser.parseStudent(from: Data(bundle.studentBody.utf8))
                ?? WebScheduleParser.parseStudentHTML(bundle.studentBody)
            student = mergeStudent(student ?? StudentInfo(), parsedStudent)
        }

        if !bundle.allGradesBody.isEmpty {
            let data = Data(bundle.allGradesBody.utf8)
            let multi = GradeParser.parseMultiTermJSON(data: data, fallbackTerm: resolvedTerm)
            if !multi.isEmpty {
                grades = multi
            }
            student = mergeStudent(student ?? StudentInfo(), GradeParser.parseStudentFromGradeJSON(data: data))
        }

        if grades.isEmpty, !bundle.termGradesBody.isEmpty {
            let data = Data(bundle.termGradesBody.utf8)
            let xqmStr = bundle.xqm.isEmpty ? (resolvedTerm.term == 2 ? "12" : (resolvedTerm.term == 3 ? "16" : "3")) : bundle.xqm
            if var json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                json["xnm"] = resolvedTerm.xnm
                json["xqm"] = xqmStr
                if let snap = GradeParser.parseJSON(raw: json) {
                    grades = [snap]
                }
            } else if let htmlSnap = GradeParser.parseHTML(html: bundle.termGradesBody, xnm: resolvedTerm.xnm, term: resolvedTerm.term) {
                grades = [htmlSnap]
            }
            student = mergeStudent(student ?? StudentInfo(), GradeParser.parseStudentFromGradeJSON(data: data))
        }

        if let s = student, !hasNonEmptyStudent(s) {
            student = nil
        }
        return (schedule, student, grades)
    }

    @discardableResult
    static func commitAcademicBundle(
        env: AppEnvironment,
        schedule: CachedSchedule?,
        student: StudentInfo?,
        gradeSnapshots: [GradeSnapshot],
        account: String?
    ) -> GradeSnapshot {
        let currentId = [env.keychain.loadString(forKey: KeychainKey.academicAccount), env.schedule?.student.studentId]
            .compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }.first { !$0.isEmpty }
        let newId = [student?.studentId, schedule?.student.studentId, account]
            .compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }.first { !$0.isEmpty }
        if !env.isDemoMode, let currentId, let newId, currentId != newId {
            env.clearAcademicData()
        }
        let gradeStudentName = gradeSnapshots.first(where: { !$0.studentName.isEmpty })?.studentName ?? ""
        var mergedStudent = mergeStudent(env.schedule?.student ?? StudentInfo(), schedule?.student)
        mergedStudent = mergeStudent(mergedStudent, student)
        if mergedStudent.name.isEmpty && !gradeStudentName.isEmpty {
            mergedStudent.name = gradeStudentName
        }
        if mergedStudent.studentId.isEmpty, let account {
            let trimmed = account.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                mergedStudent.studentId = trimmed
            }
        }

        if var importedSchedule = schedule, !importedSchedule.courses.isEmpty {
            importedSchedule.student = mergedStudent
            env.replaceSchedule(importedSchedule, source: .academic)
            NishiFeatureStore.updateSettings(env, syncWidget: !env.isDemoMode, realignWeek: true) { settings in
                applySyncedScheduleMetadata(importedSchedule, to: &settings)
            }
        } else if hasNonEmptyStudent(mergedStudent) {
            var updated = env.schedule ?? CachedSchedule(
                xnm: schedule?.xnm ?? env.settings.xnm,
                term: schedule?.term ?? env.settings.term,
                fetchedAt: Int64(Date().timeIntervalSince1970 * 1000)
            )
            updated.student = mergedStudent
            env.schedule = updated
            if !env.isDemoMode {
                env.localStore.saveSchedule(updated)
            }
        }

        if !env.isDemoMode {
            let resolvedAccount = !mergedStudent.studentId.isEmpty
                ? mergedStudent.studentId
                : (account?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "")
            if !resolvedAccount.isEmpty {
                try? env.keychain.saveString(resolvedAccount, forKey: KeychainKey.academicAccount)
            }
        }

        if !gradeSnapshots.isEmpty {
            NishiFeatureStore.upsertManyGrades(env, gradeSnapshots)
        }
        env.hasAcademicSession = true

        return gradeSnapshots.first(where: { !$0.records.isEmpty })
            ?? gradeSnapshots.first
            ?? GradeSnapshot(xnm: env.settings.xnm, term: env.settings.term, fetchedAt: Int64(Date().timeIntervalSince1970 * 1000))
    }

    static func mergeStudent(_ base: StudentInfo, _ extra: StudentInfo?) -> StudentInfo {
        guard let extra else { return base }
        return StudentInfo(
            name: !extra.name.isEmpty ? extra.name : base.name,
            studentId: !extra.studentId.isEmpty ? extra.studentId : base.studentId,
            className: !extra.className.isEmpty ? extra.className : base.className,
            department: !extra.department.isEmpty ? extra.department : base.department,
            major: !extra.major.isEmpty ? extra.major : base.major,
            grade: !extra.grade.isEmpty ? extra.grade : base.grade
        )
    }

    private static func hasNonEmptyStudent(_ info: StudentInfo?) -> Bool {
        guard let info else { return false }
        return !info.name.isEmpty || !info.studentId.isEmpty || !info.className.isEmpty
            || !info.department.isEmpty || !info.major.isEmpty || !info.grade.isEmpty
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
