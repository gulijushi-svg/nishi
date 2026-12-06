import NishiCore
import SwiftUI

public struct MainTabView: View {
    @Environment(AppEnvironment.self) private var env

    public init() {}

    public var body: some View {
        @Bindable var bindableEnv = env
        TabView(selection: $bindableEnv.selectedTab) {
            HomeView()
                .tabItem {
                    Label("首页", systemImage: "house")
                }
                .tag(MainTab.home)

            ScheduleRootView()
                .tabItem {
                    Label("课表", systemImage: "calendar")
                }
                .tag(MainTab.schedule)

            LearningEntryView()
                .tabItem {
                    Label("学习", systemImage: "graduationcap")
                }
                .badge(env.unreadNoticeCount > 0 ? env.unreadNoticeCount : 0)
                .tag(MainTab.learning)

            ServicesEntryView()
                .tabItem {
                    Label("服务", systemImage: "square.grid.2x2")
                }
                .tag(MainTab.services)

            ProfileEntryView()
                .tabItem {
                    Label("我的", systemImage: "person")
                }
                .tag(MainTab.profile)
        }
    }
}
