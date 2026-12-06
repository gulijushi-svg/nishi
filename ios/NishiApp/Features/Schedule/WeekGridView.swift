import NishiCore
import SwiftUI

public struct WeekGridView: View {
    public let week: Int
    public let currentWeek: Int
    public let courses: [CourseBlock]
    public let allCourses: [CourseBlock]
    public let periodTimes: [PeriodTime]
    public let termStart: Date
    public let showWeekend: Bool
    public let onSelectCourse: (CourseBlock) -> Void
    public let onSwipeWeek: (Int) -> Void

    @Environment(\.colorScheme) private var colorScheme

    private let timeColWidth: CGFloat = 38
    private let periodHeight: CGFloat = 58
    private let minPeriods = 13
    private let dayLabels = ["一", "二", "三", "四", "五", "六", "日"]

    public init(
        week: Int,
        currentWeek: Int,
        courses: [CourseBlock],
        allCourses: [CourseBlock],
        periodTimes: [PeriodTime],
        termStart: Date,
        showWeekend: Bool = true,
        onSelectCourse: @escaping (CourseBlock) -> Void,
        onSwipeWeek: @escaping (Int) -> Void
    ) {
        self.week = week
        self.currentWeek = currentWeek
        self.courses = courses
        self.allCourses = allCourses
        self.periodTimes = periodTimes
        self.termStart = termStart
        self.showWeekend = showWeekend
        self.onSelectCourse = onSelectCourse
        self.onSwipeWeek = onSwipeWeek
    }

    public var body: some View {
        let weekStartDate = NishiDisplayUtils.mondayAlignedWeekStart(
            from: TermCalculator.weekStart(termStart: termStart, week: week)
        )
        let displayedDays = showWeekend ? 7 : 5
        let visibleCourses = courses.filter { $0.dayOfWeek >= 1 && $0.dayOfWeek <= displayedDays }
        let maxPeriod = max(
            minPeriods,
            periodTimes.map(\.period).max() ?? minPeriods,
            visibleCourses.map(\.endPeriod).max() ?? minPeriods
        )
        let paletteMap = NishiCoursePalette.paletteMap(for: allCourses, dark: colorScheme == .dark)

        TimelineView(.periodic(from: .now, by: 60)) { context in
            let now = context.date
            let todayWeekday = TermCalculator.isoWeekday(of: now)
            let nowMinutes = currentMinutes(from: now)
            let currentLineY = (week == currentWeek) ? timeIndicatorY(nowMinutes: nowMinutes, maxPeriod: maxPeriod) : nil

            VStack(spacing: 0) {
                dayHeaderRow(weekStartDate: weekStartDate, todayWeekday: todayWeekday, displayedDays: displayedDays)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 6)
                    .background(NishiTheme.cardBackground)

                Divider()

                ScrollView {
                    GeometryReader { geo in
                        let gridWidth = max(100, geo.size.width - timeColWidth)
                        let dayWidth = gridWidth / CGFloat(displayedDays)
                        let totalHeight = CGFloat(maxPeriod) * periodHeight

                        ZStack(alignment: .topLeading) {
                            // Horizontal grid lines + 1..maxPeriod (13+) dual-line ruler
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
                                            Text(pTime.endText)
                                                .font(.system(size: 8).monospacedDigit())
                                                .foregroundStyle(NishiTheme.inkTertiary.opacity(0.75))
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
                            ForEach(1..<displayedDays, id: \.self) { col in
                                Rectangle()
                                    .fill(NishiTheme.hairline.opacity(0.18))
                                    .frame(width: 0.5, height: totalHeight)
                                    .offset(x: timeColWidth + CGFloat(col) * dayWidth)
                            }

                            // Course blocks
                            ForEach(visibleCourses, id: \.id) { course in
                                let col = min(max(course.dayOfWeek - 1, 0), displayedDays - 1)
                                let startP = min(max(course.startPeriod, 1), maxPeriod)
                                let endP = min(max(course.endPeriod, startP), maxPeriod)
                                let span = CGFloat(endP - startP + 1)
                                let x = timeColWidth + CGFloat(col) * dayWidth + 2
                                let y = CGFloat(startP - 1) * periodHeight + 2
                                let width = max(12, dayWidth - 4)
                                let height = max(24, span * periodHeight - 4)
                                let pal = paletteMap[course.name] ?? NishiCoursePalette.palette(at: 0, dark: colorScheme == .dark)
                                let isActiveNow = isCourseInProgress(course, todayWeekday: todayWeekday, nowMinutes: nowMinutes)

                                Button {
                                    NishiHaptics.selection()
                                    onSelectCourse(course)
                                } label: {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(course.name)
                                            .font(.system(size: 11, weight: .semibold))
                                            .foregroundStyle(pal.title)
                                            .lineLimit(3)
                                            .minimumScaleFactor(0.85)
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
                                            .strokeBorder(
                                                isActiveNow ? NishiTheme.accentBlue : pal.dot.opacity(0.30),
                                                lineWidth: isActiveNow ? 1.5 : 0.5
                                            )
                                    )
                                }
                                .buttonStyle(.plain)
                                .offset(x: x, y: y)
                            }

                            // Current time indicator line
                            if let lineY = currentLineY {
                                HStack(spacing: 0) {
                                    Rectangle()
                                        .fill(NishiTheme.signalRed.opacity(0.85))
                                        .frame(height: 1.5)
                                }
                                .frame(width: gridWidth)
                                .offset(x: timeColWidth, y: lineY)
                                .allowsHitTesting(false)

                                if todayWeekday >= 1 && todayWeekday <= displayedDays {
                                    Circle()
                                        .fill(NishiTheme.signalRed)
                                        .frame(width: 7, height: 7)
                                        .offset(
                                            x: timeColWidth + CGFloat(todayWeekday - 1) * dayWidth - 3.5,
                                            y: lineY - 3.5
                                        )
                                        .allowsHitTesting(false)
                                }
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
                                    NishiHaptics.selection()
                                    onSwipeWeek(1)
                                } else if value.translation.width > 50 {
                                    NishiHaptics.selection()
                                    onSwipeWeek(-1)
                                }
                            }
                        }
                )
            }
        }
    }

    private func dayHeaderRow(weekStartDate: Date, todayWeekday: Int, displayedDays: Int) -> some View {
        let cal = NishiFormat.shanghaiCalendar
        let monthNum = cal.component(.month, from: weekStartDate)
        return HStack(spacing: 0) {
            Text("\(monthNum)月")
                .font(.caption2.weight(.semibold))
                .monospacedDigit()
                .foregroundStyle(NishiTheme.inkTertiary)
                .frame(width: timeColWidth)
            ForEach(0..<displayedDays, id: \.self) { idx in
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

    private func currentMinutes(from date: Date) -> Int {
        let comps = NishiFormat.shanghaiCalendar.dateComponents([.hour, .minute], from: date)
        return (comps.hour ?? 0) * 60 + (comps.minute ?? 0)
    }

    private func isCourseInProgress(_ course: CourseBlock, todayWeekday: Int, nowMinutes: Int) -> Bool {
        guard week == currentWeek, course.dayOfWeek == todayWeekday else { return false }
        guard let startP = periodTimes.first(where: { $0.period == course.startPeriod }),
              let endP = periodTimes.first(where: { $0.period == course.endPeriod }) else {
            return false
        }
        return nowMinutes >= startP.startMinutesFromMidnight && nowMinutes < endP.endMinutesFromMidnight
    }

    private func timeIndicatorY(nowMinutes: Int, maxPeriod: Int) -> CGFloat? {
        let sorted = periodTimes.filter { $0.period >= 1 && $0.period <= maxPeriod }.sorted { $0.period < $1.period }
        guard let first = sorted.first, let last = sorted.last else { return nil }
        guard nowMinutes >= first.startMinutesFromMidnight, nowMinutes <= last.endMinutesFromMidnight else {
            return nil
        }
        for p in sorted {
            if nowMinutes <= p.startMinutesFromMidnight {
                return CGFloat(p.period - 1) * periodHeight
            }
            if nowMinutes <= p.endMinutesFromMidnight {
                let span = max(1, p.endMinutesFromMidnight - p.startMinutesFromMidnight)
                let fraction = CGFloat(nowMinutes - p.startMinutesFromMidnight) / CGFloat(span)
                return (CGFloat(p.period - 1) + fraction) * periodHeight
            }
        }
        return CGFloat(last.period) * periodHeight
    }
}
