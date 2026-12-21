// CURSOR-OWNED: home-screen and lock-screen presentation for the next class.
import NishiCore
import SwiftUI
import WidgetKit

struct WidgetCourseLine: Identifiable {
    let id: String
    let name: String
    let place: String
    let timeRange: String
    let periodShort: String
    let isFocus: Bool
    let isPast: Bool
}

struct NextClassEntry: TimelineEntry {
    let date: Date
    let week: Int
    let weekdayLabel: String
    let status: String
    let courseName: String
    let place: String
    let timeRange: String
    let periodText: String
    let periodShort: String
    let isInProgress: Bool
    let refreshAt: Date?
    let lines: [WidgetCourseLine]

    static func placeholder(date: Date = Date()) -> NextClassEntry {
        NextClassEntry(
            date: date,
            week: 12,
            weekdayLabel: "周一",
            status: "下一节",
            courseName: "数据结构",
            place: "明科楼 713",
            timeRange: "14:10–15:50",
            periodText: "第6–7节",
            periodShort: "6-7",
            isInProgress: false,
            refreshAt: nil,
            lines: [
                WidgetCourseLine(id: "math", name: "高等数学", place: "明理楼 A-102", timeRange: "08:10–09:50", periodShort: "1-2", isFocus: false, isPast: true),
                WidgetCourseLine(id: "ds", name: "数据结构", place: "明科楼 713", timeRange: "14:10–15:50", periodShort: "6-7", isFocus: true, isPast: false),
            ]
        )
    }
}

struct NextClassProvider: TimelineProvider {
    func placeholder(in context: Context) -> NextClassEntry {
        NextClassEntry.placeholder()
    }

    func getSnapshot(in context: Context, completion: @escaping (NextClassEntry) -> Void) {
        completion(loadEntry(at: Date()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<NextClassEntry>) -> Void) {
        let now = Date()
        let entry = loadEntry(at: now)
        let refresh = entry.refreshAt.flatMap { $0 > now ? $0 : nil }
            ?? Calendar.current.date(byAdding: .minute, value: 30, to: now)
            ?? now.addingTimeInterval(1800)
        completion(Timeline(entries: [entry], policy: .after(refresh)))
    }

    private enum SharedSnapshotLoad {
        case unconfiguredGroup
        case empty
        case loaded(WidgetScheduleSnapshot)
    }

    private func loadSharedWidgetSnapshot() -> SharedSnapshotLoad {
        let groupId = (Bundle.main.object(forInfoDictionaryKey: "NishiAppGroupId") as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let resolvedGroupId = (groupId?.isEmpty == false ? groupId! : NishiLocalStore.sharedAppGroupId)
        guard let containerUrl = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: resolvedGroupId) else {
            return .unconfiguredGroup
        }
        let fileUrl = containerUrl.appendingPathComponent("widget_schedule_snapshot.json")
        if let data = try? Data(contentsOf: fileUrl),
           let decoded = try? JSONDecoder().decode(WidgetScheduleSnapshot.self, from: data) {
            return .loaded(decoded)
        }
        if let groupDefaults = UserDefaults(suiteName: resolvedGroupId),
           let data = groupDefaults.data(forKey: "widget_schedule_snapshot"),
           let decoded = try? JSONDecoder().decode(WidgetScheduleSnapshot.self, from: data) {
            return .loaded(decoded)
        }
        return .empty
    }

    private func loadEntry(at date: Date) -> NextClassEntry {
        let snapshot: WidgetScheduleSnapshot
        switch loadSharedWidgetSnapshot() {
        case .unconfiguredGroup:
            return NextClassEntry(
                date: date,
                week: 1,
                weekdayLabel: weekdayLabel(TermCalculator.isoWeekday(of: date)),
                status: "待配置共享组",
                courseName: "重签 App Group 后同步课表",
                place: "",
                timeRange: "",
                periodText: "",
                periodShort: "未共享",
                isInProgress: false,
                refreshAt: date.addingTimeInterval(1800),
                lines: []
            )
        case .empty:
            return NextClassEntry(
                date: date,
                week: 1,
                weekdayLabel: weekdayLabel(TermCalculator.isoWeekday(of: date)),
                status: "泥石课表",
                courseName: "打开应用同步",
                place: "",
                timeRange: "",
                periodText: "",
                periodShort: "课表",
                isInProgress: false,
                refreshAt: date.addingTimeInterval(1800),
                lines: []
            )
        case .loaded(let loaded):
            snapshot = loaded
        }
        let termStart = Date(timeIntervalSince1970: snapshot.termStartTimestamp)
        let weekday = TermCalculator.isoWeekday(of: date)
        guard !snapshot.courses.isEmpty,
              let week = TermCalculator.teachingWeek(termStart: termStart, termWeeks: snapshot.termWeeks, on: date) else {
            let empty = snapshot.courses.isEmpty
            return NextClassEntry(
                date: date, week: 0, weekdayLabel: weekdayLabel(weekday),
                status: empty ? "泥石课表" : "非教学周",
                courseName: empty ? "打开应用同步" : (date < termStart ? "学期尚未开始" : "学期已结束"),
                place: "", timeRange: "", periodText: "", periodShort: "",
                isInProgress: false, refreshAt: nextMorning(after: date), lines: []
            )
        }
        let today = resolve(snapshot.courses.filter { $0.coversWeek(week) && $0.dayOfWeek == weekday }, periods: snapshot.periodTimes)
        let nowMin = minutes(on: date)
        let current = today.first { nowMin >= $0.startMin && nowMin < $0.endMin }
        let upcoming = today.first { nowMin < $0.startMin }
        if let focus = current ?? upcoming {
            return makeEntry(
                date: date,
                week: min(max(week, 1), max(snapshot.termWeeks, 1)),
                weekday: weekday,
                focus: focus,
                inProgress: current != nil,
                today: today,
                refreshAt: dateAt(minutes: current != nil ? focus.endMin : focus.startMin, on: date)
            )
        }

        let tomorrow = shanghaiCalendar().date(byAdding: .day, value: 1, to: date) ?? date
        if let tomorrowWeek = TermCalculator.teachingWeek(termStart: termStart, termWeeks: snapshot.termWeeks, on: tomorrow) {
            let tomorrowWeekday = TermCalculator.isoWeekday(of: tomorrow)
            let tomorrowCourses = resolve(
                snapshot.courses.filter { $0.coversWeek(tomorrowWeek) && $0.dayOfWeek == tomorrowWeekday },
                periods: snapshot.periodTimes
            )
            if let first = tomorrowCourses.first {
                return NextClassEntry(
                    date: date,
                    week: min(max(week, 1), max(snapshot.termWeeks, 1)),
                    weekdayLabel: weekdayLabel(weekday),
                    status: "明日",
                    courseName: first.course.name,
                    place: first.course.place,
                    timeRange: "\(first.startText)–\(first.endText)",
                    periodText: periodText(first.course),
                    periodShort: periodShort(first.course),
                    isInProgress: false,
                    refreshAt: nextMorning(after: date),
                    lines: lines(from: today, focusID: nil, nowMin: nowMin)
                )
            }
        }

        return NextClassEntry(
            date: date,
            week: min(max(week, 1), max(snapshot.termWeeks, 1)),
            weekdayLabel: weekdayLabel(weekday),
            status: "今日无课",
            courseName: "好好休息",
            place: "",
            timeRange: "",
            periodText: "第 \(min(max(week, 1), max(snapshot.termWeeks, 1))) 周",
            periodShort: "无课",
            isInProgress: false,
            refreshAt: nextMorning(after: date),
            lines: lines(from: today, focusID: nil, nowMin: nowMin)
        )
    }

    private func makeEntry(
        date: Date,
        week: Int,
        weekday: Int,
        focus: ResolvedCourse,
        inProgress: Bool,
        today: [ResolvedCourse],
        refreshAt: Date
    ) -> NextClassEntry {
        return NextClassEntry(
            date: date,
            week: week,
            weekdayLabel: weekdayLabel(weekday),
            status: inProgress ? "正在上课" : "下一节",
            courseName: focus.course.name,
            place: focus.course.place,
            timeRange: "\(focus.startText)–\(focus.endText)",
            periodText: periodText(focus.course),
            periodShort: periodShort(focus.course),
            isInProgress: inProgress,
            refreshAt: refreshAt,
            lines: lines(from: today, focusID: focus.course.stableKey, nowMin: minutes(on: date))
        )
    }

    private func lines(from courses: [ResolvedCourse], focusID: String?, nowMin: Int) -> [WidgetCourseLine] {
        courses.map { item in
            WidgetCourseLine(
                id: item.course.stableKey,
                name: item.course.name,
                place: item.course.place,
                timeRange: "\(item.startText)–\(item.endText)",
                periodShort: periodShort(item.course),
                isFocus: item.course.stableKey == focusID,
                isPast: item.endMin <= nowMin
            )
        }
    }

    private struct ResolvedCourse {
        let course: CourseBlock
        let startText: String
        let endText: String
        let startMin: Int
        let endMin: Int
    }

    private func resolve(_ courses: [CourseBlock], periods: [PeriodTime]) -> [ResolvedCourse] {
        var map: [Int: PeriodTime] = [:]
        for period in periods {
            map[period.period] = period
        }
        return courses.compactMap { course in
            guard let start = map[course.startPeriod] else { return nil }
            let end = map[course.endPeriod] ?? start
            return ResolvedCourse(
                course: course,
                startText: start.startText,
                endText: end.endText,
                startMin: start.startMinutesFromMidnight,
                endMin: end.endMinutesFromMidnight
            )
        }
        .sorted { $0.startMin < $1.startMin }
    }

    private func periodText(_ course: CourseBlock) -> String {
        course.startPeriod == course.endPeriod ? "第\(course.startPeriod)节" : "第\(course.startPeriod)–\(course.endPeriod)节"
    }

    private func periodShort(_ course: CourseBlock) -> String {
        course.startPeriod == course.endPeriod ? "\(course.startPeriod)" : "\(course.startPeriod)-\(course.endPeriod)"
    }

    private func weekdayLabel(_ weekday: Int) -> String {
        let names = ["一", "二", "三", "四", "五", "六", "日"]
        let index = min(max(weekday, 1), 7) - 1
        return "周\(names[index])"
    }

    private func minutes(on date: Date) -> Int {
        let parts = shanghaiCalendar().dateComponents([.hour, .minute], from: date)
        return (parts.hour ?? 0) * 60 + (parts.minute ?? 0)
    }

    private func dateAt(minutes: Int, on date: Date) -> Date {
        let calendar = shanghaiCalendar()
        let start = calendar.startOfDay(for: date)
        return calendar.date(byAdding: .minute, value: minutes, to: start) ?? date.addingTimeInterval(1800)
    }

    private func nextMorning(after date: Date) -> Date {
        let calendar = shanghaiCalendar()
        let start = calendar.startOfDay(for: date)
        let tomorrow = calendar.date(byAdding: .day, value: 1, to: start) ?? date
        return calendar.date(byAdding: .hour, value: 7, to: tomorrow) ?? date.addingTimeInterval(8 * 3600)
    }

    private func shanghaiCalendar() -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Shanghai") ?? .current
        return calendar
    }
}

struct NextClassWidgetView: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.colorScheme) private var colorScheme
    let entry: NextClassEntry

    var body: some View {
        ZStack {
            if isAccessory {
                AccessoryWidgetBackground()
            }
            content
        }
        .containerBackground(fillStyle, for: .widget)
    }

    private var fillStyle: AnyShapeStyle {
        if isAccessory {
            return AnyShapeStyle(.fill.tertiary)
        }
        let colors: [Color] = colorScheme == .dark
            ? [Color(red: 0.11, green: 0.16, blue: 0.24), Color(red: 0.07, green: 0.09, blue: 0.13)]
            : [Color(red: 0.94, green: 0.96, blue: 0.99), Color(red: 0.84, green: 0.90, blue: 0.97)]
        return AnyShapeStyle(LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing))
    }

    @ViewBuilder
    private var content: some View {
        switch family {
        case .systemMedium:
            medium
        case .accessoryRectangular:
            rectangular
        case .accessoryCircular:
            circular
        case .accessoryInline:
            Text("\(entry.courseName) \(entry.timeRange)")
                .lineLimit(1)
        default:
            small
        }
    }

    private var small: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text("泥石")
                Spacer()
                Text(entry.week > 0 ? "第\(entry.week)周 \(entry.weekdayLabel)" : entry.weekdayLabel)
            }
            .font(.caption2.weight(.semibold))
            .foregroundStyle(.secondary)
            Text(entry.status)
                .font(.caption2.weight(.bold))
                .foregroundStyle(entry.isInProgress ? Color.green : Color.blue)
            Text(entry.courseName)
                .font(.headline)
                .lineLimit(2)
                .minimumScaleFactor(0.75)
                .widgetAccentable()
            Spacer(minLength: 0)
            if !entry.place.isEmpty {
                Label(entry.place, systemImage: "mappin.and.ellipse")
                    .font(.caption2)
                    .lineLimit(1)
                    .foregroundStyle(.secondary)
            }
            Text([entry.timeRange, entry.periodText].filter { !$0.isEmpty }.joined(separator: "  "))
                .font(.caption.weight(.semibold))
                .monospacedDigit()
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private var medium: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(entry.status)
                    .font(.caption2.weight(.bold))
                    .foregroundStyle(entry.isInProgress ? Color.green : Color.blue)
                Text(entry.courseName)
                    .font(.headline)
                    .lineLimit(2)
                    .minimumScaleFactor(0.8)
                    .widgetAccentable()
                if !entry.place.isEmpty {
                    Text(entry.place)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                Text(entry.timeRange)
                    .font(.caption.weight(.semibold))
                    .monospacedDigit()
                Text(entry.week > 0 ? "\(entry.weekdayLabel) · 第\(entry.week)周" : entry.weekdayLabel)
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            VStack(alignment: .leading, spacing: 5) {
                Text("今日")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(.secondary)
                if entry.lines.isEmpty {
                    Text("没有其他课程")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                } else {
                    ForEach(entry.lines.prefix(4)) { line in
                        HStack(spacing: 6) {
                            Text(line.periodShort)
                                .font(.caption2.monospacedDigit().weight(line.isFocus ? .bold : .regular))
                                .frame(width: 28, alignment: .leading)
                            Text(line.name)
                                .font(.caption2.weight(line.isFocus ? .semibold : .regular))
                                .lineLimit(1)
                            Spacer(minLength: 0)
                        }
                        .foregroundStyle(line.isPast && !line.isFocus ? Color.secondary : Color.primary)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(entry.status)
                .font(.caption2)
                .widgetAccentable()
            Text(entry.courseName)
                .font(.headline)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            Text([entry.timeRange, entry.place].filter { !$0.isEmpty }.joined(separator: " "))
                .font(.caption2)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }

    private var circular: some View {
        VStack(spacing: 2) {
            Image(systemName: entry.isInProgress ? "book.fill" : "calendar")
                .font(.caption.weight(.semibold))
            Text(entry.periodShort)
                .font(.caption2.weight(.bold))
                .monospacedDigit()
                .minimumScaleFactor(0.5)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var isAccessory: Bool {
        switch family {
        case .accessoryCircular, .accessoryRectangular, .accessoryInline:
            return true
        default:
            return false
        }
    }
}

@main
struct NextClassWidget: Widget {
    let kind = "NextClassWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: NextClassProvider()) { entry in
            NextClassWidgetView(entry: entry)
        }
        .configurationDisplayName("下一节课")
        .description("在桌面和锁屏查看正在上或即将开始的课程、教室和节次。")
        .supportedFamilies([
            .systemSmall,
            .systemMedium,
            .accessoryCircular,
            .accessoryRectangular,
            .accessoryInline,
        ])
    }
}
