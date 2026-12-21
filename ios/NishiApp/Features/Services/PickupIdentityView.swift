import SwiftUI
import UIKit

@MainActor
struct PickupIdentityView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.colorScheme) private var colorScheme
    @State private var showChoice = false
    @State private var browsers: [IdentityEntry: PickupIdentityBrowser] = PickupIdentityView.makeBrowsers()
    @State private var demoLoading = true
    @State private var demoRevision = 0
    @State private var openingApp = false
    @State private var appNotice: String?
    @State private var webReset = 0
    @State private var sessionToClear: PickupWebSession?

    private var model: PickupIdentityModel { env.pickupIdentity }
    private var session: PickupWebSession? {
        usesDemoIdentity ? nil : PickupWebSession.session(for: model.selected)
    }

    private var usesDemoIdentity: Bool {
        env.isDemoMode && !PickupIdentityLaunch.liveIdentity
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            header
            if model.visibleEntries.count > 1 {
                platformTiles
            }
            identityCard
            if usesDemoIdentity || model.selected.officialPage != nil {
                actionRow
            }
            if let appNotice {
                NishiBanner(text: appNotice, tint: NishiTheme.inkSecondary)
            }
            Text("身份码由官方页面实时出示。泥石不保存码值。")
                .font(.caption)
                .foregroundStyle(NishiTheme.inkTertiary)
                .frame(maxWidth: .infinity, alignment: .center)
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .padding(.bottom, 16)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(NishiTheme.canvasBackground)
        .sheet(isPresented: $showChoice) {
            IdentityChoiceSheet(model: model, isDemoMode: env.isDemoMode)
        }
        .alert(item: $sessionToClear) { account in
            Alert(
                title: Text("切换\(account.platforms)账号？"),
                message: Text("将清除泥石内\(account.platforms)的网页登录并重新打开取件页。其他平台和官方 App 的登录不受影响。"),
                primaryButton: .destructive(Text("清除并重新登录")) {
                    Task { await account.clearLogin() }
                },
                secondaryButton: .cancel(Text("取消"))
            )
        }
        .task(id: demoTaskID) {
            await runDemoLoadIfNeeded()
        }
        .onChange(of: model.selected) { _, _ in
            appNotice = nil
            demoRevision += 1
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("pickup.identity")
    }

    private var demoTaskID: String {
        "\(usesDemoIdentity)-\(model.selected.rawValue)-\(demoRevision)"
    }

    private var header: some View {
        HStack(alignment: .center, spacing: 8) {
            Text("选择取件平台")
                .font(.footnote)
                .foregroundStyle(NishiTheme.inkSecondary)
            Spacer(minLength: 8)
            if let session {
                Button("切换账号") { sessionToClear = session }
                    .font(.subheadline.weight(.semibold))
                    .disabled(session.isClearing)
                    .accessibilityIdentifier("pickup.identity.switchAccount")
            }
            Button("显示平台") { showChoice = true }
                .font(.subheadline.weight(.semibold))
                .accessibilityIdentifier("pickup.identity.display")
        }
    }

    private var platformTiles: some View {
        let entries = model.visibleEntries
        let columns = entries.count <= 4 ? entries.count : 2
        return LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: max(columns, 1)), spacing: 8) {
            ForEach(entries) { entry in
                let selected = entry == model.selected
                Button {
                    NishiHaptics.selection()
                    model.select(entry)
                } label: {
                    VStack(spacing: 3) {
                        Text(entry.label)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(selected ? NishiTheme.accentBlue : NishiTheme.inkPrimary)
                        Text(tileStatus(entry, selected: selected))
                            .font(.caption2)
                            .foregroundStyle(selected ? NishiTheme.accentBlue : NishiTheme.inkSecondary)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 10)
                    .background(
                        selected ? NishiTheme.accentBlue.opacity(0.12) : NishiTheme.cardBackground,
                        in: RoundedRectangle(cornerRadius: 14, style: .continuous)
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .strokeBorder(selected ? NishiTheme.accentBlue : NishiTheme.hairline, lineWidth: 1)
                    )
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("pickup.identity.platform.\(entry.rawValue)")
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("pickup.identity.platforms")
    }

    @ViewBuilder
    private var identityCard: some View {
        let entry = model.selected
        VStack(spacing: 0) {
            if usesDemoIdentity {
                demoCard(entry)
            } else if entry == .sf {
                unavailableCard(
                    title: entry.title,
                    message: "顺丰身份码目前只能在顺丰速运 App 或微信小程序里出示。泥石 iOS 还没有顺丰登录，也无法嵌入官方身份码页。"
                )
            } else if let session {
                if session.isClearing {
                    loadingContent("正在清除网页登录")
                } else {
                    liveWebCard(entry, session: session)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .nishiCard(cornerRadius: 20)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("pickup.identity.card")
    }

    private func demoCard(_ entry: IdentityEntry) -> some View {
        VStack(spacing: 16) {
            if demoLoading {
                loadingContent(entry.loadingMessage)
            } else {
                Image(systemName: "qrcode")
                    .font(.system(size: 34, weight: .regular))
                    .foregroundStyle(NishiTheme.accentBlue)
                    .frame(width: 60, height: 60)
                    .background(NishiTheme.accentBlue.opacity(0.12), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                Text(entry.title)
                    .font(.title3.weight(.bold))
                    .foregroundStyle(NishiTheme.inkPrimary)
                Text("DEMO-\(entry.rawValue.uppercased())-NOT-VALID")
                    .font(.body.monospaced().weight(.bold))
                    .foregroundStyle(NishiTheme.inkPrimary)
                Text("离线演示样例，不能用于取件。")
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
                    .multilineTextAlignment(.center)
            }
        }
        .padding(.horizontal, 22)
        .padding(.vertical, 32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityIdentifier(demoLoading ? "pickup.identity.loading" : "pickup.identity.demo")
    }

    private func liveWebCard(_ entry: IdentityEntry, session: PickupWebSession) -> some View {
        let browser = browsers[entry] ?? PickupIdentityBrowser(entry: entry)
        return ZStack {
            PickupIdentityWebView(browser: browser, session: session, dark: colorScheme == .dark)
                .opacity(browser.showsPlaceholder || browser.error != nil ? 0 : 1)
                .id("\(entry.rawValue)-\(webReset)-\(session.revision)")
            if browser.showsPlaceholder {
                loadingContent(entry.loadingMessage)
                    .padding(.horizontal, 22)
                    .padding(.vertical, 32)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(NishiTheme.cardBackground)
                    .accessibilityIdentifier("pickup.identity.loading")
            }
            if let problem = browser.error {
                VStack(spacing: 12) {
                    Text(problem)
                        .font(.subheadline)
                        .foregroundStyle(NishiTheme.inkPrimary)
                        .multilineTextAlignment(.center)
                    Button("重新加载") {
                        browsers[entry]?.stop()
                        browsers[entry] = PickupIdentityBrowser(entry: entry)
                        webReset += 1
                    }
                    .buttonStyle(.borderedProminent)
                }
                .padding(24)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(NishiTheme.cardBackground)
            }
        }
    }

    private func unavailableCard(title: String, message: String) -> some View {
        VStack(spacing: 16) {
            Image(systemName: "qrcode")
                .font(.system(size: 34, weight: .regular))
                .foregroundStyle(NishiTheme.accentBlue)
                .frame(width: 60, height: 60)
                .background(NishiTheme.accentBlue.opacity(0.12), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            Text(title)
                .font(.title3.weight(.bold))
                .foregroundStyle(NishiTheme.inkPrimary)
            Text(message)
                .font(.subheadline)
                .foregroundStyle(NishiTheme.inkSecondary)
                .multilineTextAlignment(.center)
        }
        .padding(.horizontal, 22)
        .padding(.vertical, 32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func loadingContent(_ message: String) -> some View {
        VStack(spacing: 16) {
            ProgressView()
                .controlSize(.large)
            Text(message)
                .font(.title3.weight(.bold))
                .foregroundStyle(NishiTheme.inkPrimary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var actionRow: some View {
        HStack(spacing: 10) {
            Button {
                refreshCurrent()
            } label: {
                Label("刷新", systemImage: "arrow.clockwise")
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.bordered)
            .disabled(session?.isClearing == true)
            .accessibilityIdentifier("pickup.identity.refresh")

            if model.selected.officialAppDestinationID != nil {
                Button {
                    openOfficialApp()
                } label: {
                    Text("打开\(model.selected.label)")
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
                .buttonStyle(.borderedProminent)
                .disabled(openingApp)
                .accessibilityIdentifier("pickup.identity.openApp")
            }
        }
    }

    private func tileStatus(_ entry: IdentityEntry, selected: Bool) -> String {
        if usesDemoIdentity { return selected ? "演示" : "可切换" }
        if selected, entry == .cainiao, browsers[entry]?.cardPhase == .ready { return "页内出码" }
        return entry.subtitleWhenIdle
    }

    private static func makeBrowsers() -> [IdentityEntry: PickupIdentityBrowser] {
        Dictionary(uniqueKeysWithValues: IdentityEntry.allCases.compactMap { entry in
            entry.officialPage == nil ? nil : (entry, PickupIdentityBrowser(entry: entry))
        })
    }

    private func refreshCurrent() {
        NishiHaptics.selection()
        if usesDemoIdentity {
            demoLoading = true
            demoRevision += 1
            return
        }
        browsers[model.selected]?.reload()
    }

    private func runDemoLoadIfNeeded() async {
        guard usesDemoIdentity else { return }
        demoLoading = true
        if model.selected == .cainiao && PickupIdentityLaunch.slowCainiao {
            try? await Task.sleep(nanoseconds: 60_000_000_000)
            return
        }
        try? await Task.sleep(nanoseconds: 700_000_000)
        if !Task.isCancelled { demoLoading = false }
    }

    @MainActor
    private func openOfficialApp() {
        guard let id = model.selected.officialAppDestinationID,
              let destination = PickupDestination.latest.first(where: { $0.id == id }) else { return }
        openingApp = true
        Task { @MainActor in
            defer { openingApp = false }
            let result = await PickupLaunch.launch(
                destination,
                canOpen: { UIApplication.shared.canOpenURL($0) },
                open: { await UIApplication.shared.open($0, options: [:]) }
            )
            appNotice = result.notice
        }
    }
}

private struct IdentityChoiceSheet: View {
    @Bindable var model: PickupIdentityModel
    let isDemoMode: Bool
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text(isDemoMode
                         ? "勾选后，身份码页只显示这些取件平台。至少保留 1 个。更改仅在本次演示中生效。"
                         : "勾选后，身份码页只显示这些取件平台。至少保留 1 个。选择会保存在本机。")
                        .font(.subheadline)
                        .foregroundStyle(NishiTheme.inkSecondary)
                        .listRowBackground(Color.clear)
                }
                Section {
                    ForEach(IdentityEntry.allCases) { entry in
                        let checked = model.choice.normalized().enabled.contains(entry)
                        let lastEnabled = checked && model.choice.normalized().enabled.count == 1
                        Button {
                            model.setEntryEnabled(entry, enabled: !checked)
                        } label: {
                            HStack(spacing: 12) {
                                Image(systemName: checked ? "checkmark.circle.fill" : "circle")
                                    .foregroundStyle(checked ? NishiTheme.accentBlue : NishiTheme.inkTertiary)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(entry.label)
                                        .foregroundStyle(NishiTheme.inkPrimary)
                                    Text(entry == .cainiao ? "可用网页或淘宝登录" : entry.subtitleWhenIdle)
                                        .font(.caption)
                                        .foregroundStyle(NishiTheme.inkSecondary)
                                }
                                Spacer()
                            }
                        }
                        .disabled(lastEnabled)
                        .accessibilityIdentifier("pickup.identity.choice.\(entry.rawValue)")
                    }
                }
            }
            .navigationTitle("选择显示的平台")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成") { dismiss() }
                        .fontWeight(.semibold)
                }
            }
        }
        .presentationDetents([.medium, .large])
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("pickup.identity.choice")
    }
}
