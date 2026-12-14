import NishiCore
import SwiftUI

public struct AgendaListView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.colorScheme) private var colorScheme
    @State private var query = ""
    public let onSelectCourse: (CourseBlock) -> Void

    public init(onSelectCourse: @escaping (CourseBlock) -> Void) {
        self.onSelectCourse = onSelectCourse
    }

    public var body: some View {
        let courses = env.allMergedCourses
        let days = upcomingDays(index: ScheduleDayIndex(courses: courses))
        let paletteMap = NishiCoursePalette.paletteMap(for: courses, dark: colorScheme == .dark)
        let periods = Dictionary(env.settings.periodTimes.map { ($0.period, $0) }, uniquingKeysWith: { first, _ in first })
        let keyword = query.trimmingCharacters(in: .whitespacesAndNewlines)

        ScrollView {
            LazyVStack(spacing: 12) {
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass")
                        .foregroundStyle(NishiTheme.inkSecondary)
                    TextField("搜索课程、地点或老师", text: $query)
                        .textFieldStyle(.plain)
                    if !query.isEmpty {
                        Button {
                            query = ""
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .foregroundStyle(NishiTheme.inkTertiary)
                        }
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 9)
                .nishiCard(cornerRadius: 12)

                ForEach(days, id: \.date) { item in
                    let filtered = keyword.isEmpty ? item.courses : item.courses.filter { c in
                        c.name.localizedCaseInsensitiveContains(keyword)
                            || c.place.localizedCaseInsensitiveContains(keyword)
                            || c.teacher.localizedCaseInsensitiveContains(keyword)
                    }
                    if !filtered.isEmpty || keyword.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            HStack {
                                Text(dayTitle(item.date))
                                    .font(.headline)
                                    .foregroundStyle(NishiTheme.inkPrimary)
                                if item.isToday {
                                    NishiStatusPill(text: "今天", tint: NishiTheme.accentBlue)
                                }
                                Spacer()
                                Text(item.week.map { "第 \($0) 周" } ?? "非教学周")
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.inkSecondary)
                            }
                            if filtered.isEmpty {
                                Text("无安排课程")
                                    .font(.subheadline)
                                    .foregroundStyle(NishiTheme.inkTertiary)
                                    .padding(14)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .nishiCard(cornerRadius: 14)
                            } else {
                                VStack(spacing: 0) {
                                    ForEach(Array(filtered.enumerated()), id: \.element.id) { idx, course in
                                        let pal = paletteMap[course.name] ?? NishiCoursePalette.palette(at: idx, dark: colorScheme == .dark)
                                        let startP = periods[course.startPeriod]?.startText ?? "--:--"
                                        let endP = periods[course.endPeriod]?.endText ?? "--:--"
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
                                                Text("\(startP)–\(endP)")
                                                    .font(.caption.weight(.medium))
                                                    .monospacedDigit()
                                                    .foregroundStyle(NishiTheme.inkSecondary)
                                            }
                                            .padding(.horizontal, 14)
                                            .padding(.vertical, 10)
                                        }
                                        .buttonStyle(.plain)
                                        if idx < filtered.count - 1 {
                                            Divider().padding(.leading, 30)
                                        }
                                    }
                                }
                                .nishiCard(cornerRadius: 14)
                            }
                        }
                    }
                }
            }
            .padding(16)
        }
    }

    private struct DayAgenda {
        let date: Date
        let week: Int?
        let isToday: Bool
        let courses: [CourseBlock]
    }

    private func upcomingDays(index: ScheduleDayIndex) -> [DayAgenda] {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "Asia/Shanghai") ?? .current
        let today = cal.startOfDay(for: Date())
        return (0..<14).compactMap { offset -> DayAgenda? in
            guard let date = cal.date(byAdding: .day, value: offset, to: today) else { return nil }
            let week = TermCalculator.teachingWeek(termStart: env.settings.termStartDate, termWeeks: env.settings.termWeeks, on: date)
            let weekday = TermCalculator.isoWeekday(of: date)
            let courses = week.map { index.courses(forWeek: $0, dayOfWeek: weekday) } ?? []
            return DayAgenda(date: date, week: week, isToday: offset == 0, courses: courses)
        }
    }

    private static let dayTitleFormatter: DateFormatter = {
        let df = DateFormatter()
        df.locale = Locale(identifier: "zh_CN")
        df.timeZone = TimeZone(identifier: "Asia/Shanghai") ?? .current
        df.dateFormat = "M月d日 EEEE"
        return df
    }()

    private func dayTitle(_ date: Date) -> String {
        Self.dayTitleFormatter.string(from: date)
    }
}
