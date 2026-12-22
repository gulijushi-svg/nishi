import NishiCore
import SwiftUI
import UIKit
import WebKit

/// Full-screen official Cainiao / Taobao station web viewer (1:1 port of Android `StationWebDialog.kt`).
struct PickupStationWebSheet: View {
    enum PageTab: String, CaseIterable, Identifiable {
        case cainiao
        case taobao

        var id: String { rawValue }
        var label: String {
            switch self {
            case .cainiao: return "菜鸟出库码"
            case .taobao: return "淘宝取件页"
            }
        }

        var entry: IdentityEntry {
            switch self {
            case .cainiao: return .cainiao
            case .taobao: return .taobao
            }
        }
    }

    @Environment(\.colorScheme) private var colorScheme
    let onClose: @MainActor () -> Void
    let onRecheckNative: (@MainActor () -> Void)?

    @State private var selectedTab: PageTab = .cainiao
    @State private var browser = PickupIdentityBrowser(entry: .cainiao)
    @State private var resetToken = 0
    @State private var appNotice: String?

    private var session: PickupWebSession {
        PickupWebSession.session(for: .cainiao) ?? PickupWebSession(platforms: "淘宝和菜鸟", dataStore: .nonPersistent())
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                Picker("官方入口", selection: $selectedTab) {
                    ForEach(PageTab.allCases) { tab in
                        Text(tab.label).tag(tab)
                    }
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)
                .padding(.vertical, 8)

                if browser.blocked {
                    NishiBanner(text: "已留在泥石。需要打开官方 App 时，请点下方「其他方式」。", tint: NishiTheme.inkSecondary)
                        .padding(.horizontal, 12)
                        .padding(.bottom, 6)
                } else if selectedTab == .taobao {
                    Text("在取件页找「手机号管理」，按提示核对本人收件号。")
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 16)
                        .padding(.bottom, 6)
                }

                if let appNotice {
                    NishiBanner(text: appNotice, tint: NishiTheme.inkSecondary)
                        .padding(.horizontal, 12)
                        .padding(.bottom, 6)
                }

                ZStack {
                    if !session.isClearing {
                        PickupIdentityWebView(
                            browser: browser,
                            session: session,
                            dark: colorScheme == .dark,
                            visible: true,
                            showsContent: !browser.showsPlaceholder && browser.error == nil
                        )
                        .id("\(selectedTab.rawValue)-\(session.revision)-\(resetToken)")
                    }

                    if session.isClearing || browser.showsPlaceholder {
                        VStack(spacing: 14) {
                            ProgressView().controlSize(.large)
                            Text(session.isClearing ? "正在清除网页登录…" : selectedTab.entry.loadingMessage)
                                .font(.headline)
                                .foregroundStyle(NishiTheme.inkPrimary)
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(NishiTheme.cardBackground)
                    }

                    if let problem = browser.error {
                        VStack(spacing: 14) {
                            Text(problem)
                                .font(.subheadline)
                                .foregroundStyle(NishiTheme.inkPrimary)
                                .multilineTextAlignment(.center)
                            Button("重新打开网页") {
                                recreateBrowser(for: selectedTab)
                            }
                            .buttonStyle(.borderedProminent)
                        }
                        .padding(24)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(NishiTheme.cardBackground)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)

                Divider()
                HStack {
                    Menu("其他方式") {
                        Button("清除网页登录并重试", role: .destructive) {
                            Task { @MainActor in
                                await session.clearLogin()
                                recreateBrowser(for: selectedTab)
                            }
                        }
                        Button("打开菜鸟 App") {
                            launchApp(destinationID: "cainiao-code")
                        }
                        Button("打开手机淘宝") {
                            launchApp(destinationID: "taobao-code")
                        }
                    }
                    .font(.subheadline.weight(.medium))

                    Spacer()

                    if let onRecheckNative {
                        Button("返回并查码", action: onRecheckNative)
                            .buttonStyle(.borderedProminent)
                    } else {
                        Button("返回泥石", action: onClose)
                            .buttonStyle(.bordered)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .background(NishiTheme.cardBackground)
            }
            .navigationTitle("取件官方网页")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("关闭", action: onClose)
                }
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button {
                        browser.reload()
                    } label: {
                        Image(systemName: "arrow.clockwise")
                    }
                    .accessibilityLabel("刷新官方网页")
                }
            }
        }
        .onChange(of: selectedTab) { _, next in
            recreateBrowser(for: next)
        }
        .onDisappear {
            browser.stop()
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("pickup.stationWeb")
    }

    private func recreateBrowser(for tab: PageTab) {
        browser.stop()
        browser = PickupIdentityBrowser(entry: tab.entry)
        resetToken &+= 1
    }

    private func launchApp(destinationID: String) {
        guard let dest = PickupDestination.latest.first(where: { $0.id == destinationID }) else { return }
        Task { @MainActor in
            let res = await PickupLaunch.launch(
                dest,
                canOpen: { UIApplication.shared.canOpenURL($0) },
                open: { await UIApplication.shared.open($0, options: [:]) }
            )
            appNotice = res.notice
        }
    }
}
