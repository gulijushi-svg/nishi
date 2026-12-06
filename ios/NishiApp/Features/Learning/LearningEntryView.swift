// CURSOR-OWNED: terms, grades, GPA, exams, academic notices, and selected courses.
import NishiCore
import SwiftUI
import UIKit

public struct LearningEntryView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var selectedTerm: TermSpec?
    @State private var loadedTermID = ""
    @State private var exams: [ExamRecord] = []
    @State private var academicNotices: [AcademicNotice] = []
    @State private var selectedCourses: [SelectedCourse] = []
    @State private var overview: AcademicOverview?
    @State private var section: LearningSection = .grades
    @State private var isLoading = false
    @State private var loadError: String?
    @State private var showAcademicLogin = false
    @State private var academicDidLogin = false
    @State private var loadGeneration = 0
    @State private var gradeQuery = ""
    @State private var exportedPDF: GradePDFExport?

    public init() {}

    private var term: TermSpec {
        if let selectedTerm { return selectedTerm }
        let current = env.settings.currentTerm
        if let currentSnap = snapshot(for: current), !currentSnap.records.isEmpty {
            return current
        }
        if let latestWithGrades = env.gradeSnapshots
            .filter({ !$0.records.isEmpty })
            .map({ TermSpec(xnm: $0.xnm, term: $0.term) })
            .max(by: { $0.rank < $1.rank }) {
            return latestWithGrades
        }
        return current
    }

    public var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    noticesCard
                    academicHeader
                    if let snapshot = snapshot(for: term) {
                        statsGrid(snapshot)
                    }
                    Picker("学习内容", selection: $section) {
                        ForEach(LearningSection.allCases) { item in
                            Text(item.title).tag(item)
                        }
                    }
                    .pickerStyle(.segmented)

                    if let loadError {
                        NishiBanner(text: loadError)
                    }

                    sectionContent
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .padding(.bottom, 28)
            }
            .background(NishiTheme.canvasBackground)
            .navigationTitle("学习")
            .toolbar {
                ToolbarItemGroup(placement: .navigationBarTrailing) {
                    Button {
                        exportCurrentGrades()
                    } label: {
                        Image(systemName: "square.and.arrow.up")
                    }
                    .accessibilityLabel("导出成绩单")
                    .disabled(snapshot(for: term)?.records.isEmpty != false)
                    if isLoading {
                        ProgressView()
                    } else {
                        Button {
                            Task { await reload(term, userInitiated: true) }
                        } label: {
                            Image(systemName: "arrow.clockwise")
                        }
                        .accessibilityLabel("同步教务")
                    }
                }
                ToolbarItem(placement: .navigationBarLeading) {
                    Button {
                        showAcademicLogin = true
                    } label: {
                        Image(systemName: "person.badge.key")
                    }
                    .accessibilityLabel("教务登录")
                }
            }
            .refreshable {
                await reload(term, userInitiated: true)
            }
            .task(id: "\(term.id)|\(env.sessionEpoch)") {
                await prepareAndReload(term)
            }
            .sheet(item: $exportedPDF) { export in
                GradePDFShareSheet(url: export.url)
                    .ignoresSafeArea()
            }
            .sheet(isPresented: $showAcademicLogin, onDismiss: {
                guard academicDidLogin else { return }
                academicDidLogin = false
                Task { await reload(term, userInitiated: true) }
            }) {
                NavigationStack {
                    ScrollView {
                        AcademicCredentialForm {
                            academicDidLogin = true
                            showAcademicLogin = false
                        }
                        .padding(20)
                    }
                    .background(NishiTheme.canvasBackground)
                    .navigationTitle("教务登录")
                    .navigationBarTitleDisplayMode(.inline)
                }
                .environment(env)
            }
        }
    }

    private var academicHeader: some View {
        HStack(alignment: .center, spacing: 8) {
            Text("教务学业")
                .font(.headline)
                .foregroundStyle(NishiTheme.inkPrimary)
            if env.isDemoMode {
                NishiStatusPill(text: "离线演示", tint: NishiTheme.signalIndigo)
            }
            Spacer(minLength: 8)
            termMenu
        }
        .padding(.top, 2)
    }

    private var termMenu: some View {
        Menu {
            Picker("学期", selection: Binding(get: { term }, set: { selectedTerm = $0 })) {
                ForEach(termOptions) { item in
                    Text(item.label).tag(item)
                }
            }
        } label: {
            HStack(spacing: 5) {
                Text(compactTermLabel(term))
                    .font(.subheadline.weight(.medium))
                    .monospacedDigit()
                    .foregroundStyle(NishiTheme.inkPrimary)
                    .lineLimit(1)
                Image(systemName: "chevron.up.chevron.down")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
            .padding(.horizontal, 11)
            .padding(.vertical, 6)
            .background(NishiTheme.cardBackground, in: Capsule())
            .overlay(
                Capsule()
                    .strokeBorder(NishiTheme.hairline.opacity(0.32), lineWidth: 0.5)
            )
        }
        .accessibilityLabel("切换学期")
    }

    private func compactTermLabel(_ item: TermSpec) -> String {
        "\(item.xnm)-\(item.xnm + 1) · 第\(item.term)学期"
    }

    private var noticesCard: some View {
        NavigationLink {
            NoticesEntryView()
        } label: {
            HStack(spacing: 12) {
                NishiIconBadge(systemName: "bell.badge.fill", tint: NishiTheme.signalOrange)
                VStack(alignment: .leading, spacing: 3) {
                    Text("通知与待办")
                        .font(.body.weight(.semibold))
                        .foregroundStyle(NishiTheme.inkPrimary)
                    Text(env.pendingTasks.isEmpty ? "学习通作业、考试和课表异动" : "\(env.pendingTasks.count) 项待办")
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
                Spacer()
                if env.unreadNoticeCount > 0 {
                    NishiStatusPill(text: "\(env.unreadNoticeCount) 未读", tint: NishiTheme.signalRed)
                }
                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(NishiTheme.inkTertiary)
            }
            .padding(14)
            .nishiCard()
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder
    private var sectionContent: some View {
        switch section {
        case .grades:
            gradesSection
        case .exams:
            examsSection
        case .bulletins:
            bulletinsSection
        case .courses:
            coursesSection
        }
    }

    @ViewBuilder
    private var gradesSection: some View {
        if let snapshot = snapshot(for: term) {
            if snapshot.usedFallbackGradePoint {
                NishiBanner(text: "部分绩点由百分制换算，仅供参考。", tint: NishiTheme.signalOrange)
            }
            if let overview {
                overviewCard(overview)
            }
            gpaTrendCard
            gradeList(snapshot)
            categoryChart(snapshot)
        } else if !isLoading {
            VStack(spacing: 12) {
                NishiEmptyState(
                    systemName: "graduationcap",
                    title: "这一学期还没有成绩",
                    message: "登录教务系统后可以拉取成绩单、绩点和加权均分。"
                )
                Button("登录教务系统") { showAcademicLogin = true }
                    .buttonStyle(.borderedProminent)
            }
            .nishiCard()
        }
    }

    private func statsGrid(_ snapshot: GradeSnapshot) -> some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
            NishiStatTile(
                title: "平均绩点",
                value: NishiFormat.gpa(snapshot.gpa()),
                subtitle: "学分加权",
                icon: "graduationcap.fill",
                tint: NishiTheme.signalIndigo
            )
            NishiStatTile(
                title: "加权均分",
                value: snapshot.weightedAverage().map { NishiFormat.score($0, digits: 1) } ?? "--",
                subtitle: "百分制",
                icon: "percent",
                tint: NishiTheme.accentBlue
            )
            NishiStatTile(
                title: "总学分",
                value: NishiFormat.score(snapshot.totalCredits(), digits: 1),
                subtitle: "\(snapshot.totalCount()) 门课程",
                icon: "chart.bar.fill",
                tint: NishiTheme.signalTeal
            )
            NishiStatTile(
                title: "通过门数",
                value: "\(snapshot.passedCount())",
                subtitle: "共 \(snapshot.totalCount()) 门",
                icon: "checkmark.seal.fill",
                tint: NishiTheme.signalGreen
            )
        }
    }

    private func overviewCard(_ overview: AcademicOverview) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            NishiSectionHeader(title: "学业概览")
            Text("方案绩点 \(NishiFormat.gpa(overview.gpa)) · 已获 \(creditText(overview.earnedCredits)) / \(creditText(overview.requiredCredits)) 学分")
                .font(.subheadline)
                .foregroundStyle(NishiTheme.inkSecondary)
            if let passed = overview.passedCourses {
                Text("已通过 \(passed) 门\(overview.failedCourses.map { " · 未通过 \($0) 门" } ?? "")")
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .nishiCard()
    }

    private var gpaTrendPoints: [(id: String, label: String, gpa: Double)] {
        env.gradeSnapshots
            .filter { !$0.records.isEmpty }
            .sorted { lhs, rhs in
                if lhs.xnm != rhs.xnm { return lhs.xnm < rhs.xnm }
                return lhs.term < rhs.term
            }
            .compactMap { snap in
                guard let gpa = snap.gpa() else { return nil }
                let year = String(snap.xnm).suffix(2)
                return (snap.id, "\(year)-\(snap.term)", gpa)
            }
    }

    @ViewBuilder
    private var gpaTrendCard: some View {
        let points = gpaTrendPoints
        if points.count >= 2 {
            let peak = max(points.map(\.gpa).max() ?? 4, 4)
            VStack(alignment: .leading, spacing: 12) {
                NishiSectionHeader(title: "历年绩点趋势")
                HStack(alignment: .bottom, spacing: 10) {
                    ForEach(points, id: \.id) { point in
                        VStack(spacing: 6) {
                            Text(String(format: "%.2f", point.gpa))
                                .font(.caption2.weight(.semibold).monospacedDigit())
                                .foregroundStyle(NishiTheme.inkPrimary)
                            RoundedRectangle(cornerRadius: 6, style: .continuous)
                                .fill(NishiTheme.signalIndigo)
                                .frame(height: max(8, 88 * point.gpa / peak))
                            Text(point.label)
                                .font(.caption2)
                                .foregroundStyle(NishiTheme.inkSecondary)
                                .lineLimit(1)
                        }
                        .frame(maxWidth: .infinity)
                    }
                }
                .frame(height: 132, alignment: .bottom)
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .nishiCard()
        }
    }

    private func gradeList(_ snapshot: GradeSnapshot) -> some View {
        let records = filteredGrades(snapshot)
        return VStack(alignment: .leading, spacing: 10) {
            NishiSectionHeader(title: "成绩单", trailing: "\(records.count) 门")
            TextField("搜索课程或老师", text: $gradeQuery)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .padding(12)
                .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            if snapshot.records.isEmpty {
                NishiEmptyState(systemName: "list.bullet", title: "成绩单是空的", message: "教务系统这一学期没有返回课程成绩。")
                    .nishiCard()
            } else if records.isEmpty {
                Text("没有匹配「\(gradeQuery)」的课程")
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
                    .padding(14)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .nishiCard()
            } else {
                VStack(spacing: 0) {
                    ForEach(Array(records.enumerated()), id: \.element.id) { index, record in
                        gradeRow(record)
                        if index < records.count - 1 {
                            Divider().padding(.leading, 16)
                        }
                    }
                }
                .nishiCard()
            }
        }
    }

    private func filteredGrades(_ snapshot: GradeSnapshot) -> [GradeRecord] {
        let query = gradeQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return snapshot.records }
        return snapshot.records.filter { record in
            record.title.localizedCaseInsensitiveContains(query)
                || record.teacher.localizedCaseInsensitiveContains(query)
        }
    }

    private func exportCurrentGrades() {
        guard let snapshot = snapshot(for: term), !snapshot.records.isEmpty else { return }
        let student = snapshot.studentName.isEmpty ? (env.schedule?.student.name ?? "") : snapshot.studentName
        guard let url = writeGradePDF(snapshot: snapshot, student: student) else { return }
        exportedPDF = GradePDFExport(url: url)
    }

    private func gradeRow(_ record: GradeRecord) -> some View {
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                Text(record.title.isEmpty ? "未命名课程" : record.title)
                    .font(.body.weight(.semibold))
                    .foregroundStyle(NishiTheme.inkPrimary)
                Text(gradeSubtitle(record))
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
                    .lineLimit(2)
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 2) {
                Text(record.grade.isEmpty ? "--" : record.grade)
                    .font(.headline.monospacedDigit())
                    .foregroundStyle(gradeColor(record))
                if let point = record.gradePoint {
                    Text(String(format: "%.1f", point))
                        .font(.caption2.monospacedDigit())
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
    }

    private func categoryChart(_ snapshot: GradeSnapshot) -> some View {
        let rows = categoryRows(snapshot)
        let maxCredit = rows.map(\.credits).max() ?? 1
        return VStack(alignment: .leading, spacing: 10) {
            NishiSectionHeader(title: "学分构成", trailing: "按课程类别")
            if rows.isEmpty {
                Text("没有可统计的学分")
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
                    .padding(14)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .nishiCard()
            } else {
                VStack(alignment: .leading, spacing: 12) {
                    ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Text(row.name)
                                    .font(.subheadline.weight(.medium))
                                Spacer()
                                Text("\(row.count) 门 · \(NishiFormat.score(row.credits)) 学分")
                                    .font(.caption.monospacedDigit())
                                    .foregroundStyle(NishiTheme.inkSecondary)
                            }
                            HStack(spacing: 0) {
                                Capsule()
                                    .fill(chartTint(index))
                                    .frame(maxWidth: .infinity)
                                    .layoutPriority(max(row.credits, 0.1))
                                Capsule()
                                    .fill(NishiTheme.secondarySurface)
                                    .frame(maxWidth: .infinity)
                                    .layoutPriority(max(maxCredit - row.credits, 0.1))
                            }
                            .frame(height: 8)
                        }
                    }
                }
                .padding(14)
                .nishiCard()
            }
        }
    }

    @ViewBuilder
    private var examsSection: some View {
        if exams.isEmpty {
            NishiEmptyState(
                systemName: "doc.text",
                title: isLoading ? "正在读取考试安排" : "没有考试安排",
                message: "切换学期或登录教务后可以重新同步。"
            )
            .nishiCard()
        } else {
            VStack(spacing: 10) {
                ForEach(exams) { exam in
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Text(exam.title)
                                .font(.body.weight(.semibold))
                            Spacer()
                            if !exam.examName.isEmpty {
                                NishiStatusPill(text: exam.examName, tint: NishiTheme.signalIndigo)
                            }
                        }
                        if !exam.time.isEmpty {
                            Label(exam.time, systemImage: "clock")
                        }
                        HStack(spacing: 12) {
                            if !exam.place.isEmpty {
                                Label(exam.place, systemImage: "mappin.and.ellipse")
                            }
                            if !exam.seat.isEmpty {
                                Label("座位 \(exam.seat)", systemImage: "chair")
                            }
                        }
                        HStack(spacing: 12) {
                            if !exam.teacher.isEmpty {
                                Label(exam.teacher, systemImage: "person")
                            }
                            if !exam.credit.isEmpty {
                                Text("\(exam.credit) 学分")
                            }
                        }
                    }
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
                    .padding(14)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .nishiCard()
                }
            }
        }
    }

    @ViewBuilder
    private var bulletinsSection: some View {
        if academicNotices.isEmpty {
            NishiEmptyState(
                systemName: "megaphone",
                title: isLoading ? "正在读取教务公告" : "没有教务公告",
                message: "教务通知、调课和考场安排会出现在这里。"
            )
            .nishiCard()
        } else {
            VStack(spacing: 10) {
                ForEach(academicNotices) { notice in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            if !notice.type.isEmpty {
                                NishiStatusPill(text: notice.type, tint: NishiTheme.signalOrange)
                            }
                            Spacer()
                            Text(notice.time)
                                .font(.caption2)
                                .foregroundStyle(NishiTheme.inkSecondary)
                        }
                        Text(notice.title)
                            .font(.body.weight(.semibold))
                            .foregroundStyle(NishiTheme.inkPrimary)
                        if !notice.content.isEmpty {
                            Text(notice.content)
                                .font(.caption)
                                .foregroundStyle(NishiTheme.inkSecondary)
                        }
                    }
                    .padding(14)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .nishiCard()
                }
            }
        }
    }

    @ViewBuilder
    private var coursesSection: some View {
        if selectedCourses.isEmpty {
            NishiEmptyState(
                systemName: "books.vertical",
                title: isLoading ? "正在读取已选课程" : "没有已选课程",
                message: "登录教务后可以查看这一学期的选课结果。"
            )
            .nishiCard()
        } else {
            VStack(spacing: 0) {
                ForEach(Array(selectedCourses.enumerated()), id: \.element.id) { index, course in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(course.title)
                                .font(.body.weight(.semibold))
                                .foregroundStyle(NishiTheme.inkPrimary)
                            Spacer()
                            if !course.credit.isEmpty {
                                Text("\(course.credit) 学分")
                                    .font(.caption.monospacedDigit())
                                    .foregroundStyle(NishiTheme.inkSecondary)
                            }
                        }
                        Text([course.category, course.teacher, course.time, course.place].filter { !$0.isEmpty }.joined(separator: " · "))
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 12)
                    if index < selectedCourses.count - 1 {
                        Divider().padding(.leading, 14)
                    }
                }
            }
            .nishiCard()
        }
    }

    private var termOptions: [TermSpec] {
        var seen = Set<String>()
        var result: [TermSpec] = []
        let seeds = [term] + env.gradeSnapshots.map { TermSpec(xnm: $0.xnm, term: $0.term) }
            + TermCalculator.selectableTerms(center: env.settings.currentTerm)
        for item in seeds where seen.insert(item.id).inserted {
            result.append(item)
        }
        return result.sorted { $0.rank > $1.rank }
    }

    private func snapshot(for term: TermSpec) -> GradeSnapshot? {
        env.gradeSnapshots.first { $0.xnm == term.xnm && $0.term == term.term }
    }

    private func prepareAndReload(_ term: TermSpec) async {
        let epoch = env.sessionEpoch
        if !env.isDemoMode, let client = env.academicService as? AcademicClient {
            let existing = await client.dumpCookieHeader()
            guard !Task.isCancelled, epoch == env.sessionEpoch, term.id == self.term.id else { return }
            let header = existing.trimmingCharacters(in: .whitespacesAndNewlines)
            if header.isEmpty,
               let saved = env.keychain.loadString(forKey: KeychainKey.academicCookies),
               !saved.isEmpty {
                await env.academicService.seedSessionCookie(saved)
            }
        }
        guard !Task.isCancelled, epoch == env.sessionEpoch, term.id == self.term.id else { return }
        await reload(term, userInitiated: false)
    }

    private func reload(_ term: TermSpec, userInitiated: Bool) async {
        loadGeneration += 1
        let generation = loadGeneration
        let epoch = env.sessionEpoch
        func current() -> Bool {
            generation == loadGeneration
                && epoch == env.sessionEpoch
                && term.id == self.term.id
                && !Task.isCancelled
        }

        if loadedTermID != term.id {
            exams = []
            academicNotices = []
            selectedCourses = []
            overview = nil
            loadedTermID = term.id
        }
        isLoading = true
        loadError = nil
        defer {
            if generation == loadGeneration {
                isLoading = false
            }
        }
        var failures: [String] = []

        do {
            let needBulk = userInitiated || env.gradeSnapshots.allSatisfy(\.records.isEmpty)
            if needBulk {
                let allGrades = try await env.academicService.fetchAllGrades(preferredTerm: term)
                guard current() else { return }
                NishiFeatureStore.upsertManyGrades(env, allGrades)
            } else {
                let grades = try await env.academicService.fetchGrades(term: term)
                guard current() else { return }
                NishiFeatureStore.upsertGrades(env, grades)
            }
        } catch {
            if nishiIsCancellation(error) || !current() { return }
            failures.append("成绩：\(error.localizedDescription)")
        }
        if (env.schedule?.courses.isEmpty ?? true) || (env.schedule?.student.name.isEmpty ?? true) {
            let backfilledSchedule = try? await env.academicService.fetchSchedule(term: nil)
            let backfilledStudent = try? await env.academicService.fetchStudentInfo()
            if current(),
               (!(backfilledSchedule?.courses.isEmpty ?? true) || backfilledStudent != nil || !(backfilledSchedule?.student.name.isEmpty ?? true)) {
                NishiSessionActions.commitAcademicBundle(
                    env: env,
                    schedule: backfilledSchedule,
                    student: backfilledStudent,
                    gradeSnapshots: [],
                    account: nil
                )
            }
        }
        do {
            let fetchedExams = try await env.academicService.fetchExams(term: term)
            guard current() else { return }
            exams = fetchedExams
        } catch {
            if nishiIsCancellation(error) || !current() { return }
            failures.append("考试：\(error.localizedDescription)")
        }
        do {
            let fetchedNotices = try await env.academicService.fetchNotifications()
            guard current() else { return }
            academicNotices = fetchedNotices
        } catch {
            if nishiIsCancellation(error) || !current() { return }
            failures.append("公告：\(error.localizedDescription)")
        }
        do {
            let fetchedCourses = try await env.academicService.fetchSelectedCourses(term: term)
            guard current() else { return }
            selectedCourses = fetchedCourses
        } catch {
            if nishiIsCancellation(error) || !current() { return }
            failures.append("已选课程：\(error.localizedDescription)")
        }
        do {
            let fetchedOverview = try await env.academicService.fetchAcademicOverview()
            guard current() else { return }
            overview = fetchedOverview
        } catch {
            if nishiIsCancellation(error) || !current() { return }
            overview = nil
        }

        guard current() else { return }
        let showError = userInitiated || snapshot(for: term) == nil
        if showError, !failures.isEmpty {
            loadError = failures.joined(separator: "\n")
        }
    }

    private func gradeSubtitle(_ record: GradeRecord) -> String {
        var parts: [String] = []
        if !record.category.isEmpty { parts.append(record.category) }
        if !record.nature.isEmpty { parts.append(record.nature) }
        if record.credit > 0 { parts.append("\(NishiFormat.score(record.credit)) 学分") }
        if !record.teacher.isEmpty { parts.append(record.teacher) }
        return parts.joined(separator: " · ")
    }

    private func gradeColor(_ record: GradeRecord) -> Color {
        if let score = record.score {
            if score >= 90 { return NishiTheme.signalGreen }
            if score >= 80 { return NishiTheme.accentBlue }
            if score >= 60 { return NishiTheme.signalOrange }
            return NishiTheme.signalRed
        }
        switch record.grade {
        case "优秀", "良好", "通过", "及格":
            return NishiTheme.signalGreen
        default:
            return NishiTheme.accentBlue
        }
    }

    private func categoryRows(_ snapshot: GradeSnapshot) -> [CategoryCredit] {
        let grouped = Dictionary(grouping: snapshot.records) { record in
            record.category.isEmpty ? "未分类" : record.category
        }
        return grouped.map { name, records in
            CategoryCredit(name: name, credits: records.reduce(0) { $0 + $1.credit }, count: records.count)
        }
        .sorted { $0.credits > $1.credits }
    }

    private func chartTint(_ index: Int) -> Color {
        let palette = [
            NishiTheme.signalIndigo,
            NishiTheme.accentBlue,
            NishiTheme.signalTeal,
            NishiTheme.signalOrange,
            NishiTheme.signalGreen,
        ]
        return palette[index % palette.count]
    }

    private func creditText(_ value: Double?) -> String {
        value.map { NishiFormat.score($0) } ?? "--"
    }
}

private enum LearningSection: String, CaseIterable, Identifiable, Hashable {
    case grades
    case exams
    case bulletins
    case courses

    var id: String { rawValue }

    var title: String {
        switch self {
        case .grades: return "成绩"
        case .exams: return "考试"
        case .bulletins: return "公告"
        case .courses: return "已选"
        }
    }
}

private struct CategoryCredit: Identifiable {
    let name: String
    let credits: Double
    let count: Int
    var id: String { name }
}

fileprivate struct GradePDFExport: Identifiable {
    let id = UUID()
    let url: URL
}

fileprivate struct GradePDFShareSheet: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [url], applicationActivities: nil)
    }

    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

fileprivate func writeGradePDF(snapshot: GradeSnapshot, student: String) -> URL? {
    let page = CGRect(x: 0, y: 0, width: 595, height: 842)
    let renderer = UIGraphicsPDFRenderer(bounds: page)
    let url = FileManager.default.temporaryDirectory
        .appendingPathComponent("nishi-grades-\(snapshot.xnm)-\(snapshot.term).pdf")
    let titleFont = UIFont.boldSystemFont(ofSize: 20)
    let bodyFont = UIFont.systemFont(ofSize: 12)
    let headerFont = UIFont.boldSystemFont(ofSize: 11)
    let ink = UIColor(white: 0.08, alpha: 1)
    let secondary = UIColor(white: 0.32, alpha: 1)
    let pageFill = UIColor.white
    do {
        try renderer.writePDF(to: url) { context in
            var pageIndex = 0
            func begin() {
                context.beginPage()
                pageIndex += 1
                pageFill.setFill()
                context.fill(page)
            }
            begin()
            var y: CGFloat = 48
            func draw(_ text: String, font: UIFont, color: UIColor, x: CGFloat, width: CGFloat) {
                let rect = CGRect(x: x, y: y, width: width, height: 22)
                (text as NSString).draw(in: rect, withAttributes: [
                    .font: font,
                    .foregroundColor: color,
                ])
            }
            func ensureRoom(_ height: CGFloat) {
                if y + height > page.height - 48 {
                    begin()
                    y = 48
                }
            }
            draw(snapshot.termLabel(), font: titleFont, color: ink, x: 40, width: 515)
            y += 28
            let who = student.isEmpty ? "泥石成绩单" : student
            let gpa = snapshot.gpa().map { String(format: "绩点 %.2f", $0) } ?? "绩点 --"
            let average = snapshot.weightedAverage().map { String(format: "加权 %.1f", $0) } ?? "加权 --"
            draw("\(who) · \(gpa) · \(average) · \(snapshot.records.count) 门", font: bodyFont, color: secondary, x: 40, width: 515)
            y += 28
            draw("课程", font: headerFont, color: secondary, x: 40, width: 250)
            draw("学分", font: headerFont, color: secondary, x: 300, width: 60)
            draw("成绩", font: headerFont, color: secondary, x: 370, width: 70)
            draw("绩点", font: headerFont, color: secondary, x: 450, width: 80)
            y += 18
            for record in snapshot.records {
                ensureRoom(22)
                let title = record.title.isEmpty ? "未命名课程" : record.title
                draw(title, font: bodyFont, color: ink, x: 40, width: 250)
                draw(String(format: "%.1f", record.credit), font: bodyFont, color: ink, x: 300, width: 60)
                draw(record.grade.isEmpty ? "--" : record.grade, font: bodyFont, color: ink, x: 370, width: 70)
                let point = record.gradePoint.map { String(format: "%.1f", $0) } ?? "--"
                draw(point, font: bodyFont, color: ink, x: 450, width: 80)
                y += 20
            }
            ensureRoom(24)
            y += 8
            draw("第 \(pageIndex) 页", font: headerFont, color: secondary, x: 40, width: 200)
        }
        return url
    } catch {
        return nil
    }
}
