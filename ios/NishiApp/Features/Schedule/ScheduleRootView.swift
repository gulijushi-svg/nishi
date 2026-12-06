import NishiCore
import SwiftUI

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
                        WeekGridView(
                            week: env.selectedWeek,
                            currentWeek: currentWeek,
                            courses: env.courses(forWeek: env.selectedWeek),
                            allCourses: env.allMergedCourses,
                            periodTimes: env.settings.periodTimes,
                            termStart: env.settings.termStartDate,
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
                ToolbarItem(placement: .topBarTrailing) {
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
        }
    }

    private func weekNavigatorBar(currentWeek: Int) -> some View {
        let weekStart = TermCalculator.weekStart(termStart: env.settings.termStartDate, week: env.selectedWeek)
        let weekEnd = Calendar(identifier: .gregorian).date(byAdding: .day, value: 6, to: weekStart) ?? weekStart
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

    private func shortMD(_ date: Date) -> String {
        let df = DateFormatter()
        df.timeZone = TimeZone(identifier: "Asia/Shanghai") ?? .current
        df.dateFormat = "M/d"
        return df.string(from: date)
    }
}
