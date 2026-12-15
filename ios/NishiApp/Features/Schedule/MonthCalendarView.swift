import NishiCore
import SwiftUI

public struct MonthCalendarView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.colorScheme) private var colorScheme
    @State private var displayMonth: Date = Date()
    @State private var selectedDate: Date = Date()
    public let onSelectCourse: (CourseBlock) -> Void

    private let weekdayHeaders = ["一", "二", "三", "四", "五", "六", "日"]

    public init(onSelectCourse: @escaping (CourseBlock) -> Void) {
        self.onSelectCourse = onSelectCourse
    }

    public var body: some View {
        let days = monthCells(for: displayMonth)
        let today = Date()
        let courses = env.allMergedCourses
        let index = ScheduleDayIndex(courses: courses)
        let paletteMap = NishiCoursePalette.paletteMap(for: courses, dark: colorScheme == .dark)
        let selectedWeek = teachingWeek(on: selectedDate)
        let selectedCourses = selectedWeek.map { index.courses(forWeek: $0, dayOfWeek: TermCalculator.isoWeekday(of: selectedDate)) } ?? []
        let weekLabel = selectedWeek.map { "第 \($0) 周" } ?? "非教学周"

        ScrollView {
            VStack(spacing: 14) {
                HStack {
                    Button {
                        displayMonth = shiftMonth(displayMonth, by: -1)
                    } label: {
                        Image(systemName: "chevron.left")
                            .padding(8)
                    }
                    Spacer()
                    Text(monthTitle(displayMonth))
                        .font(.headline)
                        .foregroundStyle(NishiTheme.inkPrimary)
                    Spacer()
                    Button {
                        displayMonth = shiftMonth(displayMonth, by: 1)
                    } label: {
                        Image(systemName: "chevron.right")
                            .padding(8)
                    }
                }
                .padding(.horizontal, 8)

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
                                let hasCourses = teachingWeek(on: date).map {
                                    index.hasCourses(forWeek: $0, dayOfWeek: TermCalculator.isoWeekday(of: date))
                                } ?? false
                                let isSelected = isSameDay(date, selectedDate)
                                let isToday = isSameDay(date, today)

                                Button {
                                    selectedDate = date
                                } label: {
                                    VStack(spacing: 3) {
                                        Text("\(dayNumber(date))")
                                            .font(.subheadline.weight(isSelected || isToday ? .bold : .regular))
                                            .monospacedDigit()
                                            .foregroundStyle(isSelected ? Color.white : (isToday ? NishiTheme.accentBlue : NishiTheme.inkPrimary))
                                            .frame(width: 30, height: 30)
                                            .background(Circle().fill(isSelected ? NishiTheme.accentBlue : Color.clear))

                                        Circle()
                                            .fill(hasCourses ? (isSelected ? Color.white : NishiTheme.signalGreen) : Color.clear)
                                            .frame(width: 5, height: 5)
                                    }
                                    .frame(maxWidth: .infinity)
                                }
                                .buttonStyle(.plain)
                            } else {
                                Color.clear.frame(height: 38)
                            }
                        }
                    }
                }
                .padding(14)
                .nishiCard(cornerRadius: 16)

                VStack(alignment: .leading, spacing: 8) {
                    NishiSectionHeader(
                        title: selectedDateTitle(selectedDate),
                        trailing: "\(weekLabel) · \(selectedCourses.count) 节"
                    )
                    if selectedCourses.isEmpty {
                        NishiEmptyState(systemName: "calendar.badge.checkmark", title: "当日无课程", message: "可以自由安排自习或休息。")
                            .nishiCard(cornerRadius: 16)
                    } else {
                        VStack(spacing: 0) {
                            ForEach(Array(selectedCourses.enumerated()), id: \.element.id) { idx, course in
                                let pal = paletteMap[course.name] ?? NishiCoursePalette.palette(at: idx, dark: colorScheme == .dark)
                                Button {
                                    onSelectCourse(course)
                                } label: {
                                    HStack(spacing: 12) {
                                        RoundedRectangle(cornerRadius: 3)
                                            .fill(pal.dot)
                                            .frame(width: 4, height: 32)
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(course.name)
                                                .font(.body.weight(.semibold))
                                                .foregroundStyle(NishiTheme.inkPrimary)
                                            Text([course.place, course.teacher].filter { !$0.isEmpty }.joined(separator: " · "))
                                                .font(.caption)
                                                .foregroundStyle(NishiTheme.inkSecondary)
                                        }
                                        Spacer()
                                        Text("第\(course.startPeriod)-\(course.endPeriod)节")
                                            .font(.caption)
                                            .monospacedDigit()
                                            .foregroundStyle(NishiTheme.inkSecondary)
                                    }
                                    .padding(.horizontal, 14)
                                    .padding(.vertical, 12)
                                }
                                .buttonStyle(.plain)
                                if idx < selectedCourses.count - 1 {
                                    Divider().padding(.leading, 30)
                                }
                            }
                        }
                        .nishiCard(cornerRadius: 16)
                    }
                }
            }
            .padding(16)
        }
    }

    private let shanghaiCal: Calendar = {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "Asia/Shanghai") ?? .current
        return cal
    }()

    private func teachingWeek(on date: Date) -> Int? {
        TermCalculator.teachingWeek(termStart: env.settings.termStartDate, termWeeks: env.settings.termWeeks, on: date)
    }

    private func monthCells(for monthDate: Date) -> [Date?] {
        let cal = shanghaiCal
        let comps = cal.dateComponents([.year, .month], from: monthDate)
        guard let firstDay = cal.date(from: comps),
              let range = cal.range(of: .day, in: .month, for: firstDay) else { return [] }
        let leadingEmpty = TermCalculator.isoWeekday(of: firstDay) - 1
        var cells: [Date?] = Array(repeating: nil, count: leadingEmpty)
        for day in range {
            if let d = cal.date(byAdding: .day, value: day - 1, to: firstDay) {
                cells.append(d)
            }
        }
        return cells
    }

    private func shiftMonth(_ date: Date, by months: Int) -> Date {
        shanghaiCal.date(byAdding: .month, value: months, to: date) ?? date
    }

    private func isSameDay(_ a: Date, _ b: Date) -> Bool {
        shanghaiCal.isDate(a, inSameDayAs: b)
    }

    private func dayNumber(_ date: Date) -> Int {
        shanghaiCal.component(.day, from: date)
    }

    private func monthTitle(_ date: Date) -> String {
        let df = DateFormatter()
        df.locale = Locale(identifier: "zh_CN")
        df.timeZone = shanghaiCal.timeZone
        df.dateFormat = "yyyy年 M月"
        return df.string(from: date)
    }

    private func selectedDateTitle(_ date: Date) -> String {
        let df = DateFormatter()
        df.locale = Locale(identifier: "zh_CN")
        df.timeZone = shanghaiCal.timeZone
        df.dateFormat = "M月d日 EEEE"
        return df.string(from: date)
    }
}
