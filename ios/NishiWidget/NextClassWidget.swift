// CURSOR-OWNED: Cursor expands NishiWidget/ with full lockscreen & home screen schedule widgets.
import NishiCore
import SwiftUI
import WidgetKit

struct NextClassEntry: TimelineEntry {
    let date: Date
    let courseName: String
    let subtitle: String
}

struct NextClassProvider: TimelineProvider {
    func placeholder(in context: Context) -> NextClassEntry {
        NextClassEntry(date: Date(), courseName: "数据结构", subtitle: "明科楼 713 · 14:10")
    }

    func getSnapshot(in context: Context, completion: @escaping (NextClassEntry) -> Void) {
        completion(loadEntry(at: Date()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<NextClassEntry>) -> Void) {
        let now = Date()
        let entry = loadEntry(at: now)
        let nextRefresh = Calendar.current.date(byAdding: .minute, value: 30, to: now) ?? now.addingTimeInterval(1800)
        completion(Timeline(entries: [entry], policy: .after(nextRefresh)))
    }

    private func loadEntry(at date: Date) -> NextClassEntry {
        guard let snap = NishiLocalStore.loadWidgetSnapshot() else {
            return NextClassEntry(date: date, courseName: "泥石课表", subtitle: "打开应用同步课程")
        }
        let week = TermCalculator.clampWeek(
            TermCalculator.weekOf(termStart: Date(timeIntervalSince1970: snap.termStartTimestamp), today: date),
            termWeeks: snap.termWeeks
        )
        let weekday = TermCalculator.isoWeekday(of: date)
        let today = snap.courses.filter { $0.coversWeek(week) && $0.dayOfWeek == weekday }
        if let first = today.first {
            let start = snap.periodTimes.first { $0.period == first.startPeriod }?.startText ?? ""
            let subtitle = [first.place, start].filter { !$0.isEmpty }.joined(separator: " · ")
            return NextClassEntry(date: date, courseName: first.name, subtitle: subtitle)
        }
        return NextClassEntry(date: date, courseName: "今日无课", subtitle: "第 \(week) 周")
    }
}

struct NextClassWidgetView: View {
    let entry: NextClassEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("泥石课表")
                .font(.caption2.weight(.semibold))
                .foregroundStyle(.secondary)
            Text(entry.courseName)
                .font(.headline)
                .lineLimit(2)
            Text(entry.subtitle)
                .font(.caption)
                .foregroundStyle(.secondary)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .containerBackground(.fill.tertiary, for: .widget)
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
        .description("在桌面查看今日下一节课程与教室。")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}
