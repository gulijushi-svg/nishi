import NishiCore
import SwiftUI

private enum HomeRoute: Hashable {
    case notices
}

public struct HomeView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.colorScheme) private var colorScheme
    @State private var selectedCourse: CourseBlock?
    @State private var path = NavigationPath()
    @State private var pocketAccount = PocketAccountSnapshot()

    public init() {}

    public var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                TimelineView(.periodic(from: .now, by: 60)) { context in
                    let todayList = todayCourses(at: context.date)
                    VStack(spacing: 16) {
                        headerMetaRow(at: context.date)

                        heroCard(at: context.date, todayList: todayList)

                        metricRow

                        if !todayList.isEmpty {
                            todayCoursesSection(todayList: todayList)
                        }

                        if !env.pendingTasks.isEmpty || !env.changes.isEmpty {
                            noticesPreviewSection
                        }

                        pocketEntry
                    }
                    .padding(.horizontal, 16)
                    .padding(.top, 8)
                    .padding(.bottom, 24)
                }
            }
            .background(NishiTheme.canvasBackground)
            .navigationTitle("泥石")
            .sheet(item: $selectedCourse) { course in
                CourseDetailSheet(course: course)
            }
            .navigationDestination(for: HomeRoute.self) { route in
                switch route {
                case .notices:
                    NoticesEntryView()
                }
            }
            .pocketNavigationDestinations(path: $path)
            .toolbar(path.isEmpty ? .visible : .hidden, for: .tabBar)
            .onAppear {
                pocketAccount = env.pocketService.snapshot()
                if let id = env.pendingPocketActivityId { openPendingPocketActivity(id) }
            }
            .onChange(of: env.pendingPocketActivityId) { _, id in
                if let id { openPendingPocketActivity(id) }
            }
            .onChange(of: env.sessionEpoch) { _, _ in
                pocketAccount = env.pocketService.snapshot()
            }
            .onChange(of: path.count) { _, count in
                if count == 0 { pocketAccount = env.pocketService.snapshot() }
            }
        }
    }

    private func openPendingPocketActivity(_ id: Int64) {
        guard env.pendingPocketActivityId == id else { return }
        if env.pocketService.snapshot().loggedIn {
            env.consumePocketActivity()
            var next = NavigationPath()
            next.append(PocketRoute.home(handlesLinks: true))
            next.append(PocketRoute.detail(id))
            path = next
        } else {
            var next = NavigationPath()
            next.append(PocketRoute.home(handlesLinks: true))
            path = next
        }
    }

    private var pocketEntry: some View {
        Button {
            NishiHaptics.selection()
            path.append(PocketRoute.home(handlesLinks: true))
        } label: {
            HStack(spacing: 12) {
                NishiIconBadge(systemName: "text.book.closed.fill", tint: NishiTheme.signalGreen)
                VStack(alignment: .leading, spacing: 3) {
                    Text("PU 口袋")
                        .font(.body.weight(.semibold))
                        .foregroundStyle(NishiTheme.inkPrimary)
                    Text(pocketSubtitle)
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                        .lineLimit(2)
                }
                Spacer()
                Image(systemName: "chevron.right")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(NishiTheme.inkTertiary)
            }
            .padding(14)
            .nishiCard(cornerRadius: 16)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("PU 口袋")
        .accessibilityHint(pocketSubtitle)
    }

    private var pocketSubtitle: String {
        if pocketAccount.loggedIn {
            let who = pocketAccount.realname.isEmpty ? pocketAccount.userName : pocketAccount.realname
            return "\(who.isEmpty ? "已登录" : who) · 活动、部落和消息"
        }
        if academicStudentId(env).isEmpty { return "郑州师范学院 · 进入后填写账号和密码" }
        return "郑州师范学院 · 学号已准备好，可以改成 PU 账号"
    }

    private func todayCourses(at date: Date) -> [CourseBlock] {
        let week = TermCalculator.clampWeek(
            TermCalculator.weekOf(termStart: env.settings.termStartDate, today: date),
            termWeeks: env.settings.termWeeks
        )
        let weekday = TermCalculator.isoWeekday(of: date)
        return env.courses(forWeek: week, dayOfWeek: weekday)
    }

    private func headerMetaRow(at date: Date) -> some View {
        let currentWeek = TermCalculator.clampWeek(
            TermCalculator.weekOf(termStart: env.settings.termStartDate, today: date),
            termWeeks: env.settings.termWeeks
        )
        return HStack(spacing: 8) {
            Text("\(env.settings.currentTerm.label) · 第 \(currentWeek) 周")
                .font(.subheadline)
                .foregroundStyle(NishiTheme.inkSecondary)
            Spacer()
            if env.isDemoMode {
                NishiStatusPill(text: "离线演示", tint: NishiTheme.signalIndigo)
            }
        }
    }

    @ViewBuilder
    private func heroCard(at date: Date, todayList: [CourseBlock]) -> some View {
        if let info = env.currentOrNextClass(at: date) {
            let pal = NishiCoursePalette.paletteMap(for: env.allMergedCourses, dark: colorScheme == .dark)[info.course.name]
                ?? NishiCoursePalette.palette(at: 0, dark: colorScheme == .dark)

            Button {
                NishiHaptics.selection()
                selectedCourse = info.course
            } label: {
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        NishiStatusPill(
                            text: info.isInProgress ? "正在上课 · 剩 \(info.minutesRemainingOrUntil) 分钟" : "下一节课 · \(info.minutesRemainingOrUntil) 分钟后",
                            tint: info.isInProgress ? NishiTheme.signalGreen : NishiTheme.accentBlue
                        )
                        Spacer()
                        Text("\(info.startTimeText)–\(info.endTimeText)")
                            .font(.subheadline.weight(.semibold))
                            .monospacedDigit()
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }

                    Text(info.course.name)
                        .font(.title2.weight(.bold))
                        .foregroundStyle(NishiTheme.inkPrimary)
                        .multilineTextAlignment(.leading)

                    HStack(spacing: 12) {
                        if !info.course.place.isEmpty {
                            Label(info.course.place, systemImage: "mappin.and.ellipse")
                        }
                        if !info.course.teacher.isEmpty {
                            Label(info.course.teacher, systemImage: "person")
                        }
                        Text("第 \(info.course.startPeriod)–\(info.course.endPeriod) 节")
                            .monospacedDigit()
                    }
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
                    .lineLimit(1)

                    if info.isInProgress {
                        ProgressView(value: info.progress)
                            .tint(pal.dot)
                    }
                }
                .padding(16)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(
                    LinearGradient(
                        colors: [
                            pal.dot.opacity(colorScheme == .dark ? 0.14 : 0.08),
                            Color.clear
                        ],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    ),
                    in: RoundedRectangle(cornerRadius: 18, style: .continuous)
                )
                .nishiCard(cornerRadius: 18)
                .overlay(
                    RoundedRectangle(cornerRadius: 18, style: .continuous)
                        .strokeBorder(pal.dot.opacity(0.24), lineWidth: 0.75)
                )
            }
            .buttonStyle(.plain)
        } else {
            let tomorrowFirst = tomorrowFirstClass(after: date)
            VStack(alignment: .leading, spacing: 8) {
                NishiStatusPill(
                    text: todayList.isEmpty ? "今日无课" : "今日课程已结束",
                    tint: NishiTheme.signalTeal
                )
                if let tomorrowFirst {
                    let startText = env.settings.periodTimes.first { $0.period == tomorrowFirst.startPeriod }?.startText ?? ""
                    Text("明日第一节：\(tomorrowFirst.name)")
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(NishiTheme.inkPrimary)
                    Text([startText, tomorrowFirst.place, "第\(tomorrowFirst.startPeriod)-\(tomorrowFirst.endPeriod)节"].filter { !$0.isEmpty }.joined(separator: " · "))
                        .font(.subheadline)
                        .foregroundStyle(NishiTheme.inkSecondary)
                } else {
                    Text("好好休息，明天继续")
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(NishiTheme.inkPrimary)
                    Text("点下方「课表」可查看本周全部课程安排。")
                        .font(.subheadline)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .nishiCard(cornerRadius: 18)
        }
    }

    private func tomorrowFirstClass(after date: Date) -> CourseBlock? {
        guard let tomorrow = NishiFormat.shanghaiCalendar.date(byAdding: .day, value: 1, to: date) else { return nil }
        let week = TermCalculator.weekOf(termStart: env.settings.termStartDate, today: tomorrow)
        guard week >= 1, week <= env.settings.termWeeks else { return nil }
        let weekday = TermCalculator.isoWeekday(of: tomorrow)
        return env.courses(forWeek: week, dayOfWeek: weekday).first
    }

    private var metricRow: some View {
        let validSnapshot = env.gradeSnapshots.first(where: { !$0.records.isEmpty }) ?? env.gradeSnapshots.first
        let latestGpa = validSnapshot?.gpa()
        let gpaText = latestGpa.map { String(format: "%.2f", $0) } ?? "--"
        let elecRoom = env.electricitySnapshot?.rooms.first
        let elecText = elecRoom.map { String(format: "%.1f°", $0.remainingKwh) } ?? "--"
        let cleanRoom = NishiDisplayUtils.cleanDormRoomName(elecRoom?.roomName)
        let taskCount = env.pendingTasks.count

        let gpaSubtitle = validSnapshot.map {
            "\($0.xnm % 100)-\(($0.xnm + 1) % 100) 第\($0.term)学期"
        } ?? "暂无成绩"

        return HStack(spacing: 10) {
            Button {
                NishiHaptics.selection()
                env.selectedTab = .learning
            } label: {
                NishiStatTile(
                    title: "平均绩点",
                    value: gpaText,
                    subtitle: gpaSubtitle,
                    icon: "graduationcap.fill",
                    tint: NishiTheme.signalIndigo
                )
            }
            .buttonStyle(.plain)

            Button {
                NishiHaptics.selection()
                env.selectedTab = .services
            } label: {
                NishiStatTile(
                    title: "宿舍余电",
                    value: elecText,
                    subtitle: cleanRoom.isEmpty ? "未绑定" : cleanRoom,
                    icon: "bolt.fill",
                    tint: NishiTheme.signalOrange
                )
            }
            .buttonStyle(.plain)

            Button {
                NishiHaptics.selection()
                env.selectedTab = .learning
            } label: {
                NishiStatTile(
                    title: "待办提醒",
                    value: "\(taskCount)",
                    subtitle: taskCount > 0 ? "学习通待办" : "全部完成",
                    icon: "checklist",
                    tint: taskCount > 0 ? NishiTheme.signalRed : NishiTheme.signalGreen
                )
            }
            .buttonStyle(.plain)
        }
    }

    private func todayCoursesSection(todayList: [CourseBlock]) -> some View {
        let paletteMap = NishiCoursePalette.paletteMap(for: env.allMergedCourses, dark: colorScheme == .dark)
        let periods = Dictionary(uniqueKeysWithValues: env.settings.periodTimes.map { ($0.period, $0) })

        return VStack(alignment: .leading, spacing: 10) {
            NishiSectionHeader(title: "今日课程", trailing: "\(todayList.count) 节")
            VStack(spacing: 0) {
                ForEach(Array(todayList.enumerated()), id: \.element.id) { index, course in
                    let pal = paletteMap[course.name] ?? NishiCoursePalette.palette(at: index, dark: colorScheme == .dark)
                    let startP = periods[course.startPeriod]?.startText ?? "--:--"
                    let endP = periods[course.endPeriod]?.endText ?? "--:--"
                    Button {
                        selectedCourse = course
                    } label: {
                        HStack(spacing: 12) {
                            RoundedRectangle(cornerRadius: 3, style: .continuous)
                                .fill(pal.dot)
                                .frame(width: 4, height: 36)
                            VStack(alignment: .leading, spacing: 3) {
                                Text(course.name)
                                    .font(.body.weight(.semibold))
                                    .foregroundStyle(NishiTheme.inkPrimary)
                                Text([course.place, course.teacher].filter { !$0.isEmpty }.joined(separator: " · "))
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.inkSecondary)
                            }
                            Spacer()
                            VStack(alignment: .trailing, spacing: 2) {
                                Text("\(startP)–\(endP)")
                                    .font(.caption.weight(.medium))
                                    .monospacedDigit()
                                    .foregroundStyle(NishiTheme.inkPrimary)
                                Text("第\(course.startPeriod)-\(course.endPeriod)节")
                                    .font(.caption2)
                                    .monospacedDigit()
                                    .foregroundStyle(NishiTheme.inkSecondary)
                            }
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                    }
                    .buttonStyle(.plain)

                    if index < todayList.count - 1 {
                        Divider().padding(.leading, 30)
                    }
                }
            }
            .nishiCard(cornerRadius: 16)
        }
    }

    private var noticesPreviewSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            NishiSectionHeader(title: "动态与待办", trailing: "查看全部 ›")
            NavigationLink(value: HomeRoute.notices) {
                VStack(spacing: 0) {
                    ForEach(Array(env.pendingTasks.prefix(2).enumerated()), id: \.element.id) { idx, task in
                        HStack(spacing: 12) {
                            NishiIconBadge(
                                systemName: task.kind == .exam ? "doc.text.fill" : "pencil.and.list.clipboard",
                                tint: task.status == .urgent ? NishiTheme.signalRed : NishiTheme.accentBlue
                            )
                            VStack(alignment: .leading, spacing: 3) {
                                Text(task.title)
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(NishiTheme.inkPrimary)
                                    .lineLimit(1)
                                Text(task.courseName.isEmpty ? task.kind.label : task.courseName)
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.inkSecondary)
                            }
                            Spacer()
                            NishiStatusPill(
                                text: task.status == .urgent ? "即将截止" : task.kind.label,
                                tint: task.status == .urgent ? NishiTheme.signalRed : NishiTheme.accentBlue
                            )
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                        if idx < min(env.pendingTasks.count, 2) - 1 || !env.changes.isEmpty {
                            Divider().padding(.leading, 58)
                        }
                    }
                    if let firstChange = env.changes.first {
                        HStack(spacing: 12) {
                            NishiIconBadge(systemName: "arrow.triangle.2.circlepath", tint: NishiTheme.signalOrange)
                            VStack(alignment: .leading, spacing: 3) {
                                Text("课表异动 · \(firstChange.course)")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(NishiTheme.inkPrimary)
                                    .lineLimit(1)
                                Text(firstChange.detail)
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.inkSecondary)
                                    .lineLimit(1)
                            }
                            Spacer()
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                    }
                }
                .nishiCard(cornerRadius: 16)
            }
            .buttonStyle(.plain)
        }
    }
}
