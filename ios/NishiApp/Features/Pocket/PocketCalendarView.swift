import NishiCore
import SwiftUI

struct PocketCalendarView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var month = Date()
    @State private var selected = Date()
    @State private var mine = false
    @State private var items: [PocketActivity] = []
    @State private var loadedKey = ""
    @State private var busy = false
    @State private var message: String?

    private let weekdayHeaders = ["一", "二", "三", "四", "五", "六", "日"]

    var body: some View {
        let days = monthCells(for: month)
        let selectedItems = pocketActivitiesOnDay(items, day: selected)
        ScrollView {
            VStack(spacing: 14) {
                Picker("范围", selection: $mine) {
                    Text("全部").tag(false)
                    Text("我的").tag(true)
                }
                .pickerStyle(.segmented)

                HStack {
                    Button {
                        month = shift(month, by: -1)
                    } label: {
                        Image(systemName: "chevron.left").padding(8)
                    }
                    .accessibilityLabel("上个月")
                    Spacer()
                    Text(monthTitle(month))
                        .font(.headline)
                        .foregroundStyle(NishiTheme.inkPrimary)
                    Spacer()
                    Button {
                        month = shift(month, by: 1)
                    } label: {
                        Image(systemName: "chevron.right").padding(8)
                    }
                    .accessibilityLabel("下个月")
                }

                VStack(spacing: 8) {
                    HStack {
                        ForEach(weekdayHeaders, id: \.self) { label in
                            Text(label)
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(NishiTheme.inkSecondary)
                                .frame(maxWidth: .infinity)
                        }
                    }
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 4), count: 7), spacing: 6) {
                        ForEach(Array(days.enumerated()), id: \.offset) { _, date in
                            if let date {
                                dayCell(date)
                            } else {
                                Color.clear.frame(height: 38)
                            }
                        }
                    }
                }
                .padding(12)
                .nishiCard()

                if busy && items.isEmpty {
                    ProgressView()
                }
                if let message {
                    NishiBanner(text: message, tint: NishiTheme.signalRed)
                    Button("重试") { Task { await load(force: true) } }
                }
                if selectedItems.isEmpty && !busy && message == nil {
                    NishiEmptyState(systemName: "calendar", title: "这一天没有活动", message: "换一天，或切换到全部。")
                }
                ForEach(selectedItems) { activity in
                    NavigationLink(value: PocketRoute.detail(activity.id)) {
                        PocketActivityRow(activity: activity)
                            .padding(12)
                            .nishiCard()
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(16)
        }
        .background(NishiTheme.canvasBackground)
        .navigationTitle("活动日历")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: loadKey) { await load(force: false) }
    }

    private var loadKey: String {
        let parts = shanghaiCalendar().dateComponents([.year, .month], from: month)
        return "\(parts.year ?? 0)-\(parts.month ?? 0)-\(mine)"
    }

    private func dayCell(_ date: Date) -> some View {
        let hasActivity = !pocketActivitiesOnDay(items, day: date).isEmpty
        let isSelected = sameDay(date, selected)
        let isToday = sameDay(date, Date())
        return Button {
            selected = date
        } label: {
            VStack(spacing: 3) {
                Text("\(dayNumber(date))")
                    .font(.subheadline.weight(isSelected || isToday ? .bold : .regular))
                    .monospacedDigit()
                    .foregroundStyle(isSelected ? Color.white : (isToday ? NishiTheme.accentBlue : NishiTheme.inkPrimary))
                    .frame(width: 30, height: 30)
                    .background(Circle().fill(isSelected ? NishiTheme.accentBlue : Color.clear))
                Circle()
                    .fill(hasActivity ? (isSelected ? Color.white : NishiTheme.signalGreen) : Color.clear)
                    .frame(width: 5, height: 5)
            }
            .frame(maxWidth: .infinity)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(dayTitle(date))
    }

    private func load(force: Bool) async {
        if !force && loadedKey == loadKey { return }
        let parts = shanghaiCalendar().dateComponents([.year, .month], from: month)
        guard let year = parts.year, let monthNumber = parts.month else { return }
        busy = true
        defer { busy = false }
        do {
            items = try await env.pocketService.monthActivities(year: year, month: monthNumber, mine: mine)
            loadedKey = loadKey
            message = nil
        } catch {
            message = error.localizedDescription
        }
    }

    private func shanghaiCalendar() -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Shanghai") ?? .current
        return calendar
    }

    private func monthCells(for month: Date) -> [Date?] {
        let calendar = shanghaiCalendar()
        let parts = calendar.dateComponents([.year, .month], from: month)
        guard let start = calendar.date(from: parts),
              let range = calendar.range(of: .day, in: .month, for: start) else { return [] }
        let weekday = calendar.component(.weekday, from: start)
        let leading = (weekday + 5) % 7
        var cells: [Date?] = Array(repeating: nil, count: leading)
        for day in range {
            cells.append(calendar.date(byAdding: .day, value: day - 1, to: start))
        }
        return cells
    }

    private func shift(_ date: Date, by months: Int) -> Date {
        shanghaiCalendar().date(byAdding: .month, value: months, to: date) ?? date
    }

    private func monthTitle(_ date: Date) -> String {
        let parts = shanghaiCalendar().dateComponents([.year, .month], from: date)
        return "\(parts.year ?? 0)年\(parts.month ?? 0)月"
    }

    private func dayNumber(_ date: Date) -> Int {
        shanghaiCalendar().component(.day, from: date)
    }

    private func sameDay(_ lhs: Date, _ rhs: Date) -> Bool {
        let calendar = shanghaiCalendar()
        return calendar.isDate(lhs, inSameDayAs: rhs)
    }

    private func dayTitle(_ date: Date) -> String {
        let parts = shanghaiCalendar().dateComponents([.month, .day], from: date)
        return "\(parts.month ?? 0)月\(parts.day ?? 0)日"
    }
}
