// CURSOR-OWNED: term start, week count, and the 13-period timetable.
import NishiCore
import SwiftUI

struct TermSettingsView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss
    @State private var xnm = 2025
    @State private var term = 1
    @State private var startDate = Date()
    @State private var weeks = 18
    @State private var yearOptions: [Int] = Array(2018...2035)
    @State private var didLoad = false

    var body: some View {
        Form {
            Section("学期") {
                Picker("学年", selection: $xnm) {
                    ForEach(yearOptions, id: \.self) { year in
                        Text("\(year)-\(year + 1)").tag(year)
                    }
                }
                Picker("学期", selection: $term) {
                    Text("第 1 学期").tag(1)
                    Text("第 2 学期").tag(2)
                    Text("第 3 学期").tag(3)
                }
            }

            Section("开学与周数") {
                DatePicker("开学日期", selection: $startDate, displayedComponents: .date)
                Stepper(value: $weeks, in: 1...30) {
                    Text("学期周数 \(weeks)")
                }
                LabeledContent("今天所在周", value: "第 \(previewWeek) 周")
                Button("填入该学期推荐开学周一") {
                    startDate = TermCalculator.defaultTermStart(xnm: xnm, term: term)
                }
            }

            Section {
                Text("第 1 周从开学日期当天算起。推荐日期是该学期常见开学日所在的周一，保存后课表和小组件会一起更新。")
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
        }
        .navigationTitle("学期设置")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("保存") { save() }
            }
        }
        .onAppear(perform: loadIfNeeded)
        .environment(\.calendar, NishiFormat.shanghaiCalendar)
        .environment(\.timeZone, NishiFormat.shanghai)
    }

    private var previewWeek: Int {
        TermCalculator.clampWeek(TermCalculator.weekOf(termStart: startDate), termWeeks: weeks)
    }

    private func loadIfNeeded() {
        guard !didLoad else { return }
        didLoad = true
        let settings = env.settings
        xnm = settings.xnm
        term = min(max(settings.term, 1), 3)
        startDate = settings.termStartDate
        weeks = min(max(settings.termWeeks, 1), 30)
        yearOptions = Array((settings.xnm - 2)...(settings.xnm + 1))
        if !yearOptions.contains(xnm) {
            yearOptions.append(xnm)
            yearOptions.sort()
        }
    }

    private func save() {
        let chosenWeek = weeks
        let chosenStart = NishiFormat.shanghaiCalendar.startOfDay(for: startDate)
        let chosenYear = xnm
        let chosenTerm = term
        NishiFeatureStore.updateSettings(env, syncWidget: true, realignWeek: true) { settings in
            settings.xnm = chosenYear
            settings.term = chosenTerm
            settings.termStartTimestamp = chosenStart.timeIntervalSince1970
            settings.termWeeks = chosenWeek
        }
        dismiss()
    }
}

struct PeriodSettingsView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss
    @State private var drafts: [PeriodDraft] = []
    @State private var didLoad = false

    var body: some View {
        Form {
            if !invalidPeriods.isEmpty {
                Section {
                    NishiBanner(text: "第 \(invalidPeriods.map(String.init).joined(separator: "、")) 节的结束时间需要晚于开始时间。")
                }
            }
            Section {
                Button("恢复默认作息") { restoreDefaults() }
            }
            ForEach($drafts) { $draft in
                Section("第 \(draft.period) 节") {
                    DatePicker("开始", selection: $draft.start, displayedComponents: .hourAndMinute)
                    DatePicker("结束", selection: $draft.end, displayedComponents: .hourAndMinute)
                }
            }
        }
        .navigationTitle("作息时间")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("保存") { save() }
                    .disabled(!invalidPeriods.isEmpty || drafts.count != 13)
            }
        }
        .onAppear(perform: loadIfNeeded)
        .environment(\.locale, Locale(identifier: "zh_CN"))
        .environment(\.calendar, NishiFormat.shanghaiCalendar)
        .environment(\.timeZone, NishiFormat.shanghai)
    }

    private var invalidPeriods: [Int] {
        drafts.compactMap { draft in
            minutes(draft.end) > minutes(draft.start) ? nil : draft.period
        }
    }

    private func loadIfNeeded() {
        guard !didLoad else { return }
        didLoad = true
        drafts = Self.drafts(from: env.settings.periodTimes)
    }

    private func save(andDismiss: Bool = true) {
        guard invalidPeriods.isEmpty else { return }
        let times = drafts.map { draft -> PeriodTime in
            let start = clock(draft.start)
            let end = clock(draft.end)
            return PeriodTime(
                period: draft.period,
                startHour: start.hour,
                startMinute: start.minute,
                endHour: end.hour,
                endMinute: end.minute
            )
        }
        NishiFeatureStore.updateSettings(env, syncWidget: true) { settings in
            settings.periodTimes = times
        }
        if andDismiss {
            dismiss()
        }
    }

    private func restoreDefaults() {
        drafts = Self.drafts(from: defaultPeriodTimes())
        save(andDismiss: false)
    }

    private func minutes(_ date: Date) -> Int {
        let parts = clock(date)
        return parts.hour * 60 + parts.minute
    }

    private func clock(_ date: Date) -> (hour: Int, minute: Int) {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = NishiFormat.shanghai
        return (
            calendar.component(.hour, from: date),
            calendar.component(.minute, from: date)
        )
    }

    private static func drafts(from times: [PeriodTime]) -> [PeriodDraft] {
        let defaults = Dictionary(uniqueKeysWithValues: defaultPeriodTimes().map { ($0.period, $0) })
        var current: [Int: PeriodTime] = [:]
        for item in times {
            current[item.period] = item
        }
        return (1...13).map { period in
            let source = current[period] ?? defaults[period] ?? PeriodTime(period: period, startHour: 8, startMinute: 0, endHour: 8, endMinute: 45)
            return PeriodDraft(
                period: period,
                start: date(hour: source.startHour, minute: source.startMinute),
                end: date(hour: source.endHour, minute: source.endMinute)
            )
        }
    }

    private static func date(hour: Int, minute: Int) -> Date {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = NishiFormat.shanghai
        var parts = DateComponents()
        parts.calendar = calendar
        parts.timeZone = NishiFormat.shanghai
        parts.year = 2026
        parts.month = 1
        parts.day = 1
        parts.hour = hour
        parts.minute = minute
        return calendar.date(from: parts) ?? Date()
    }
}

private struct PeriodDraft: Identifiable {
    let period: Int
    var start: Date
    var end: Date
    var id: Int { period }
}
