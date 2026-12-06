// CURSOR-OWNED: Cursor expands Features/Notices/ with full 3-layer Xuexitong Notices (Tasks / ScheduleChanges / All Notices).
import NishiCore
import SwiftUI

public struct NoticesEntryView: View {
    @Environment(AppEnvironment.self) private var env

    public init() {}

    public var body: some View {
        List {
            Section("待办事项 (\(env.pendingTasks.count))") {
                ForEach(env.pendingTasks) { task in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            NishiStatusPill(text: task.kind.label, tint: task.status == .urgent ? NishiTheme.signalRed : NishiTheme.accentBlue)
                            Spacer()
                            Text(task.courseName)
                                .font(.caption)
                                .foregroundStyle(NishiTheme.inkSecondary)
                        }
                        Text(task.title).font(.body.weight(.semibold))
                    }
                    .padding(.vertical, 4)
                }
            }

            Section("全部通知 (\(env.notices.count))") {
                ForEach(env.notices) { notice in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(notice.title).font(.subheadline.weight(.semibold))
                            Spacer()
                            Text(notice.timeText).font(.caption2).foregroundStyle(NishiTheme.inkSecondary)
                        }
                        Text(notice.content)
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                            .lineLimit(2)
                    }
                    .padding(.vertical, 2)
                }
            }
        }
        .navigationTitle("学习通通知")
    }
}
