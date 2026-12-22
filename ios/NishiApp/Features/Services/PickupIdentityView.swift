import SwiftUI
import UIKit

@MainActor
struct PickupIdentityView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.scenePhase) private var scenePhase

    @State private var showChoice = false
    @State private var pool = PickupIdentityBrowserPool()
    @State private var codeController = PickupIdentityCodeController.makeDemoController()
    @State private var brightness = PickupScreenBrightness()
    @State private var bright = false
    @State private var preferredBarcode = true
    @State private var showFullscreenCode = false
    @State private var openingApp = false
    @State private var appNotice: String?
    @State private var selectionToken: UInt64 = 0
    @State private var sessionToClear: PickupWebSession?

    private var model: PickupIdentityModel { env.pickupIdentity }

    private var session: PickupWebSession? {
        usesDemoIdentity ? nil : PickupWebSession.session(for: model.selected)
    }

    private var usesDemoIdentity: Bool {
        env.isDemoMode && !PickupIdentityLaunch.liveIdentity
    }

    private var sessionSyncKey: String {
        let taobao = PickupWebSession.session(for: .cainiao)
        let pdd = PickupWebSession.session(for: .pdd)
        return "\(taobao?.revision ?? 0)-\(taobao?.isClearing ?? false)-\(pdd?.revision ?? 0)-\(pdd?.isClearing ?? false)"
    }

    private var currentDemoFormat: IdentityCodeFormat {
        codeController.code?.resolvedFormat(preferredBarcode: preferredBarcode) ?? .qr
    }

    private var canToggleDemoFormat: Bool {
        usesDemoIdentity && (codeController.code?.supportsBarcode == true)
    }

    private var currentIsRefreshing: Bool {
        if usesDemoIdentity {
            return codeController.isLoading
        }
        return pool.browser(for: model.selected)?.showsPlaceholder == true
    }

    private var showsActionBar: Bool {
        usesDemoIdentity || model.selected.officialPage != nil
    }

    private var shouldBoostBrightness: Bool {
        guard scenePhase == .active, !showChoice, sessionToClear == nil else { return false }
        guard bright || showFullscreenCode else { return false }
        if usesDemoIdentity {
            return codeController.code != nil
        }
        return model.selected.officialPage != nil && session?.isClearing != true
    }

    var body: some View {
        GeometryReader { proxy in
            let viewportWidth = proxy.size.width > 0 ? proxy.size.width : 390
            let viewportHeight = proxy.size.height > 0 ? proxy.size.height : 640
            let availableWidth = max(viewportWidth - 32, 240)
            let fontScale = Self.fontScale(for: dynamicTypeSize)
            let visibleEntries = model.visibleEntries
            let columns = PickupIdentityLayout.pickerColumns(
                entryCount: visibleEntries.count,
                availableWidth: availableWidth,
                fontScale: fontScale
            )
            let pickerRows = PickupIdentityLayout.pickerRows(entryCount: visibleEntries.count, columns: columns)
            let cardHeight = PickupIdentityLayout.cardHeight(
                viewportHeight: viewportHeight,
                pickerRows: pickerRows,
                fontScale: fontScale
            )
            let compactHeader = PickupIdentityLayout.usesCompactHeader(
                availableWidth: availableWidth,
                fontScale: fontScale
            )
            let compactActions = PickupIdentityLayout.usesCompactActions(
                availableWidth: availableWidth,
                fontScale: fontScale
            )

            ScrollView(.vertical, showsIndicators: false) {
                VStack(alignment: .leading, spacing: 12) {
                    header(compact: compactHeader)
                    if visibleEntries.count > 1 {
                        platformTiles(entries: visibleEntries, columns: columns)
                    }
                    identityCard(height: cardHeight, availableWidth: availableWidth)
                    if showsActionBar {
                        PickupIdentityActionBar(
                            compact: compactActions,
                            secondaryLabel: secondaryActionLabel,
                            secondaryIdentifier: canToggleDemoFormat
                                ? "pickup.identity.toggleFormat"
                                : "pickup.identity.brightness",
                            onSecondary: handleSecondaryAction,
                            refreshLabel: model.selected == .cainiao ? "刷新出库码" : "刷新身份码",
                            refreshing: currentIsRefreshing,
                            refreshDisabled: session?.isClearing == true || currentIsRefreshing,
                            onRefresh: refreshCurrent,
                            trailingLabel: trailingActionLabel,
                            trailingIdentifier: usesDemoIdentity
                                ? "pickup.identity.fullscreen"
                                : "pickup.identity.openApp",
                            trailingDisabled: usesDemoIdentity ? (codeController.code == nil) : openingApp,
                            onTrailing: handleTrailingAction
                        )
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
                .frame(maxWidth: .infinity, alignment: .top)
            }
        }
        .background(NishiTheme.canvasBackground)
        .sheet(isPresented: $showChoice) {
            IdentityChoiceSheet(model: model, isDemoMode: env.isDemoMode)
        }
        .fullScreenCover(isPresented: $showFullscreenCode) {
            if let code = codeController.code {
                PickupFullscreenCodeView(
                    title: model.selected.title,
                    code: code,
                    format: currentDemoFormat,
                    onDismiss: { showFullscreenCode = false }
                )
            }
        }
        .alert(item: $sessionToClear) { account in
            Alert(
                title: Text("切换\(account.platforms)账号？"),
                message: Text("将清除泥石内\(account.platforms)的网页登录并重新打开取件页。其他平台和官方 App 的登录不受影响。"),
                primaryButton: .destructive(Text("清除并重新登录")) {
                    bright = false
                    Task { await account.clearLogin() }
                },
                secondaryButton: .cancel(Text("取消"))
            )
        }
        .onAppear {
            syncAllState()
        }
        .onDisappear {
            bright = false
            showFullscreenCode = false
            brightness.restore()
            pool.releaseAll()
            codeController.deactivate()
            PickupBarcodeCache.shared.clear()
        }
        .onChange(of: model.selected) { _, next in
            selectionToken &+= 1
            appNotice = nil
            openingApp = false
            bright = false
            showFullscreenCode = false
            syncPool()
            if usesDemoIdentity {
                codeController.select(next)
            }
        }
        .onChange(of: model.choice.enabled) { _, enabled in
            syncPool()
            for entry in IdentityEntry.allCases where !enabled.contains(entry) {
                codeController.evict(entry)
            }
        }
        .onChange(of: usesDemoIdentity) { _, _ in
            selectionToken &+= 1
            appNotice = nil
            bright = false
            showFullscreenCode = false
            syncAllState()
        }
        .onChange(of: sessionSyncKey) { _, _ in
            if session?.isClearing == true {
                bright = false
            }
            syncPool()
        }
        .onChange(of: scenePhase) { _, phase in
            if phase != .active {
                bright = false
                showFullscreenCode = false
                brightness.restore()
            }
            syncPool()
        }
        .onChange(of: colorScheme) { _, _ in
            syncPool()
        }
        .onChange(of: shouldBoostBrightness) { _, boosted in
            brightness.setBoosted(boosted)
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("pickup.identity")
    }

    private var secondaryActionLabel: String {
        if canToggleDemoFormat {
            return currentDemoFormat == .barcode ? "显示二维码" : "显示条形码"
        }
        return bright ? "恢复亮度" : "调亮屏幕"
    }

    private var trailingActionLabel: String? {
        if usesDemoIdentity {
            return "放大"
        }
        guard model.selected.officialAppDestinationID != nil else { return nil }
        return "打开\(model.selected.label)"
    }

    @ViewBuilder
    private func header(compact: Bool) -> some View {
        let heading = Text(compact ? "取件平台" : "选择取件平台")
            .font(.footnote)
            .foregroundStyle(NishiTheme.inkSecondary)
            .lineLimit(1)
        let controls = HStack(spacing: 12) {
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

        if dynamicTypeSize.isAccessibilitySize {
            VStack(alignment: .leading, spacing: 6) {
                heading
                controls
            }
        } else {
            HStack(alignment: .center, spacing: 8) {
                heading
                Spacer(minLength: 8)
                controls
            }
        }
    }

    private func platformTiles(entries: [IdentityEntry], columns: Int) -> some View {
        LazyVGrid(
            columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: max(columns, 1)),
            spacing: 8
        ) {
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
                            .lineLimit(1)
                        Text(tileStatus(entry, selected: selected))
                            .font(.caption2)
                            .foregroundStyle(selected ? NishiTheme.accentBlue : NishiTheme.inkSecondary)
                            .lineLimit(1)
                    }
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .padding(.vertical, 8)
                    .padding(.horizontal, 4)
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

    private func identityCard(height: CGFloat, availableWidth: CGFloat) -> some View {
        let entry = model.selected
        let cardSurface = colorScheme == .dark ? Color(red: 39 / 255, green: 41 / 255, blue: 49 / 255) : Color.white
        return ZStack {
            // Keep visited live WebViews alive inside the same container while hidden so switching back is instant.
            if !usesDemoIdentity {
                ForEach(pool.orderedSlots) { slot in
                    if let slotSession = PickupWebSession.session(for: slot.entry) {
                        let isVisible = model.selected == slot.entry && !slotSession.isClearing
                        retainedWebCard(slot: slot, session: slotSession, isVisible: isVisible)
                            .opacity(isVisible ? 1 : 0)
                            .allowsHitTesting(isVisible)
                            .accessibilityHidden(!isVisible)
                            .zIndex(isVisible ? 1 : 0)
                    }
                }
            }

            if usesDemoIdentity {
                demoCard(entry, availableWidth: availableWidth, cardSurface: cardSurface)
                    .zIndex(2)
            } else if entry == .sf {
                unavailableCard(
                    title: entry.title,
                    message: "顺丰身份码目前只能在顺丰速运 App 或微信小程序里出示。泥石 iOS 还没有顺丰登录，也无法嵌入官方身份码页。"
                )
                .zIndex(2)
            } else if session?.isClearing == true {
                loadingContent("正在清除网页登录")
                    .zIndex(2)
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: height)
        .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
        .nishiCard(cornerRadius: 20)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("pickup.identity.card")
    }

    @ViewBuilder
    private func demoCard(_ entry: IdentityEntry, availableWidth: CGFloat, cardSurface: Color) -> some View {
        if let code = codeController.code {
            let format = code.resolvedFormat(preferredBarcode: preferredBarcode)
            let codeWidth = max(availableWidth - 40, 180)
            let cardInk = colorScheme == .dark
                ? Color(red: 242 / 255, green: 245 / 255, blue: 250 / 255)
                : Color(red: 26 / 255, green: 27 / 255, blue: 35 / 255)
            let pillInk = colorScheme == .dark
                ? Color(red: 184 / 255, green: 210 / 255, blue: 251 / 255)
                : Color(red: 0 / 255, green: 95 / 255, blue: 184 / 255)
            let pillFill = colorScheme == .dark
                ? Color(red: 57 / 255, green: 63 / 255, blue: 77 / 255)
                : Color(red: 234 / 255, green: 243 / 255, blue: 255 / 255)
            let hintInk = colorScheme == .dark
                ? Color(red: 166 / 255, green: 176 / 255, blue: 194 / 255)
                : Color(red: 100 / 255, green: 107 / 255, blue: 120 / 255)

            VStack(spacing: 10) {
                HStack(alignment: .center, spacing: 8) {
                    Text(entry.title)
                        .font(.headline.weight(.semibold))
                        .foregroundStyle(cardInk)
                        .lineLimit(1)
                    Spacer(minLength: 8)
                    if codeController.remainingSeconds > 0 {
                        Text("\(codeController.remainingSeconds)s")
                            .font(.caption.weight(.semibold))
                            .monospacedDigit()
                            .foregroundStyle(pillInk)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 4)
                            .background(pillFill, in: Capsule())
                    }
                }

                Spacer(minLength: 4)

                Button {
                    showFullscreenCode = true
                } label: {
                    PickupBarcodeView(
                        content: code.content,
                        format: format,
                        targetWidth: codeWidth,
                        barHeight: 104,
                        qrSide: 148
                    )
                }
                .buttonStyle(.plain)
                .accessibilityLabel(format == .barcode ? "\(entry.title)条形码" : "\(entry.title)二维码")
                .accessibilityHint("点按放大显示")

                Spacer(minLength: 4)

                Text(code.content)
                    .font(.subheadline.monospaced().weight(.semibold))
                    .foregroundStyle(cardInk)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)

                Text(format == .barcode ? "点按条码放大 · 离线演示样例，不能用于取件。" : "点按二维码放大 · 离线演示样例，不能用于取件。")
                    .font(.caption)
                    .foregroundStyle(hintInk)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 16)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(cardSurface)
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("pickup.identity.demo")
        } else {
            loadingContent(entry.loadingMessage)
                .padding(.horizontal, 22)
                .padding(.vertical, 24)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .accessibilityIdentifier("pickup.identity.loading")
        }
    }

    private func retainedWebCard(
        slot: PickupIdentityBrowserPool.Slot,
        session: PickupWebSession,
        isVisible: Bool
    ) -> some View {
        let browser = slot.browser
        let showPlaceholder = isVisible && browser.showsPlaceholder
        let showError = isVisible && browser.error != nil
        let showsContent = isVisible && !showPlaceholder && !showError
        return ZStack {
            PickupIdentityWebView(
                browser: browser,
                session: session,
                dark: colorScheme == .dark,
                visible: isVisible,
                showsContent: showsContent
            )
            .opacity(showsContent ? 1 : 0)
            .allowsHitTesting(showsContent)
            .accessibilityHidden(!showsContent)

            if showPlaceholder {
                loadingContent(slot.entry.loadingMessage)
                    .padding(.horizontal, 22)
                    .padding(.vertical, 24)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(NishiTheme.cardBackground)
                    .accessibilityIdentifier("pickup.identity.loading")
            }

            if showError, let problem = browser.error {
                VStack(spacing: 12) {
                    Text(problem)
                        .font(.subheadline)
                        .foregroundStyle(NishiTheme.inkPrimary)
                        .multilineTextAlignment(.center)
                    Button("重新加载") {
                        pool.retry(slot.entry, session: session, dark: colorScheme == .dark)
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
        VStack(spacing: 14) {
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
        .padding(.vertical, 24)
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

    private func tileStatus(_ entry: IdentityEntry, selected: Bool) -> String {
        if usesDemoIdentity {
            if selected { return "演示" }
            return codeController.cachedCode(for: entry) != nil ? "已备好" : "可切换"
        }
        if entry == .cainiao, pool.hasRetainedSlot(for: .cainiao) {
            return pool.browser(for: .cainiao)?.cardPhase == .ready ? "页内出码" : "网页出码"
        }
        return entry.subtitleWhenIdle
    }

    private func syncAllState() {
        syncPool()
        if usesDemoIdentity {
            codeController.activate(entry: model.selected, accountEpoch: UInt64(bitPattern: Int64(env.sessionEpoch)))
        } else {
            codeController.deactivate()
        }
        brightness.setBoosted(shouldBoostBrightness)
    }

    private func syncPool() {
        pool.sync(
            selected: model.selected,
            enabled: model.choice.normalized().enabled,
            usesDemo: usesDemoIdentity,
            hostActive: scenePhase == .active,
            dark: colorScheme == .dark,
            sessionFor: { PickupWebSession.session(for: $0) }
        )
    }

    private func handleSecondaryAction() {
        NishiHaptics.selection()
        if canToggleDemoFormat {
            preferredBarcode.toggle()
        } else {
            bright.toggle()
        }
    }

    private func handleTrailingAction() {
        NishiHaptics.selection()
        if usesDemoIdentity {
            if codeController.code != nil {
                showFullscreenCode = true
            }
        } else {
            openOfficialApp()
        }
    }

    private func refreshCurrent() {
        NishiHaptics.selection()
        if usesDemoIdentity {
            codeController.refresh()
            return
        }
        let target = model.selected
        if let browser = pool.browser(for: target) {
            browser.reload()
        } else {
            pool.retry(target, session: PickupWebSession.session(for: target), dark: colorScheme == .dark)
        }
    }

    private func openOfficialApp() {
        let targetEntry = model.selected
        let token = selectionToken
        guard let id = targetEntry.officialAppDestinationID,
              let destination = PickupDestination.latest.first(where: { $0.id == id }) else { return }
        openingApp = true
        Task { @MainActor in
            defer {
                if self.selectionToken == token {
                    self.openingApp = false
                }
            }
            let result = await PickupLaunch.launch(
                destination,
                canOpen: { UIApplication.shared.canOpenURL($0) },
                open: { await UIApplication.shared.open($0, options: [:]) }
            )
            // Never let a stale app-launch notice overwrite a newly selected platform.
            guard self.selectionToken == token, self.model.selected == targetEntry else { return }
            self.appNotice = result.notice
        }
    }

    private static func fontScale(for size: DynamicTypeSize) -> CGFloat {
        switch size {
        case .xSmall: return 0.85
        case .small: return 0.9
        case .medium: return 0.95
        case .large: return 1.0
        case .xLarge: return 1.1
        case .xxLarge: return 1.2
        case .xxxLarge: return 1.35
        case .accessibility1: return 1.5
        case .accessibility2: return 1.65
        case .accessibility3: return 1.8
        case .accessibility4: return 1.9
        case .accessibility5: return 2.0
        @unknown default: return 1.0
        }
    }
}

/// Shared bottom action bar reused across platforms so switching never tears down buttons or jumps layout.
private struct PickupIdentityActionBar: View {
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    let compact: Bool
    let secondaryLabel: String
    let secondaryIdentifier: String
    let onSecondary: @MainActor () -> Void
    let refreshLabel: String
    let refreshing: Bool
    let refreshDisabled: Bool
    let onRefresh: @MainActor () -> Void
    let trailingLabel: String?
    let trailingIdentifier: String
    let trailingDisabled: Bool
    let onTrailing: @MainActor () -> Void

    var body: some View {
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(spacing: 8))
            : AnyLayout(HStackLayout(spacing: 8))

        layout {
            Button(action: onSecondary) {
                Text(secondaryLabel)
                    .font(.subheadline.weight(.medium))
                    .lineLimit(1)
                    .minimumScaleFactor(0.85)
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.bordered)
            .accessibilityIdentifier(secondaryIdentifier)

            Button(action: onRefresh) {
                HStack(spacing: 5) {
                    if refreshing {
                        ProgressView()
                            .controlSize(.small)
                    } else {
                        Image(systemName: "arrow.clockwise")
                            .font(.subheadline.weight(.semibold))
                    }
                    Text(compact ? "刷新" : refreshLabel)
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(1)
                        .minimumScaleFactor(0.85)
                }
                .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.borderedProminent)
            .disabled(refreshDisabled)
            .accessibilityIdentifier("pickup.identity.refresh")

            if let trailingLabel {
                Button(action: onTrailing) {
                    Text(trailingLabel)
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(1)
                        .minimumScaleFactor(0.85)
                        .padding(.horizontal, 6)
                        .frame(maxWidth: dynamicTypeSize.isAccessibilitySize ? .infinity : nil, minHeight: 44)
                }
                .buttonStyle(.bordered)
                .disabled(trailingDisabled)
                .accessibilityIdentifier(trailingIdentifier)
            }
        }
    }
}

private struct PickupFullscreenCodeView: View {
    let title: String
    let code: PickupIdentityCode
    let format: IdentityCodeFormat
    let onDismiss: @MainActor () -> Void

    var body: some View {
        GeometryReader { proxy in
            let availableWidth = max(proxy.size.width - 40, 220)
            let qrSide = min(availableWidth, max(proxy.size.height * 0.45, 220))
            ZStack(alignment: .topTrailing) {
                Color.white.ignoresSafeArea()
                VStack(spacing: 18) {
                    Text(title)
                        .font(.title3.weight(.bold))
                        .foregroundStyle(Color(red: 26 / 255, green: 27 / 255, blue: 35 / 255))
                    PickupBarcodeView(
                        content: code.content,
                        format: format,
                        targetWidth: availableWidth,
                        barHeight: 148,
                        qrSide: qrSide
                    )
                    Text(code.content)
                        .font(.title3.monospaced().weight(.bold))
                        .foregroundStyle(Color(red: 26 / 255, green: 27 / 255, blue: 35 / 255))
                        .multilineTextAlignment(.center)
                        .lineLimit(2)
                    Text("轻点屏幕关闭 · 离线演示样例，不能用于取件")
                        .font(.caption)
                        .foregroundStyle(Color(red: 100 / 255, green: 107 / 255, blue: 120 / 255))
                }
                .padding(24)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .contentShape(Rectangle())
                .onTapGesture(perform: onDismiss)

                Button {
                    onDismiss()
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .font(.title2)
                        .foregroundStyle(Color(red: 100 / 255, green: 107 / 255, blue: 120 / 255))
                        .padding(16)
                }
                .accessibilityLabel("关闭放大视图")
            }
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
