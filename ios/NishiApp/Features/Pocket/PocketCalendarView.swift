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
        let calendar = shanghaiCalendar()
        let monthParts = calendar.dateComponents([.year, .month], from: month)
        let year = monthParts.year ?? 0
        let monthNumber = monthParts.month ?? 0
        let days = monthCells(for: month, calendar: calendar)
        let markedDays = pocketMarkedDays(in: items, year: year, month: monthNumber)
        let selectedItems = pocketActivitiesOnDay(items, day: selected)
        let today = Date()

        ScrollView {
            VStack(spacing: 14) {
                Picker("范围", selection: $mine) {
                    Text("全部").tag(false)
                    Text("我的").tag(true)
                }
                .pickerStyle(.segmented)

                HStack {
                    Button {
                        shiftMonth(by: -1, calendar: calendar)
                    } label: {
                        Image(systemName: "chevron.left").padding(8)
                    }
                    .accessibilityLabel("上个月")
                    Spacer()
                    Text("\(year)年\(monthNumber)月")
                        .font(.headline)
                        .foregroundStyle(NishiTheme.inkPrimary)
                    Spacer()
                    Button("今天") {
                        let now = Date()
                        month = now
                        selected = now
                    }
                    .font(.subheadline)
                    Button {
                        shiftMonth(by: 1, calendar: calendar)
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
                                dayCell(date, calendar: calendar, today: today, markedDays: markedDays)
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

    private func shiftMonth(by delta: Int, calendar: Calendar) {
        guard let next = calendar.date(byAdding: .month, value: delta, to: month) else { return }
        month = next
        let now = Date()
        let nextParts = calendar.dateComponents([.year, .month], from: next)
        let nowParts = calendar.dateComponents([.year, .month], from: now)
        if nextParts.year == nowParts.year && nextParts.month == nowParts.month {
            selected = now
        } else if let firstDay = calendar.date(from: DateComponents(year: nextParts.year, month: nextParts.month, day: 1)) {
            selected = firstDay
        }
    }

    private func dayCell(_ date: Date, calendar: Calendar, today: Date, markedDays: Set<Int>) -> some View {
        let number = calendar.component(.day, from: date)
        let hasActivity = markedDays.contains(number)
        let isSelected = calendar.isDate(date, inSameDayAs: selected)
        let isToday = calendar.isDate(date, inSameDayAs: today)
        return Button {
            selected = date
        } label: {
            VStack(spacing: 3) {
                Text("\(number)")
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
        .accessibilityLabel(dayTitle(date, calendar: calendar))
    }

    private func load(force: Bool) async {
        let targetKey = loadKey
        if !force && loadedKey == targetKey { return }
        let parts = shanghaiCalendar().dateComponents([.year, .month], from: month)
        guard let year = parts.year, let monthNumber = parts.month else { return }
        busy = true
        items = []
        message = nil
        defer { busy = false }
        do {
            let fetched = try await env.pocketService.monthActivities(year: year, month: monthNumber, mine: mine)
            guard loadKey == targetKey else { return }
            items = pocketMergeUnique([], with: fetched, by: \.id)
            loadedKey = targetKey
            message = nil
        } catch is CancellationError {
            return
        } catch {
            guard loadKey == targetKey else { return }
            message = error.localizedDescription
        }
    }

    private func shanghaiCalendar() -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Shanghai") ?? .current
        return calendar
    }

    private func monthCells(for month: Date, calendar: Calendar) -> [Date?] {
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

    private func dayTitle(_ date: Date, calendar: Calendar) -> String {
        let parts = calendar.dateComponents([.month, .day], from: date)
        return "\(parts.month ?? 0)月\(parts.day ?? 0)日"
    }
}
