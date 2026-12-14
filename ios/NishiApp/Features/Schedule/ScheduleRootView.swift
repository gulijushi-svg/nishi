import NishiCore
import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

public enum ScheduleDisplayMode: String, CaseIterable {
    case week = "周表"
    case agenda = "日程"
    case month = "月历"
}

public struct ScheduleRootView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var mode: ScheduleDisplayMode = .week
    @State private var selectedCourse: CourseBlock?
    @State private var showAddCourse = false
    @State private var showHiddenCourses = false
    @State private var exportedPdfURL: URL?

    public init() {}

    public var body: some View {
        @Bindable var bindableEnv = env
        let currentWeek = TermCalculator.clampWeek(
            TermCalculator.weekOf(termStart: env.settings.termStartDate),
            termWeeks: env.settings.termWeeks
        )

        NavigationStack {
            VStack(spacing: 10) {
                Picker("视图", selection: $mode) {
                    ForEach(ScheduleDisplayMode.allCases, id: \.self) { m in
                        Text(m.rawValue).tag(m)
                    }
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)

                if mode == .week {
                    weekNavigatorBar(currentWeek: currentWeek)
                }

                Group {
                    switch mode {
                    case .week:
                        let courses = env.allMergedCourses
                        WeekGridView(
                            week: env.selectedWeek,
                            currentWeek: currentWeek,
                            courses: courses.filter { $0.coversWeek(env.selectedWeek) },
                            allCourses: courses,
                            periodTimes: env.settings.periodTimes,
                            termStart: env.settings.termStartDate,
                            showWeekend: env.showWeekend,
                            onSelectCourse: { selectedCourse = $0 },
                            onSwipeWeek: { delta in
                                withAnimation(.snappy) {
                                    env.selectedWeek = TermCalculator.clampWeek(env.selectedWeek + delta, termWeeks: env.settings.termWeeks)
                                }
                            }
                        )
                    case .agenda:
                        AgendaListView(onSelectCourse: { selectedCourse = $0 })
                    case .month:
                        MonthCalendarView(onSelectCourse: { selectedCourse = $0 })
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            .background(NishiTheme.canvasBackground)
            .navigationTitle("课表")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    if env.selectedWeek != currentWeek && mode == .week {
                        Button("回到本周") {
                            withAnimation(.snappy) {
                                env.selectedWeek = currentWeek
                            }
                        }
                        .font(.subheadline.weight(.medium))
                    }
                }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Menu {
                        Button {
                            env.showWeekend.toggle()
                            NishiHaptics.selection()
                        } label: {
                            Label(
                                env.showWeekend ? "隐藏周末列" : "显示周末列",
                                systemImage: env.showWeekend ? "calendar.badge.minus" : "calendar"
                            )
                        }

                        Button {
                            showHiddenCourses = true
                        } label: {
                            Label(
                                env.settings.hiddenCourseKeys.isEmpty ? "已隐藏课程" : "已隐藏课程（\(env.settings.hiddenCourseKeys.count)）",
                                systemImage: "eye.slash"
                            )
                        }

                        Button {
                            exportedPdfURL = SchedulePdfExporter.export(
                                week: env.selectedWeek,
                                courses: env.courses(forWeek: env.selectedWeek),
                                periodTimes: env.settings.periodTimes,
                                termLabel: env.settings.currentTerm.label,
                                showWeekend: env.showWeekend
                            )
                            NishiHaptics.impact(.light)
                        } label: {
                            Label("导出本周课表 PDF", systemImage: "square.and.arrow.up")
                        }
                    } label: {
                        Image(systemName: "ellipsis.circle")
                    }
                    .accessibilityLabel("课表选项")

                    Button {
                        showAddCourse = true
                    } label: {
                        Image(systemName: "plus")
                    }
                    .accessibilityLabel("添加课程")
                }
            }
            .sheet(item: $selectedCourse) { course in
                CourseDetailSheet(course: course)
            }
            .sheet(isPresented: $showAddCourse) {
                CourseEditorSheet()
            }
            .sheet(isPresented: $showHiddenCourses) {
                HiddenCoursesSheet()
            }
            #if canImport(UIKit)
            .sheet(isPresented: Binding(
                get: { exportedPdfURL != nil },
                set: { if !$0 { exportedPdfURL = nil } }
            )) {
                if let url = exportedPdfURL {
                    ScheduleShareSheet(activityItems: [url])
                }
            }
            #endif
        }
    }

    private func weekNavigatorBar(currentWeek: Int) -> some View {
        let weekStart = NishiDisplayUtils.mondayAlignedWeekStart(
            from: TermCalculator.weekStart(termStart: env.settings.termStartDate, week: env.selectedWeek)
        )
        let weekEnd = NishiFormat.shanghaiCalendar.date(byAdding: .day, value: env.showWeekend ? 6 : 4, to: weekStart) ?? weekStart
        let rangeText = "\(shortMD(weekStart)) – \(shortMD(weekEnd))"

        return HStack {
            Button {
                withAnimation(.snappy) {
                    env.selectedWeek = TermCalculator.clampWeek(env.selectedWeek - 1, termWeeks: env.settings.termWeeks)
                }
            } label: {
                Image(systemName: "chevron.left")
                    .font(.subheadline.weight(.semibold))
                    .frame(width: 32, height: 28)
            }
            .disabled(env.selectedWeek <= 1)

            Spacer()

            Menu {
                ForEach(1...max(1, env.settings.termWeeks), id: \.self) { w in
                    Button {
                        env.selectedWeek = w
                    } label: {
                        Text(w == currentWeek ? "第 \(w) 周（本周）" : "第 \(w) 周")
                    }
                }
            } label: {
                HStack(spacing: 6) {
                    Text("第 \(env.selectedWeek) 周")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(NishiTheme.inkPrimary)
                    if env.selectedWeek == currentWeek {
                        NishiStatusPill(text: "本周", tint: NishiTheme.accentBlue)
                    }
                    Text(rangeText)
                        .font(.caption)
                        .monospacedDigit()
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
            }

            Spacer()

            Button {
                withAnimation(.snappy) {
                    env.selectedWeek = TermCalculator.clampWeek(env.selectedWeek + 1, termWeeks: env.settings.termWeeks)
                }
            } label: {
                Image(systemName: "chevron.right")
                    .font(.subheadline.weight(.semibold))
                    .frame(width: 32, height: 28)
            }
            .disabled(env.selectedWeek >= env.settings.termWeeks)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .nishiCard(cornerRadius: 12)
        .padding(.horizontal, 16)
    }

    private static let mdFormatter: DateFormatter = {
        let df = DateFormatter()
        df.timeZone = TimeZone(identifier: "Asia/Shanghai") ?? .current
        df.dateFormat = "M/d"
        return df
    }()

    private func shortMD(_ date: Date) -> String {
        Self.mdFormatter.string(from: date)
    }
}

private struct HiddenCoursesSheet: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let hiddenKeys = Set(env.settings.hiddenCourseKeys)
        // allMergedCourses 已排除隐藏课程；只能从原始课表恢复单项。
        let hiddenBlocks = (env.schedule?.courses ?? []).filter { hiddenKeys.contains($0.stableKey) }

        NavigationStack {
            List {
                if hiddenBlocks.isEmpty && hiddenKeys.isEmpty {
                    NishiEmptyState(
                        systemName: "eye",
                        title: "没有隐藏的课程",
                        message: "在课程详情中点击“隐藏该课程”后，可在这里随时恢复。"
                    )
                } else {
                    Section {
                        ForEach(hiddenBlocks, id: \.id) { course in
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(course.name)
                                        .font(.body.weight(.medium))
                                    Text("周\(course.dayOfWeek) 第 \(course.startPeriod)–\(course.endPeriod) 节 · \(course.place)")
                                        .font(.caption)
                                        .foregroundStyle(NishiTheme.inkSecondary)
                                }
                                Spacer()
                                Button("恢复") {
                                    env.setCourseHidden(course, hidden: false)
                                    NishiHaptics.impact(.light)
                                }
                                .buttonStyle(.bordered)
                            }
                        }
                    } footer: {
                        if hiddenBlocks.isEmpty && !hiddenKeys.isEmpty {
                            Text("存在 \(hiddenKeys.count) 条已归档的隐藏记录。")
                        }
                    }

                    Section {
                        Button("全部恢复显示") {
                            env.restoreAllHiddenCourses()
                            NishiHaptics.notify(.success)
                        }
                    }
                }
            }
            .navigationTitle("已隐藏课程")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("完成") { dismiss() }
                }
            }
        }
    }
}

private enum SchedulePdfExporter {
    @MainActor
    static func export(
        week: Int,
        courses: [CourseBlock],
        periodTimes: [PeriodTime],
        termLabel: String,
        showWeekend: Bool
    ) -> URL? {
        #if canImport(UIKit)
        let pageRect = CGRect(x: 0, y: 0, width: 842, height: 595) // A4 Landscape
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("nishi-week-\(week).pdf")
        let renderer = UIGraphicsPDFRenderer(bounds: pageRect)

        do {
            try renderer.writePDF(to: url) { context in
                context.beginPage()
                let title = "\(termLabel) · 第 \(week) 周课表"
                let titleAttr: [NSAttributedString.Key: Any] = [
                    .font: UIFont.boldSystemFont(ofSize: 16),
                    .foregroundColor: UIColor.label
                ]
                title.draw(at: CGPoint(x: 28, y: 20), withAttributes: titleAttr)

                let cols = showWeekend ? 7 : 5
                let leftMargin: CGFloat = 58
                let topMargin: CGFloat = 54
                let gridW = pageRect.width - leftMargin - 24
                let gridH = pageRect.height - topMargin - 24
                let colW = gridW / CGFloat(cols)
                let maxPeriod = max(13, periodTimes.map(\.period).max() ?? 13, courses.map(\.endPeriod).max() ?? 13)
                let rowH = gridH / CGFloat(maxPeriod)
                let dayTitles = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]

                for c in 0..<cols {
                    let headerRect = CGRect(x: leftMargin + CGFloat(c) * colW, y: topMargin - 18, width: colW, height: 16)
                    let p = NSMutableParagraphStyle()
                    p.alignment = .center
                    dayTitles[c].draw(in: headerRect, withAttributes: [
                        .font: UIFont.systemFont(ofSize: 10, weight: .semibold),
                        .foregroundColor: UIColor.secondaryLabel,
                        .paragraphStyle: p
                    ])
                }

                for period in 1...maxPeriod {
                    let y = topMargin + CGFloat(period - 1) * rowH
                    let pTime = periodTimes.first { $0.period == period }
                    let label = pTime.map { "\(period)\n\($0.startText)-\($0.endText)" } ?? "\(period)"
                    label.draw(
                        in: CGRect(x: 10, y: y + 2, width: leftMargin - 14, height: rowH - 2),
                        withAttributes: [
                            .font: UIFont.monospacedDigitSystemFont(ofSize: 7.5, weight: .regular),
                            .foregroundColor: UIColor.secondaryLabel
                        ]
                    )
                    UIColor.separator.setStroke()
                    let path = UIBezierPath()
                    path.lineWidth = 0.4
                    path.move(to: CGPoint(x: leftMargin, y: y))
                    path.addLine(to: CGPoint(x: leftMargin + gridW, y: y))
                    path.stroke()
                }

                for course in courses where course.dayOfWeek >= 1 && course.dayOfWeek <= cols {
                    let startP = max(1, course.startPeriod)
                    let endP = min(maxPeriod, max(startP, course.endPeriod))
                    let x = leftMargin + CGFloat(course.dayOfWeek - 1) * colW + 2
                    let y = topMargin + CGFloat(startP - 1) * rowH + 2
                    let rect = CGRect(x: x, y: y, width: colW - 4, height: CGFloat(endP - startP + 1) * rowH - 4)
                    UIColor.systemBlue.withAlphaComponent(0.12).setFill()
                    UIBezierPath(roundedRect: rect, cornerRadius: 4).fill()
                    let text = course.place.isEmpty ? course.name : "\(course.name)\n@\(course.place)"
                    text.draw(in: rect.insetBy(dx: 3, dy: 2), withAttributes: [
                        .font: UIFont.systemFont(ofSize: 8.5, weight: .medium),
                        .foregroundColor: UIColor.label
                    ])
                }
            }
            return url
        } catch {
            return nil
        }
        #else
        return nil
        #endif
    }
}

#if canImport(UIKit)
private struct ScheduleShareSheet: UIViewControllerRepresentable {
    let activityItems: [Any]

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: activityItems, applicationActivities: nil)
    }

    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}
#endif
