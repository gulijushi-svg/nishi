import NishiCore
import SwiftUI

@main
struct NishiApp: App {
    @State private var env: AppEnvironment

    init() {
        let args = ProcessInfo.processInfo.arguments
        let envVars = ProcessInfo.processInfo.environment
        let isDemo = args.contains("-demo") || envVars["NISHI_DEMO"] == "1"
        _env = State(initialValue: AppEnvironment(launchDemo: isDemo))
    }

    var body: some Scene {
        WindowGroup {
            Group {
                if env.hasAnyScheduleOrSession {
                    MainTabView()
                } else {
                    AuthEntryView()
                }
            }
            .environment(env)
            .preferredColorScheme(env.preferredColorScheme)
            .onOpenURL { url in
                if let id = PocketLinks.activityId(url.absoluteString) {
                    env.openPocketActivity(id)
                } else {
                    AlipayPay.handleReturn(url)
                }
            }
        }
    }
}
