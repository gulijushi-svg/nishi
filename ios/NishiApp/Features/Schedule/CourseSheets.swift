import NishiCore
import SwiftUI

public struct CourseDetailSheet: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss
    public let course: CourseBlock

    @State private var newNoteContent = ""
    @State private var newNoteKind: NoteKind = .note

    public init(course: CourseBlock) {
        self.course = course
    }

    public var body: some View {
        let courseNotes = env.notes.filter { $0.course == course.name }
        let periods = Dictionary(uniqueKeysWithValues: env.settings.periodTimes.map { ($0.period, $0) })
        let timeStr = "\(periods[course.startPeriod]?.startText ?? "--:--") – \(periods[course.endPeriod]?.endText ?? "--:--")"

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
                        }
                        .disabled(newNoteContent.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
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
        }
    }
}

public struct CourseEditorSheet: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss

    @State private var name = ""
    @State private var place = ""
    @State private var teacher = ""
    @State private var dayOfWeek = 1
    @State private var startPeriod = 1
    @State private var endPeriod = 2
    @State private var startWeek = 1
    @State private var endWeek = 16

    private let dayNames = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]

    public init() {}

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
                    Stepper("开始第 \(startPeriod) 节", value: $startPeriod, in: 1...12)
                        .onChange(of: startPeriod) { _, newVal in
                            if endPeriod < newVal { endPeriod = newVal }
                        }
                    Stepper("结束第 \(endPeriod) 节", value: $endPeriod, in: startPeriod...13)
                    Stepper("起始第 \(startWeek) 周", value: $startWeek, in: 1...env.settings.termWeeks)
                        .onChange(of: startWeek) { _, newVal in
                            if endWeek < newVal { endWeek = newVal }
                        }
                    Stepper("结束第 \(endWeek) 周", value: $endWeek, in: startWeek...env.settings.termWeeks)
                }
            }
            .navigationTitle("添加自定义课程")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") {
                        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
                        guard !trimmed.isEmpty else { return }
                        env.addCustomCourse(
                            CustomCourse(
                                name: trimmed,
                                place: place.trimmingCharacters(in: .whitespacesAndNewlines),
                                teacher: teacher.trimmingCharacters(in: .whitespacesAndNewlines),
                                dayOfWeek: dayOfWeek,
                                startPeriod: startPeriod,
                                endPeriod: endPeriod,
                                startWeek: startWeek,
                                endWeek: endWeek
                            )
                        )
                        dismiss()
                    }
                    .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
    }
}
