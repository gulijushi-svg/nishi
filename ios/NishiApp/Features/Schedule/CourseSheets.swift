import NishiCore
import SwiftUI

public struct CourseDetailSheet: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss
    public let course: CourseBlock

    @State private var newNoteContent = ""
    @State private var newNoteKind: NoteKind = .note
    @State private var editingCustomCourse: CustomCourse?

    public init(course: CourseBlock) {
        self.course = course
    }

    public var body: some View {
        let courseNotes = env.notes.filter { $0.course == course.name }
        let periods = Dictionary(uniqueKeysWithValues: env.settings.periodTimes.map { ($0.period, $0) })
        let timeStr = "\(periods[course.startPeriod]?.startText ?? "--:--") – \(periods[course.endPeriod]?.endText ?? "--:--")"
        let matchedCustom = env.customCourse(matching: course)
        let isHidden = env.settings.hiddenCourseKeys.contains(course.stableKey)

        NavigationStack {
            List {
                Section("课程信息") {
                    LabeledContent("课程名称", value: course.name)
                    if !course.place.isEmpty { LabeledContent("上课地点", value: course.place) }
                    if !course.teacher.isEmpty { LabeledContent("任课教师", value: course.teacher) }
                    LabeledContent("节次时间", value: "第 \(course.startPeriod)–\(course.endPeriod) 节（\(timeStr)）")
                    LabeledContent("周次", value: course.weeksText.isEmpty ? compressWeeks(course.weeks) + "周" : course.weeksText)
                }

                Section("课程笔记与作业") {
                    if courseNotes.isEmpty {
                        Text("暂无笔记，可在下方快速记录。")
                            .font(.subheadline)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    } else {
                        ForEach(courseNotes) { note in
                            HStack(alignment: .top, spacing: 10) {
                                Button {
                                    env.toggleNoteDone(id: note.id)
                                } label: {
                                    Image(systemName: note.done ? "checkmark.circle.fill" : "circle")
                                        .foregroundStyle(note.done ? NishiTheme.signalGreen : NishiTheme.inkTertiary)
                                }
                                .buttonStyle(.plain)

                                VStack(alignment: .leading, spacing: 4) {
                                    HStack(spacing: 6) {
                                        NishiStatusPill(text: note.kind.label, tint: NishiTheme.accentBlue)
                                        if !note.remindText.isEmpty {
                                            Text(note.remindText)
                                                .font(.caption2)
                                                .foregroundStyle(NishiTheme.signalOrange)
                                        }
                                    }
                                    Text(note.content)
                                        .font(.subheadline)
                                        .strikethrough(note.done)
                                        .foregroundStyle(note.done ? NishiTheme.inkSecondary : NishiTheme.inkPrimary)
                                }
                            }
                            .swipeActions {
                                Button(role: .destructive) {
                                    env.deleteNote(id: note.id)
                                } label: {
                                    Label("删除", systemImage: "trash")
                                }
                            }
                        }
                    }

                    Picker("类型", selection: $newNoteKind) {
                        ForEach(NoteKind.allCases, id: \.self) { kind in
                            Text(kind.label).tag(kind)
                        }
                    }
                    .pickerStyle(.segmented)

                    HStack {
                        TextField("记录作业、笔记或考点...", text: $newNoteContent, axis: .vertical)
                        Button("添加") {
                            let trimmed = newNoteContent.trimmingCharacters(in: .whitespacesAndNewlines)
                            guard !trimmed.isEmpty else { return }
                            let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
                            env.saveNote(
                                CourseNote(
                                    course: course.name,
                                    kind: newNoteKind,
                                    content: trimmed,
                                    createdAt: nowMs,
                                    updatedAt: nowMs
                                )
                            )
                            newNoteContent = ""
                            NishiHaptics.notify(.success)
                        }
                        .disabled(newNoteContent.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }

                Section("课程管理") {
                    if let matchedCustom {
                        Button {
                            editingCustomCourse = matchedCustom
                        } label: {
                            Label("编辑自定义课程", systemImage: "pencil")
                        }

                        Button(role: .destructive) {
                            env.deleteCustomCourse(id: matchedCustom.id)
                            NishiHaptics.notify(.warning)
                            dismiss()
                        } label: {
                            Label("删除自定义课程", systemImage: "trash")
                        }
                    } else {
                        Button(role: isHidden ? nil : .destructive) {
                            env.setCourseHidden(course, hidden: !isHidden)
                            NishiHaptics.impact(.light)
                            dismiss()
                        } label: {
                            Label(
                                isHidden ? "取消隐藏该课程" : "在课表中隐藏该课程",
                                systemImage: isHidden ? "eye" : "eye.slash"
                            )
                        }
                    }
                }
            }
            .navigationTitle("课程详情")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("完成") { dismiss() }
                }
            }
            .sheet(item: $editingCustomCourse) { item in
                CourseEditorSheet(existing: item)
            }
        }
    }
}

public struct CourseEditorSheet: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss

    private enum WeekParity: String, CaseIterable {
        case all = "全部周"
        case oddOnly = "仅单周"
        case evenOnly = "仅双周"
    }

    public let existing: CustomCourse?

    @State private var name: String
    @State private var place: String
    @State private var teacher: String
    @State private var dayOfWeek: Int
    @State private var startPeriod: Int
    @State private var endPeriod: Int
    @State private var startWeek: Int
    @State private var endWeek: Int
    @State private var weekParity: WeekParity

    private let dayNames = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]

    public init(existing: CustomCourse? = nil) {
        self.existing = existing
        _name = State(initialValue: existing?.name ?? "")
        _place = State(initialValue: existing?.place ?? "")
        _teacher = State(initialValue: existing?.teacher ?? "")
        _dayOfWeek = State(initialValue: existing?.dayOfWeek ?? 1)
        _startPeriod = State(initialValue: existing?.startPeriod ?? 1)
        _endPeriod = State(initialValue: existing?.endPeriod ?? 2)
        _startWeek = State(initialValue: existing?.startWeek ?? 1)
        _endWeek = State(initialValue: existing?.endWeek ?? 16)
        if existing?.oddOnly == true {
            _weekParity = State(initialValue: .oddOnly)
        } else if existing?.evenOnly == true {
            _weekParity = State(initialValue: .evenOnly)
        } else {
            _weekParity = State(initialValue: .all)
        }
    }

    public var body: some View {
        NavigationStack {
            Form {
                Section("基本信息") {
                    TextField("课程名称（必填）", text: $name)
                    TextField("上课地点", text: $place)
                    TextField("任课教师", text: $teacher)
                }
                Section("时间安排") {
                    Picker("星期", selection: $dayOfWeek) {
                        ForEach(1...7, id: \.self) { d in
                            Text(dayNames[d - 1]).tag(d)
                        }
                    }
                    Stepper("开始第 \(startPeriod) 节", value: $startPeriod, in: 1...13)
                        .onChange(of: startPeriod) { _, newVal in
                            if endPeriod < newVal { endPeriod = newVal }
                        }
                    Stepper("结束第 \(endPeriod) 节", value: $endPeriod, in: startPeriod...13)
                    Stepper("起始第 \(startWeek) 周", value: $startWeek, in: 1...env.settings.termWeeks)
                        .onChange(of: startWeek) { _, newVal in
                            if endWeek < newVal { endWeek = newVal }
                        }
                    Stepper("结束第 \(endWeek) 周", value: $endWeek, in: startWeek...env.settings.termWeeks)
                    Picker("单双周", selection: $weekParity) {
                        ForEach(WeekParity.allCases, id: \.self) { parity in
                            Text(parity.rawValue).tag(parity)
                        }
                    }
                    .pickerStyle(.segmented)
                }
            }
            .navigationTitle(existing == nil ? "添加自定义课程" : "编辑自定义课程")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") {
                        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
                        guard !trimmed.isEmpty else { return }
                        let model = CustomCourse(
                            id: existing?.id ?? UUID().uuidString,
                            name: trimmed,
                            place: place.trimmingCharacters(in: .whitespacesAndNewlines),
                            teacher: teacher.trimmingCharacters(in: .whitespacesAndNewlines),
                            dayOfWeek: dayOfWeek,
                            startPeriod: startPeriod,
                            endPeriod: endPeriod,
                            startWeek: startWeek,
                            endWeek: endWeek,
                            oddOnly: weekParity == .oddOnly,
                            evenOnly: weekParity == .evenOnly
                        )
                        if existing != nil {
                            env.updateCustomCourse(model)
                        } else {
                            env.addCustomCourse(model)
                        }
                        NishiHaptics.notify(.success)
                        dismiss()
                    }
                    .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
    }
}
