import NishiCore
import SwiftUI

public struct WeekGridView: View {
    public let week: Int
    public let currentWeek: Int
    public let courses: [CourseBlock]
    public let allCourses: [CourseBlock]
    public let periodTimes: [PeriodTime]
    public let termStart: Date
    public let onSelectCourse: (CourseBlock) -> Void
    public let onSwipeWeek: (Int) -> Void

    @Environment(\.colorScheme) private var colorScheme

    private let timeColWidth: CGFloat = 34
    private let periodHeight: CGFloat = 54
    private let maxPeriod = 12
    private let dayLabels = ["一", "二", "三", "四", "五", "六", "日"]

    public init(
        week: Int,
        currentWeek: Int,
        courses: [CourseBlock],
        allCourses: [CourseBlock],
        periodTimes: [PeriodTime],
        termStart: Date,
        onSelectCourse: @escaping (CourseBlock) -> Void,
        onSwipeWeek: @escaping (Int) -> Void
    ) {
        self.week = week
        self.currentWeek = currentWeek
        self.courses = courses
        self.allCourses = allCourses
        self.periodTimes = periodTimes
        self.termStart = termStart
        self.onSelectCourse = onSelectCourse
        self.onSwipeWeek = onSwipeWeek
    }

    public var body: some View {
        let weekStartDate = TermCalculator.weekStart(termStart: termStart, week: week)
        let todayWeekday = TermCalculator.isoWeekday(of: Date())
        let paletteMap = NishiCoursePalette.paletteMap(for: allCourses, dark: colorScheme == .dark)

        VStack(spacing: 0) {
            dayHeaderRow(weekStartDate: weekStartDate, todayWeekday: todayWeekday)
                .padding(.horizontal, 8)
                .padding(.vertical, 6)
                .background(NishiTheme.cardBackground)

            Divider()

            ScrollView {
                GeometryReader { geo in
                    let gridWidth = max(100, geo.size.width - timeColWidth)
                    let dayWidth = gridWidth / 7.0
                    let totalHeight = CGFloat(maxPeriod) * periodHeight

                    ZStack(alignment: .topLeading) {
                        // Horizontal grid lines + period ruler
                        ForEach(1...maxPeriod, id: \.self) { period in
                            let y = CGFloat(period - 1) * periodHeight
                            let pTime = periodTimes.first { $0.period == period }
                            HStack(spacing: 0) {
                                VStack(spacing: 1) {
                                    Text("\(period)")
                                        .font(.caption2.weight(.semibold))
                                        .monospacedDigit()
                                        .foregroundStyle(NishiTheme.inkSecondary)
                                    if let pTime {
                                        Text(pTime.startText)
                                            .font(.system(size: 8.5).monospacedDigit())
                                            .foregroundStyle(NishiTheme.inkTertiary)
                                    }
                                }
                                .frame(width: timeColWidth, height: periodHeight)

                                Rectangle()
                                    .fill(NishiTheme.hairline.opacity(0.22))
                                    .frame(height: 0.5)
                                    .frame(maxWidth: .infinity, alignment: .top)
                            }
                            .offset(y: y)
                        }

                        // Vertical day separators
                        ForEach(1..<7, id: \.self) { col in
                            Rectangle()
                                .fill(NishiTheme.hairline.opacity(0.18))
                                .frame(width: 0.5, height: totalHeight)
                                .offset(x: timeColWidth + CGFloat(col) * dayWidth)
                        }

                        // Course blocks
                        ForEach(courses, id: \.id) { course in
                            let col = min(max(course.dayOfWeek - 1, 0), 6)
                            let startP = min(max(course.startPeriod, 1), maxPeriod)
                            let endP = min(max(course.endPeriod, startP), maxPeriod)
                            let span = CGFloat(endP - startP + 1)
                            let x = timeColWidth + CGFloat(col) * dayWidth + 2
                            let y = CGFloat(startP - 1) * periodHeight + 2
                            let width = max(12, dayWidth - 4)
                            let height = max(24, span * periodHeight - 4)
                            let pal = paletteMap[course.name] ?? NishiCoursePalette.palette(at: 0, dark: colorScheme == .dark)

                            Button {
                                onSelectCourse(course)
                            } label: {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(course.name)
                                        .font(.system(size: 11, weight: .semibold))
                                        .foregroundStyle(pal.title)
                                        .lineLimit(3)
                                    if !course.place.isEmpty {
                                        Text(course.place)
                                            .font(.system(size: 9.5))
                                            .foregroundStyle(pal.body)
                                            .lineLimit(2)
                                    }
                                    Spacer(minLength: 0)
                                }
                                .padding(4)
                                .frame(width: width, height: height, alignment: .topLeading)
                                .background(pal.container, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                                .overlay(
                                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                                        .strokeBorder(pal.dot.opacity(0.30), lineWidth: 0.5)
                                )
                            }
                            .buttonStyle(.plain)
                            .offset(x: x, y: y)
                        }
                    }
                    .frame(height: totalHeight)
                }
                .frame(height: CGFloat(maxPeriod) * periodHeight)
                .padding(.horizontal, 8)
                .padding(.bottom, 16)
            }
            .gesture(
                DragGesture(minimumDistance: 36, coordinateSpace: .local)
                    .onEnded { value in
                        if abs(value.translation.width) > abs(value.translation.height) * 1.4 {
                            if value.translation.width < -50 {
                                onSwipeWeek(1)
                            } else if value.translation.width > 50 {
                                onSwipeWeek(-1)
                            }
                        }
                    }
            )
        }
    }

    private func dayHeaderRow(weekStartDate: Date, todayWeekday: Int) -> some View {
        let cal = Calendar(identifier: .gregorian)
        return HStack(spacing: 0) {
            Color.clear.frame(width: timeColWidth, height: 1)
            ForEach(0..<7, id: \.self) { idx in
                let isToday = (week == currentWeek) && (idx + 1 == todayWeekday)
                let date = cal.date(byAdding: .day, value: idx, to: weekStartDate) ?? weekStartDate
                let dayNum = cal.component(.day, from: date)

                VStack(spacing: 2) {
                    Text(dayLabels[idx])
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(isToday ? NishiTheme.accentBlue : NishiTheme.inkSecondary)
                    Text("\(dayNum)")
                        .font(.caption2.weight(isToday ? .bold : .medium))
                        .monospacedDigit()
                        .foregroundStyle(isToday ? Color.white : NishiTheme.inkSecondary)
                        .frame(width: 22, height: 22)
                        .background(
                            Circle()
                                .fill(isToday ? NishiTheme.accentBlue : Color.clear)
                        )
                }
                .frame(maxWidth: .infinity)
            }
        }
    }
}
