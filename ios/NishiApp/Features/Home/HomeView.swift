import NishiCore
import SwiftUI

private enum HomeRoute: Hashable {
    case notices
    case pickup
}

// Only the week picker should clamp dates. Before/after term, today's dashboard
// must not present courses from the first/last teaching week as current classes.
enum HomeTermState: Equatable {
    case upcoming, teaching(Int), ended

    init(at date: Date, start: Date, weeks: Int) {
        let calendar = NishiFormat.shanghaiCalendar
        if calendar.startOfDay(for: date) < calendar.startOfDay(for: start) {
            self = .upcoming
        } else {
            let week = TermCalculator.weekOf(termStart: start, today: date)
            self = week <= weeks ? .teaching(week) : .ended
        }
    }

    var label: String {
        switch self {
        case .upcoming: return "尚未开学"
        case .teaching(let week): return "第 \(week) 周"
        case .ended: return "学期已结束"
        }
    }
}

public struct HomeView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var selectedCourse: CourseBlock?
    @State private var path = NavigationPath()
    @State private var pocketAccount = PocketAccountSnapshot()

    public init() {}

    public var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                TimelineView(.periodic(from: .now, by: 60)) { context in
                    let term = termState(at: context.date)
                    let todayList = courses(at: context.date, term: term)
                    let palette = todayList.isEmpty ? [:] : NishiCoursePalette.paletteMap(
                        for: env.allMergedCourses, dark: colorScheme == .dark
                    )
                    let tasks = env.pendingTasks
                    VStack(spacing: 16) {
                        headerMetaRow(term: term)

                        heroCard(at: context.date, todayList: todayList, palette: palette)

                        metricRow(taskCount: tasks.count)

                        if !todayList.isEmpty {
                            todayCoursesSection(todayList: todayList, paletteMap: palette)
                        }

                        if !tasks.isEmpty || !env.changes.isEmpty {
                            noticesPreviewSection(tasks: tasks)
                        }

                        pocketEntry

                        pickupEntry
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
                case .pickup:
                    PickupServiceView()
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
                        .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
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
        .accessibilityValue(Text(pocketSubtitle))
    }

    private var pickupEntry: some View {
        let graph = env.pickupGraph
        let connected = pickupPlatformOrder.filter { graph.session.credential(for: $0) != nil }
        let subtitle: String = {
            if env.isDemoMode {
                return "演示模式 · 包裹动态、取件码与身份码"
            }
            if !connected.isEmpty {
                return "已连 " + connected.map(\.label).joined(separator: "、") + " · 查看包裹与身份码"
            }
            return "顺丰、淘宝/菜鸟、拼多多 · 包裹与身份码"
        }()

        return Button {
            NishiHaptics.selection()
            path.append(HomeRoute.pickup)
        } label: {
            HStack(spacing: 12) {
                NishiIconBadge(systemName: "shippingbox.fill", tint: NishiTheme.signalIndigo)
                VStack(alignment: .leading, spacing: 3) {
                    Text("快递取件")
                        .font(.body.weight(.semibold))
                        .foregroundStyle(NishiTheme.inkPrimary)
                    Text(subtitle)
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                        .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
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
        .accessibilityLabel("快递取件")
        .accessibilityValue(Text(subtitle))
        .accessibilityIdentifier("home.pickup")
    }

    private var pocketSubtitle: String {
        if pocketAccount.loggedIn {
            let who = pocketAccount.realname.isEmpty ? pocketAccount.userName : pocketAccount.realname
            return "\(who.isEmpty ? "已登录" : who) · 活动、部落和消息"
        }
        if academicStudentId(env).isEmpty { return "郑州师范学院 · 进入后填写账号和密码" }
        return "郑州师范学院 · 学号已准备好，可以改成 PU 账号"
    }

    private func termState(at date: Date) -> HomeTermState {
        HomeTermState(at: date, start: env.settings.termStartDate, weeks: env.settings.termWeeks)
    }

    private func courses(at date: Date, term: HomeTermState) -> [CourseBlock] {
        guard case let .teaching(week) = term else { return [] }
        return env.courses(forWeek: week, dayOfWeek: TermCalculator.isoWeekday(of: date))
    }

    private func headerMetaRow(term: HomeTermState) -> some View {
        NishiSectionHeader(
            title: "\(env.settings.currentTerm.label) · \(term.label)",
            trailing: env.isDemoMode ? "离线演示" : nil
        )
    }

    @ViewBuilder
    private func heroCard(at date: Date, todayList: [CourseBlock], palette: [String: NishiCoursePalette]) -> some View {
        if !todayList.isEmpty, let info = env.currentOrNextClass(at: date) {
            let pal = palette[info.course.name] ?? NishiCoursePalette.palette(at: 0, dark: colorScheme == .dark)
            let status = info.isInProgress
                ? "正在上课 · 剩 \(info.minutesRemainingOrUntil) 分钟"
                : "下一节课 · \(info.minutesRemainingOrUntil) 分钟后"
            Button {
                NishiHaptics.selection()
                selectedCourse = info.course
            } label: {
                VStack(alignment: .leading, spacing: 12) {
                    let badge = NishiStatusPill(
                        text: status,
                        tint: info.isInProgress ? NishiTheme.signalGreen : NishiTheme.accentBlue
                    )
                    let time = Text("\(info.startTimeText)–\(info.endTimeText)")
                        .font(.subheadline.weight(.semibold))
                        .monospacedDigit()
                        .foregroundStyle(NishiTheme.inkSecondary)
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 8) {
                            badge.fixedSize()
                            Spacer(minLength: 0)
                            time.fixedSize()
                        }
                        VStack(alignment: .leading, spacing: 6) {
                            badge
                            time
                        }
                    }

                    Text(info.course.name)
                        .font(.title2.weight(.bold))
                        .foregroundStyle(NishiTheme.inkPrimary)
                        .multilineTextAlignment(.leading)

                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 12) {
                            courseMetadata(info.course)
                        }
                        .fixedSize()
                        VStack(alignment: .leading, spacing: 6) {
                            courseMetadata(info.course)
                        }
                    }
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
                    .multilineTextAlignment(.leading)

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
            .accessibilityLabel(Text("\(status)，\(info.course.name)"))
            .accessibilityValue(Text(Self.courseSummary(info.course, start: info.startTimeText, end: info.endTimeText)))
            .accessibilityHint("查看课程详情")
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
            .accessibilityElement(children: .combine)
        }
    }

    @ViewBuilder
    private func courseMetadata(_ course: CourseBlock) -> some View {
        if !course.place.isEmpty {
            Label(course.place, systemImage: "mappin.and.ellipse")
        }
        if !course.teacher.isEmpty {
            Label(course.teacher, systemImage: "person")
        }
        Text("第 \(course.startPeriod)–\(course.endPeriod) 节").monospacedDigit()
    }

    static func courseSummary(_ course: CourseBlock, start: String, end: String) -> String {
        let periods = course.startPeriod == course.endPeriod
            ? "第 \(course.startPeriod) 节"
            : "第 \(course.startPeriod) 至 \(course.endPeriod) 节"
        return [
            start == "--:--" || end == "--:--" ? "" : "\(start) 至 \(end)",
            periods,
            course.place,
            course.teacher
        ].filter { !$0.isEmpty }.joined(separator: "，")
    }

    private func tomorrowFirstClass(after date: Date) -> CourseBlock? {
        guard let tomorrow = NishiFormat.shanghaiCalendar.date(byAdding: .day, value: 1, to: date) else { return nil }
        return courses(at: tomorrow, term: termState(at: tomorrow)).first
    }

    private func metricRow(taskCount: Int) -> some View {
        let validSnapshot = env.gradeSnapshots.first(where: { !$0.records.isEmpty }) ?? env.gradeSnapshots.first
        let latestGpa = validSnapshot?.gpa()
        let gpaText = latestGpa.map { String(format: "%.2f", $0) } ?? "--"
        let elecRoom = env.electricitySnapshot?.rooms.first
        let elecText = elecRoom.map { String(format: "%.1f 度", $0.remainingKwh) } ?? "--"
        let cleanRoom = NishiDisplayUtils.cleanDormRoomName(elecRoom?.roomName)

        let gpaSubtitle = validSnapshot.map {
            "\($0.xnm % 100)-\(($0.xnm + 1) % 100) 第\($0.term)学期"
        } ?? "暂无成绩"

        let layout = typeSize >= .xxLarge
            ? AnyLayout(VStackLayout(spacing: 10))
            : AnyLayout(HStackLayout(spacing: 10))
        return layout {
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
            .accessibilityHint("打开学习页")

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
            .accessibilityHint("打开校园服务")

            Button {
                NishiHaptics.selection()
                path.append(HomeRoute.notices)
            } label: {
                NishiStatTile(
                    title: "待办提醒",
                    value: "\(taskCount)",
                    subtitle: taskCount > 0 ? "学习通待办" : "暂无待办",
                    icon: "checklist",
                    tint: taskCount > 0 ? NishiTheme.signalRed : NishiTheme.signalGreen
                )
            }
            .buttonStyle(.plain)
            .accessibilityHint("打开待办列表")
            .accessibilityIdentifier("home.tasks")
        }
    }

    private func todayCoursesSection(todayList: [CourseBlock], paletteMap: [String: NishiCoursePalette]) -> some View {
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
                                .frame(width: 4)
                                .accessibilityHidden(true)
                            let layout = typeSize.isAccessibilitySize
                                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 6))
                                : AnyLayout(HStackLayout(spacing: 12))
                            layout {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(course.name)
                                        .font(.body.weight(.semibold))
                                        .foregroundStyle(NishiTheme.inkPrimary)
                                    let details = [course.place, course.teacher].filter { !$0.isEmpty }.joined(separator: " · ")
                                    if !details.isEmpty {
                                        Text(details)
                                            .font(.caption)
                                            .foregroundStyle(NishiTheme.inkSecondary)
                                    }
                                }
                                .frame(maxWidth: .infinity, alignment: .leading)
                                VStack(alignment: typeSize.isAccessibilitySize ? .leading : .trailing, spacing: 2) {
                                    Text("\(startP)–\(endP)")
                                        .font(.caption.weight(.medium))
                                        .monospacedDigit()
                                        .foregroundStyle(NishiTheme.inkPrimary)
                                    Text("第\(course.startPeriod)-\(course.endPeriod)节")
                                        .font(.caption2)
                                        .monospacedDigit()
                                        .foregroundStyle(NishiTheme.inkSecondary)
                                }
                                .layoutPriority(1)
                            }
                        }
                        .multilineTextAlignment(.leading)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text(course.name))
                    .accessibilityValue(Text(Self.courseSummary(course, start: startP, end: endP)))
                    .accessibilityHint("查看课程详情")

                    if index < todayList.count - 1 {
                        Divider().padding(.leading, 30)
                    }
                }
            }
            .nishiCard(cornerRadius: 16)
        }
    }

    private func noticesPreviewSection(tasks: [TaskItem]) -> some View {
        NavigationLink(value: HomeRoute.notices) {
            VStack(alignment: .leading, spacing: 10) {
                NishiSectionHeader(title: "动态与待办", trailing: "查看全部 ›")
                VStack(spacing: 0) {
                    ForEach(Array(tasks.prefix(2).enumerated()), id: \.element.id) { idx, task in
                        HStack(spacing: 12) {
                            NishiIconBadge(
                                systemName: task.kind == .exam ? "doc.text.fill" : "pencil.and.list.clipboard",
                                tint: task.status == .urgent ? NishiTheme.signalRed : NishiTheme.accentBlue
                            )
                            let layout = typeSize.isAccessibilitySize
                                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 6))
                                : AnyLayout(HStackLayout(spacing: 10))
                            layout {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(task.title)
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(NishiTheme.inkPrimary)
                                        .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
                                    if !task.courseName.isEmpty {
                                        Text(task.courseName)
                                            .font(.caption)
                                            .foregroundStyle(NishiTheme.inkSecondary)
                                    }
                                    if let deadline = task.deadlineMillis, deadline > 0 {
                                        Text("\(task.deadlineEstimated ? "预计截止" : "截止") \(NishiFormat.dateTime(millis: deadline))")
                                            .font(.caption.monospacedDigit())
                                            .foregroundStyle(NishiTheme.inkSecondary)
                                    }
                                }
                                .frame(maxWidth: .infinity, alignment: .leading)
                                NishiStatusPill(
                                    text: task.status == .urgent ? "即将截止" : task.kind.label,
                                    tint: task.status == .urgent ? NishiTheme.signalRed : NishiTheme.accentBlue
                                )
                                .layoutPriority(1)
                            }
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                        if idx < min(tasks.count, 2) - 1 || !env.changes.isEmpty {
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
                                    .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
                                Text(firstChange.detail)
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.inkSecondary)
                                    .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
                            }
                            Spacer()
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                    }
                }
                .nishiCard(cornerRadius: 16)
            }
            .multilineTextAlignment(.leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("home.notices")
        .accessibilityHint("查看全部动态与待办")
    }
}
