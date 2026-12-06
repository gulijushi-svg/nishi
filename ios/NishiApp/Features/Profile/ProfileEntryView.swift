// CURSOR-OWNED: Cursor expands Features/Profile/ with Term/Period settings, Account management, Cache & GitHub update check.
import NishiCore
import SwiftUI

public struct ProfileEntryView: View {
    @Environment(AppEnvironment.self) private var env

    public init() {}

    public var body: some View {
        @Bindable var bindableEnv = env
        NavigationStack {
            List {
                Section("账号与状态") {
                    HStack {
                        NishiIconBadge(systemName: "person.crop.circle.fill", tint: NishiTheme.accentBlue, size: 42)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(env.schedule?.student.name.isEmpty == false ? (env.schedule?.student.name ?? "泥石用户") : "未登录")
                                .font(.headline)
                            Text(env.isDemoMode ? "离线演示模式" : (env.schedule?.student.className ?? "点击登录学习通"))
                                .font(.caption)
                                .foregroundStyle(NishiTheme.inkSecondary)
                        }
                    }
                    if env.isDemoMode {
                        Button("退出演示模式") {
                            env.exitDemoMode()
                        }
                        .foregroundStyle(NishiTheme.signalRed)
                    } else {
                        Button("进入离线演示模式") {
                            env.enableDemoMode()
                        }
                    }
                }

                Section("外观") {
                    Picker("主题模式", selection: Binding(
                        get: { env.settings.colorScheme },
                        set: { env.updateColorScheme($0) }
                    )) {
                        ForEach(AppColorSchemePreference.allCases, id: \.self) { pref in
                            Text(pref.label).tag(pref)
                        }
                    }
                }

                Section("关于") {
                    LabeledContent("版本", value: "1.2.1 (51)")
                    LabeledContent("当前学期", value: env.settings.currentTerm.label)
                }
            }
            .navigationTitle("我的")
        }
    }
}
