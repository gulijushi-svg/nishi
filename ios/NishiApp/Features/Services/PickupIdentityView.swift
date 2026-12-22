import NishiCore
import SwiftUI
import UIKit

@MainActor
struct PickupIdentityView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.scenePhase) private var scenePhase

    var requestOpenCainiaoToken: Int = 0
    var onOpenAccounts: (@MainActor (PickupPlatform) -> Void)? = nil
    var onUseNotification: (@MainActor () -> Void)? = nil

    @State private var showChoice = false
    @State private var showStationWeb = false
    @State private var pool = PickupIdentityBrowserPool()
    @State private var codeController = PickupIdentityCodeController.makeDemoController()
    @State private var liveVM: PickupIdentityViewModel?
    @State private var brightness = PickupScreenBrightness()
    @State private var bright = false
    @State private var preferredBarcode: Bool? = nil
    @State private var showFullscreenCode = false
    @State private var openingApp = false
    @State private var appNotice: String?
    @State private var selectionToken: UInt64 = 0
    @State private var sessionToClear: PickupWebSession?

    private var model: PickupIdentityModel { env.pickupIdentity }

    private var usesDemoIdentity: Bool {
        env.isDemoMode && !PickupIdentityLaunch.liveIdentity
    }

    private var liveState: IdentityCodeUiState? {
        liveVM?.state
    }

    private var showInlineCainiao: Bool {
        guard !usesDemoIdentity, let liveVM else { return false }
        let s = liveVM.state
        guard s.entry == .cainiao,
              s.loggedIn,
              s.code == nil,
              let owner = s.inlineCainiaoOwner,
              owner == liveVM.stationAccount,
              liveVM.loginStates[.taobao]?.needRelogin != true,
              model.choice.normalized().enabled.contains(.cainiao) else {
            return false
        }
        return true
    }

    private var activeInlineSession: PickupWebSession? {
        guard showInlineCainiao else { return nil }
        return PickupWebSession.session(for: .cainiao)
    }

    private var sessionSyncKey: String {
        let taobao = PickupWebSession.session(for: .cainiao)
        let pdd = PickupWebSession.session(for: .pdd)
        return "\(taobao?.revision ?? 0)-\(taobao?.isClearing ?? false)-\(pdd?.revision ?? 0)-\(pdd?.isClearing ?? false)"
    }

    private var activeNativeCode: IdentityCode? {
        guard !usesDemoIdentity else { return nil }
        return liveState?.code
    }

    private var activeDisplayFormat: IdentityCodeFormat {
        if usesDemoIdentity {
            return codeController.code?.resolvedFormat(preferredBarcode: preferredBarcode ?? true) ?? .qr
        }
        guard let code = activeNativeCode else { return .qr }
        return resolveDisplayCodeType(code, preferredBarcode: preferredBarcode) == .barcode ? .barcode : .qr
    }

    private var canToggleFormat: Bool {
        if usesDemoIdentity {
            return codeController.code?.supportsBarcode == true
        }
        guard let code = activeNativeCode else { return false }
        return canToggleBarcodeFormat(code)
    }

    private var currentIsRefreshing: Bool {
        if usesDemoIdentity {
            return codeController.isLoading
        }
        if showInlineCainiao {
            return pool.browser(for: .cainiao)?.showsPlaceholder == true
        }
        return liveState?.loading == true
    }

    private var showsActionBar: Bool {
        if usesDemoIdentity { return true }
        if activeNativeCode != nil { return true }
        if showInlineCainiao { return true }
        return false
    }

    private var shouldBoostBrightness: Bool {
        guard scenePhase == .active, !showChoice, !showStationWeb, sessionToClear == nil else { return false }
        guard bright || showFullscreenCode else { return false }
        if usesDemoIdentity {
            return codeController.code != nil
        }
        if activeNativeCode != nil { return true }
        return showInlineCainiao && activeInlineSession?.isClearing != true
    }

    var body: some View {
        applyEnvironmentObservers(
            to: applySelectionObservers(
                to: applyPresentations(to: identityContent)
            )
        )
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("pickup.identity")
    }

    private var identityContent: some View {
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
                    actionSection(compact: compactActions)
                    footerSection
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .padding(.bottom, 16)
                .frame(maxWidth: .infinity, alignment: .top)
            }
        }
        .background(NishiTheme.canvasBackground)
    }

    private func applyPresentations<Content: View>(to content: Content) -> some View {
        content
            .sheet(isPresented: $showChoice) {
                IdentityChoiceSheet(model: model, isDemoMode: env.isDemoMode)
            }
            .sheet(isPresented: $showStationWeb) {
                stationWebSheetContent
            }
            .fullScreenCover(isPresented: $showFullscreenCode) {
                fullscreenOverlay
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
    }

    private var stationWebSheetContent: some View {
        let canRecheck = !usesDemoIdentity
            && liveVM?.loginStates[.taobao]?.loggedIn == true
            && liveVM?.loginStates[.taobao]?.needRelogin != true
        let recheck: (@MainActor () -> Void)? = canRecheck ? { @MainActor in
            showStationWeb = false
            liveVM?.returnFromStationWeb()
        } : nil
        return PickupStationWebSheet(
            onClose: { showStationWeb = false },
            onRecheckNative: recheck
        )
    }

    private func applySelectionObservers<Content: View>(to content: Content) -> some View {
        content
            .onAppear {
                syncAllState()
            }
            .onDisappear {
                bright = false
                showFullscreenCode = false
                brightness.restore()
                pool.releaseAll()
                codeController.deactivate()
                liveVM?.deactivate()
                PickupBarcodeCache.shared.clear()
            }
            .onChange(of: model.selected) { _, next in
                selectionToken &+= 1
                appNotice = nil
                openingApp = false
                bright = false
                preferredBarcode = nil
                showFullscreenCode = false
                if usesDemoIdentity {
                    codeController.select(next)
                } else {
                    liveVM?.select(next)
                }
                syncPool()
            }
            .onChange(of: model.choice.enabled) { _, enabled in
                for entry in IdentityEntry.allCases where !enabled.contains(entry) {
                    codeController.evict(entry)
                }
                liveVM?.syncEnabledEntries()
                syncPool()
            }
            .onChange(of: usesDemoIdentity) { _, _ in
                selectionToken &+= 1
                appNotice = nil
                bright = false
                preferredBarcode = nil
                showFullscreenCode = false
                syncAllState()
            }
            .onChange(of: env.sessionEpoch) { _, _ in
                liveVM?.deactivate()
                liveVM = nil
                syncAllState()
            }
    }

    private func applyEnvironmentObservers<Content: View>(to content: Content) -> some View {
        content
            .onChange(of: requestOpenCainiaoToken) { _, _ in
                if !usesDemoIdentity {
                    liveVM?.openCainiao()
                }
            }
            .onChange(of: liveState?.inlineCainiaoOwner) { _, _ in
                syncPool()
            }
            .onChange(of: liveState?.offerStationWeb) { _, offer in
                if offer == true, liveVM?.consumeStationWeb() == true, !showInlineCainiao {
                    showStationWeb = true
                }
            }
            .onChange(of: liveState?.refreshNoticeId) { _, noticeId in
                if let noticeId, noticeId > 0, liveState?.code != nil, let msg = liveState?.error, !msg.isEmpty {
                    appNotice = msg
                }
            }
            .onChange(of: sessionSyncKey) { _, _ in
                if activeInlineSession?.isClearing == true {
                    bright = false
                }
                syncPool()
            }
            .onChange(of: scenePhase) { _, phase in
                if phase != .active {
                    bright = false
                    showFullscreenCode = false
                    brightness.restore()
                    if !usesDemoIdentity {
                        liveVM?.deactivate()
                    }
                } else if !usesDemoIdentity {
                    liveVM?.activate(useInlineCainiao: true)
                }
                syncPool()
            }
            .onChange(of: colorScheme) { _, _ in
                syncPool()
            }
            .onChange(of: shouldBoostBrightness) { _, boosted in
                brightness.setBoosted(boosted)
            }
    }

    @ViewBuilder
    private var fullscreenOverlay: some View {
        if usesDemoIdentity, let code = codeController.code {
            PickupFullscreenCodeView(
                title: model.selected.title,
                content: code.content,
                format: activeDisplayFormat,
                isDemo: true,
                onDismiss: { showFullscreenCode = false }
            )
        } else if let code = activeNativeCode {
            PickupFullscreenCodeView(
                title: model.selected.title,
                content: code.content,
                format: activeDisplayFormat,
                isDemo: false,
                onDismiss: { showFullscreenCode = false }
            )
        }
    }

    private var secondaryActionLabel: String {
        if canToggleFormat {
            return activeDisplayFormat == .barcode ? "显示二维码" : "显示条形码"
        }
        return bright ? "恢复亮度" : "调亮屏幕"
    }

    @ViewBuilder
    private func actionSection(compact: Bool) -> some View {
        if showsActionBar {
            PickupIdentityActionBar(
                compact: compact,
                secondaryLabel: secondaryActionLabel,
                secondaryIdentifier: canToggleFormat
                    ? "pickup.identity.toggleFormat"
                    : "pickup.identity.brightness",
                onSecondary: handleSecondaryAction,
                refreshLabel: model.selected == .cainiao ? "刷新出库码" : "刷新身份码",
                refreshing: currentIsRefreshing,
                refreshDisabled: activeInlineSession?.isClearing == true || currentIsRefreshing,
                onRefresh: refreshCurrent,
                trailingLabel: showInlineCainiao ? nil : "放大",
                trailingIdentifier: "pickup.identity.fullscreen",
                trailingDisabled: usesDemoIdentity ? (codeController.code == nil) : (activeNativeCode == nil),
                onTrailing: handleTrailingAction,
                showsInlineMenu: showInlineCainiao,
                canClearInlineSession: activeInlineSession != nil,
                onRecheckNative: { liveVM?.returnFromStationWeb() },
                onOpenFullWeb: { showStationWeb = true },
                onClearInlineSession: {
                    if let session = activeInlineSession {
                        sessionToClear = session
                    }
                },
                onOpenCainiaoApp: { openOfficialApp(destinationID: "cainiao-code") },
                onUseNotification: onUseNotification
            )
        } else if !usesDemoIdentity, let s = liveState, s.loggedIn, !s.loading {
            Button {
                liveVM?.refresh()
            } label: {
                Label(s.needsActivation ? "重新查询" : "重新获取", systemImage: "arrow.clockwise")
                    .font(.subheadline.weight(.semibold))
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.borderedProminent)
            .accessibilityIdentifier("pickup.identity.refresh")
        }
    }

    @ViewBuilder
    private var footerSection: some View {
        if let appNotice {
            NishiBanner(text: appNotice, tint: NishiTheme.inkSecondary)
        }
        if !usesDemoIdentity, let s = liveState, !s.needsActivation, s.code != nil, let err = s.error, !err.isEmpty {
            Text(err)
                .font(.caption)
                .foregroundStyle(NishiTheme.signalRed)
                .frame(maxWidth: .infinity, alignment: .center)
        }
        if usesDemoIdentity || activeNativeCode != nil || showInlineCainiao {
            Label("仅供本人取件，请勿转发", systemImage: "checkmark.shield")
                .font(.caption)
                .foregroundStyle(NishiTheme.inkTertiary)
                .frame(maxWidth: .infinity, alignment: .center)
        }
        if !usesDemoIdentity && model.selected == .cainiao && !showInlineCainiao && activeNativeCode != nil {
            Button("在泥石内打开菜鸟网页") {
                showStationWeb = true
            }
            .font(.caption.weight(.medium))
            .frame(maxWidth: .infinity, alignment: .center)
        }
    }

    @ViewBuilder
    private func header(compact: Bool) -> some View {
        let heading = Text(compact ? "取件平台" : "选择取件平台")
            .font(.footnote)
            .foregroundStyle(NishiTheme.inkSecondary)
            .lineLimit(1)
        let controls = HStack(spacing: 12) {
            Button("显示平台") { showChoice = true }
                .font(.subheadline.weight(.semibold))
                .accessibilityIdentifier("pickup.identity.display")
            if let onOpenAccounts {
                Button("管理账号") { onOpenAccounts(model.selected.platform) }
                    .font(.subheadline.weight(.semibold))
                    .accessibilityIdentifier("pickup.identity.manageAccounts")
            }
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
                            .foregroundStyle(tileStatusColor(entry, selected: selected))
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
        let cardSurface = colorScheme == .dark
            ? Color(red: 39 / 255, green: 41 / 255, blue: 49 / 255)
            : Color.white
        return ZStack {
            // Retain visited inline Cainiao WebView cleanly for up to 60s across switches.
            if !usesDemoIdentity {
                ForEach(pool.orderedSlots) { slot in
                    if let slotSession = PickupWebSession.session(for: slot.entry) {
                        let isVisible = showInlineCainiao && slot.entry == .cainiao && !slotSession.isClearing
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
            } else if showInlineCainiao && activeInlineSession?.isClearing == true {
                loadingContent("正在清除网页登录")
                    .zIndex(2)
            } else if !showInlineCainiao {
                if let code = activeNativeCode {
                    nativeCodeCard(
                        entry: entry,
                        content: code.content,
                        countdownLabel: formatIdentityCountdown(liveState?.seconds),
                        format: activeDisplayFormat,
                        isDemo: false,
                        availableWidth: availableWidth,
                        cardSurface: cardSurface
                    )
                    .zIndex(2)
                } else {
                    livePlaceholderCard(entry: entry)
                        .zIndex(2)
                }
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
            let format = code.resolvedFormat(preferredBarcode: preferredBarcode ?? true)
            let countdown = codeController.remainingSeconds > 0 ? "\(codeController.remainingSeconds)s" : ""
            nativeCodeCard(
                entry: entry,
                content: code.content,
                countdownLabel: countdown,
                format: format,
                isDemo: true,
                availableWidth: availableWidth,
                cardSurface: cardSurface
            )
            .accessibilityIdentifier("pickup.identity.demo")
        } else {
            loadingContent(entry.loadingMessage)
                .padding(.horizontal, 22)
                .padding(.vertical, 24)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .accessibilityIdentifier("pickup.identity.loading")
        }
    }

    private func nativeCodeCard(
        entry: IdentityEntry,
        content: String,
        countdownLabel: String,
        format: IdentityCodeFormat,
        isDemo: Bool,
        availableWidth: CGFloat,
        cardSurface: Color
    ) -> some View {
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

        return VStack(spacing: 10) {
            HStack(alignment: .center, spacing: 8) {
                Text(entry.title)
                    .font(.headline.weight(.semibold))
                    .foregroundStyle(cardInk)
                    .lineLimit(1)
                Spacer(minLength: 8)
                if !countdownLabel.isEmpty {
                    Text(countdownLabel)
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
                    content: content,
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

            Text(content)
                .font(.subheadline.monospaced().weight(.semibold))
                .foregroundStyle(cardInk)
                .multilineTextAlignment(.center)
                .lineLimit(2)

            if isDemo {
                Text(format == .barcode ? "点按条码放大 · 离线演示样例，不能用于取件。" : "点按二维码放大 · 离线演示样例，不能用于取件。")
                    .font(.caption)
                    .foregroundStyle(hintInk)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
            } else {
                Text(format == .barcode ? "点按条码放大" : "点按二维码放大")
                    .font(.caption)
                    .foregroundStyle(hintInk)
            }
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 16)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(cardSurface)
        .accessibilityElement(children: .contain)
    }

    @ViewBuilder
    private func livePlaceholderCard(entry: IdentityEntry) -> some View {
        let s = liveState ?? IdentityCodeUiState(entry: entry)
        if s.loading {
            loadingContent(entry.loadingMessage)
                .padding(.horizontal, 22)
                .padding(.vertical, 24)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .accessibilityIdentifier("pickup.identity.loading")
        } else {
            let failed = s.error != nil && !s.needsActivation
            VStack(spacing: 12) {
                Image(systemName: failed ? "exclamationmark.triangle" : (s.needsActivation ? "checkmark.shield" : "qrcode"))
                    .font(.system(size: 32, weight: .regular))
                    .foregroundStyle(NishiTheme.accentBlue)
                    .frame(width: 56, height: 56)
                    .background(NishiTheme.accentBlue.opacity(0.12), in: RoundedRectangle(cornerRadius: 16, style: .continuous))

                Text(s.title)
                    .font(.title3.weight(.bold))
                    .foregroundStyle(NishiTheme.inkPrimary)
                    .multilineTextAlignment(.center)

                Text(s.error ?? (entry == .cainiao
                    ? "登录淘宝可直接查码。也可以在泥石内打开菜鸟官方网页，按提示登录、绑定或出示出库码。"
                    : "登录后可在这里出示身份码，到站时点按放大。"))
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
                    .multilineTextAlignment(.center)

                if entry.platform == .taobao && (s.loggedIn || entry == .cainiao) {
                    if entry == .taobao {
                        Button("查看菜鸟出库码") {
                            liveVM?.openCainiao()
                        }
                        .buttonStyle(.borderedProminent)
                    }
                    if entry == .cainiao {
                        Button("在泥石内打开菜鸟网页") {
                            showStationWeb = true
                        }
                        .buttonStyle(.borderedProminent)
                    } else {
                        Button("在泥石内打开菜鸟网页") {
                            showStationWeb = true
                        }
                        .buttonStyle(.bordered)
                    }
                }

                if !s.loggedIn, let onOpenAccounts {
                    Button("登录\(entry.platform.label)") {
                        onOpenAccounts(entry.platform)
                    }
                    .buttonStyle(.borderedProminent)
                    .accessibilityIdentifier("pickup.identity.login.\(entry.platform.rawValue.lowercased())")
                }
            }
            .padding(.horizontal, 22)
            .padding(.vertical, 20)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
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
        let login = liveVM?.loginStates[entry.platform]
        if login?.needRelogin == true { return "需重登" }
        if entry == .cainiao && liveState?.inlineCainiaoOwner != nil { return "网页出码" }
        if selected, let stationLabel = liveState?.stationLabel { return stationLabel }
        if entry == .cainiao && selected && activeNativeCode != nil { return "可出示" }
        if entry == .cainiao && login?.loggedIn == true { return "查出库码" }
        if entry == .cainiao { return "可用网页" }
        if login?.loggedIn == true { return "已登录" }
        return "未登录"
    }

    private func tileStatusColor(_ entry: IdentityEntry, selected: Bool) -> Color {
        if usesDemoIdentity {
            return selected ? NishiTheme.accentBlue : NishiTheme.inkSecondary
        }
        let login = liveVM?.loginStates[entry.platform]
        if login?.needRelogin == true { return NishiTheme.signalRed }
        if selected || login?.loggedIn == true { return NishiTheme.accentBlue }
        return NishiTheme.inkSecondary
    }

    private func syncAllState() {
        if usesDemoIdentity {
            liveVM?.deactivate()
            codeController.activate(entry: model.selected, accountEpoch: UInt64(bitPattern: Int64(env.sessionEpoch)))
        } else {
            codeController.deactivate()
            if liveVM == nil {
                let graph = (env.isDemoMode && PickupIdentityLaunch.liveIdentity)
                    ? PickupGraph.makeEphemeralLive()
                    : env.pickupGraph
                liveVM = PickupIdentityViewModel(graph: graph, choiceModel: model)
            }
            liveVM?.activate(useInlineCainiao: true)
        }
        syncPool()
        brightness.setBoosted(shouldBoostBrightness)
    }

    private func syncPool() {
        let shouldKeepCainiaoSlot = !usesDemoIdentity
            && liveState?.inlineCainiaoOwner != nil
            && model.choice.normalized().enabled.contains(.cainiao)
        if !shouldKeepCainiaoSlot {
            pool.releaseAll()
            return
        }
        pool.sync(
            selected: showInlineCainiao ? .cainiao : model.selected,
            enabled: Set([IdentityEntry.cainiao]),
            usesDemo: false,
            hostActive: scenePhase == .active && showInlineCainiao,
            dark: colorScheme == .dark,
            sessionFor: { entry in entry == .cainiao ? PickupWebSession.session(for: .cainiao) : nil }
        )
    }

    private func handleSecondaryAction() {
        NishiHaptics.selection()
        if canToggleFormat {
            preferredBarcode = activeDisplayFormat != .barcode
        } else {
            bright.toggle()
        }
    }

    private func handleTrailingAction() {
        NishiHaptics.selection()
        if usesDemoIdentity {
            if codeController.code != nil { showFullscreenCode = true }
        } else if activeNativeCode != nil {
            showFullscreenCode = true
        }
    }

    private func refreshCurrent() {
        NishiHaptics.selection()
        if usesDemoIdentity {
            codeController.refresh()
            return
        }
        if showInlineCainiao {
            if let browser = pool.browser(for: .cainiao) {
                browser.reload()
            } else {
                pool.retry(.cainiao, session: PickupWebSession.session(for: .cainiao), dark: colorScheme == .dark)
            }
        } else {
            liveVM?.refresh()
        }
    }

    private func openOfficialApp(destinationID: String) {
        let targetEntry = model.selected
        let token = selectionToken
        guard let destination = PickupDestination.latest.first(where: { $0.id == destinationID }) else { return }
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
    let showsInlineMenu: Bool
    let canClearInlineSession: Bool
    let onRecheckNative: @MainActor () -> Void
    let onOpenFullWeb: @MainActor () -> Void
    let onClearInlineSession: @MainActor () -> Void
    let onOpenCainiaoApp: @MainActor () -> Void
    let onUseNotification: (@MainActor () -> Void)?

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

            if showsInlineMenu {
                Menu("更多") {
                    Button("重新原生查码", action: onRecheckNative)
                    Button("在完整网页中查看", action: onOpenFullWeb)
                    if canClearInlineSession {
                        Button("清除网页登录并重试", role: .destructive, action: onClearInlineSession)
                    }
                    Button("打开菜鸟 App", action: onOpenCainiaoApp)
                    if let onUseNotification {
                        Button("粘贴取件通知", action: onUseNotification)
                    }
                }
                .font(.subheadline.weight(.semibold))
                .frame(minHeight: 44)
                .padding(.horizontal, 6)
                .accessibilityIdentifier("pickup.identity.more")
            } else if let trailingLabel {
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

/// Fullscreen code view with automatic 90° rotation for portrait barcodes matching Android `IdCodeScreen.kt`.
private struct PickupFullscreenCodeView: View {
    let title: String
    let content: String
    let format: IdentityCodeFormat
    let isDemo: Bool
    let onDismiss: @MainActor () -> Void

    var body: some View {
        GeometryReader { proxy in
            let codeType: CodeType = format == .barcode ? .barcode : .qr
            let layout = computeFullscreenCodeLayout(
                width: proxy.size.width,
                height: proxy.size.height,
                type: codeType,
                demo: isDemo
            )
            ZStack(alignment: .topTrailing) {
                Color.white.ignoresSafeArea()
                VStack(spacing: 16) {
                    Text(title)
                        .font(.title3.weight(.bold))
                        .foregroundStyle(Color(red: 26 / 255, green: 27 / 255, blue: 35 / 255))
                        .padding(.top, 16)

                    Spacer(minLength: 8)

                    VStack(spacing: 12) {
                        if format == .barcode {
                            PickupBarcodeView(
                                content: content,
                                format: .barcode,
                                targetWidth: layout.barcodeLength,
                                barHeight: layout.barcodeHeight,
                                qrSide: 160
                            )
                            .frame(width: layout.barcodeLength)
                        } else {
                            PickupBarcodeView(
                                content: content,
                                format: .qr,
                                targetWidth: layout.qrSize,
                                barHeight: 120,
                                qrSide: layout.qrSize
                            )
                        }
                        Text(content)
                            .font(.title3.monospaced().weight(.bold))
                            .foregroundStyle(Color(red: 26 / 255, green: 27 / 255, blue: 35 / 255))
                            .multilineTextAlignment(.center)
                            .lineLimit(2)
                    }
                    .rotationEffect(.degrees(layout.rotationDegrees))

                    Spacer(minLength: 8)

                    Text(isDemo ? "轻点屏幕关闭 · 离线演示样例，不能用于取件" : "点按任意处退出")
                        .font(.caption)
                        .foregroundStyle(Color(red: 100 / 255, green: 107 / 255, blue: 120 / 255))
                        .padding(.bottom, 16)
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

struct IdentityChoiceSheet: View {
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
