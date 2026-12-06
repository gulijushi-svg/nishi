// CURSOR-OWNED: Cursor expands Features/Learning/ with full Grades/GPA charts, Exams, Academic Notices & Selected Courses.
import NishiCore
import SwiftUI

public struct LearningEntryView: View {
    @Environment(AppEnvironment.self) private var env

    public init() {}

    public var body: some View {
        NavigationStack {
            List {
                if let latest = env.gradeSnapshots.first {
                    Section(latest.termLabel()) {
                        HStack {
                            VStack(alignment: .leading, spacing: 4) {
                                Text("平均绩点")
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.inkSecondary)
                                Text(latest.gpa().map { String(format: "%.2f", $0) } ?? "--")
                                    .font(.title2.weight(.bold))
                                    .monospacedDigit()
                            }
                            Spacer()
                            VStack(alignment: .trailing, spacing: 4) {
                                Text("总学分")
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.inkSecondary)
                                Text(String(format: "%.1f", latest.totalCredits()))
                                    .font(.title3.weight(.semibold))
                                    .monospacedDigit()
                            }
                        }
                        ForEach(latest.records) { rec in
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(rec.title).font(.body.weight(.medium))
                                    Text("\(rec.category) · \(String(format: "%.1f", rec.credit)) 学分")
                                        .font(.caption)
                                        .foregroundStyle(NishiTheme.inkSecondary)
                                }
                                Spacer()
                                Text(rec.grade)
                                    .font(.headline.monospacedDigit())
                                    .foregroundStyle(NishiTheme.accentBlue)
                            }
                        }
                    }
                }

                Section("学习通") {
                    NavigationLink {
                        NoticesEntryView()
                    } label: {
                        HStack {
                            NishiIconBadge(systemName: "bell.badge.fill", tint: NishiTheme.signalOrange)
                            Text("通知与待办")
                            Spacer()
                            if env.unreadNoticeCount > 0 {
                                NishiStatusPill(text: "\(env.unreadNoticeCount) 未读", tint: NishiTheme.signalRed)
                            }
                        }
                    }
                }
            }
            .navigationTitle("学习")
        }
    }
}
