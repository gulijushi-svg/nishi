// CURSOR-OWNED: laundry login, devices, SKUs, add-ons, and orders.
import NishiCore
import SwiftUI
import UIKit

struct WashServiceView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var phone = ""
    @State private var smsCode = ""
    @State private var smsSeconds = 0
    @State private var token = ""
    @State private var user: WashUserInfo?
    @State private var devices: [WashDevice] = []
    @State private var selectedID: Int?
    @State private var detail: WashGoodsDetail?
    @State private var skus: [WashSku] = []
    @State private var addons: [WashAddon] = []
    @State private var orders: [WashOrderItem] = []
    @State private var orderPage = 1
    @State private var orderHasMore = false
    @State private var ordersLoading = false
    @State private var running: [Int: WashRunningClock] = [:]
    @State private var openedOrder: OpenedWashOrder?
    @State private var orderDetail: WashOrderDetail?
    @State private var isBusy = false
    @State private var message: String?
    @State private var messageIsError = false
    @State private var messageToken = 0
    @State private var page: WashPage = .nearby
    @State private var showScanner = false
    @State private var showManual = false
    @State private var manualCode = ""
    @State private var submittedManualCode: String?
    @State private var showDetail = false
    @State private var detailLoading = false
    @State private var detailError: String?
    @State private var payingSkuID: Int?
    @State private var addonCounts: [String: Int] = [:]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let message {
                    Button {
                        self.message = nil
                    } label: {
                        NishiBanner(text: message, tint: messageIsError ? NishiTheme.signalRed : NishiTheme.signalGreen)
                    }
                    .buttonStyle(.plain)
                }
                if token.isEmpty {
                    loginCard
                } else {
                    pagePicker
                    if page == .nearby {
                        nearbyPage
                    } else {
                        ordersPage
                    }
                    Button("退出洗衣账号", role: .destructive) { logout() }
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .padding(16)
        }
        .background(NishiTheme.canvasBackground)
        .navigationTitle("洗衣")
        .navigationBarTitleDisplayMode(.inline)
        .task { await restore() }
        .task(id: selectedID) { await loadSelection() }
        .sheet(isPresented: $showScanner) {
            DeviceQrScanSheet(
                onCode: { code in Task { await scan(code) } },
                onFailure: { text in show(text, error: true) }
            )
        }
        .sheet(isPresented: $showManual, onDismiss: {
            guard let code = submittedManualCode else { return }
            submittedManualCode = nil
            Task { await scan(code, manual: true) }
        }) {
            WashManualSheet(text: $manualCode, isBusy: isBusy) {
                submittedManualCode = manualCode
                manualCode = ""
                showManual = false
            }
        }
        .sheet(isPresented: $showDetail, onDismiss: { selectedID = nil }) {
            WashDetailSheet(
                detail: detail,
                skus: skus.filter { !$0.isAddon },
                extras: skus.filter(\.isAddon),
                addons: addons,
                addonCounts: $addonCounts,
                isLoading: detailLoading,
                errorText: detailError,
                isBusy: isBusy || payingSkuID != nil,
                payingSkuID: payingSkuID,
                onRetry: { Task { await loadSelection() } },
                onPay: { sku, minutes in
                    nishiLightHaptic()
                    Task { await pay(sku, minutes: minutes) }
                }
            )
        }
        .sheet(item: $openedOrder) { selection in
            WashOrderSheet(order: selection.order, detail: orderDetail)
        }
    }

    private var loginCard: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 6) {
                Text("登录洗衣账户")
                    .font(.title2.weight(.bold))
                Text("使用手机号和短信验证码登录，扫码即可查看洗衣机与订单")
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
            washField("手机号", text: $phone, keyboard: .phonePad, content: .telephoneNumber)
            HStack(spacing: 10) {
                washField("短信验证码", text: $smsCode, keyboard: .numberPad)
                Button(smsSeconds > 0 ? "\(smsSeconds)s 后重发" : "发送验证码") {
                    Task { await sendSMS() }
                }
                .font(.subheadline.weight(.semibold))
                .frame(width: 112)
                .disabled(!phoneOK || smsSeconds > 0 || isBusy)
            }
            Button(isBusy ? "正在登录" : "登录洗衣账户") {
                Task { await login() }
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .frame(maxWidth: .infinity)
            .disabled(!phoneOK || smsCode.isEmpty || isBusy)
            if env.isDemoMode {
                Button("使用演示账号") {
                    phone = "13800001234"
                    smsCode = "000000"
                    Task { await login() }
                }
                .frame(maxWidth: .infinity)
            }
        }
        .padding(20)
        .nishiCard(cornerRadius: 22)
    }

    private var pagePicker: some View {
        HStack(spacing: 8) {
            pageButton(.nearby, title: "附近设备", icon: "washer")
            pageButton(.orders, title: "历史订单", icon: "list.bullet.rectangle")
        }
    }

    private func pageButton(_ target: WashPage, title: String, icon: String) -> some View {
        let selected = page == target
        return Button {
            page = target
        } label: {
            Label(title, systemImage: icon)
                .font(.subheadline.weight(selected ? .semibold : .regular))
                .frame(maxWidth: .infinity)
                .padding(.vertical, 12)
                .foregroundStyle(selected ? Color(uiColor: .systemBlue) : NishiTheme.inkSecondary)
                .background(
                    selected ? Color(uiColor: .systemBlue).opacity(0.12) : NishiTheme.cardBackground,
                    in: RoundedRectangle(cornerRadius: 16, style: .continuous)
                )
        }
        .buttonStyle(.plain)
    }

    private var nearbyPage: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 16) {
                HStack(alignment: .top, spacing: 14) {
                    NishiIconBadge(systemName: "washer.fill", tint: Color(uiColor: .systemBlue), size: 64)
                    VStack(alignment: .leading, spacing: 6) {
                        Text("自助洗衣")
                            .font(.subheadline)
                            .foregroundStyle(NishiTheme.inkSecondary)
                        Text(devices.first?.orgName ?? "扫码或选择常用洗衣机")
                            .font(.title3.weight(.bold))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                Button {
                    showScanner = true
                } label: {
                    Label(isBusy ? "正在识别设备…" : "扫码使用洗衣机", systemImage: "qrcode.viewfinder")
                        .font(.body.weight(.semibold))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(isBusy)
                Button("手动输入设备编号或二维码") {
                    showManual = true
                }
                .font(.footnote)
                .frame(maxWidth: .infinity)
                .disabled(isBusy || payingSkuID != nil)
                Text("扫码后在设备详情里选择洗衣模式并支付；洗衣机由校园洗衣平台控制。")
                    .font(.footnote)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
            .padding(20)
            .nishiCard(cornerRadius: 24)

            HStack {
                Text("最近使用")
                    .font(.title3.weight(.bold))
                Spacer()
                Button("刷新") {
                    Task { await loadAccountData() }
                }
                .font(.subheadline.weight(.semibold))
                .disabled(isBusy)
            }
            if devices.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Text("还没有最近使用的洗衣机")
                        .font(.body.weight(.semibold))
                    Text("扫描机身二维码即可查看设备并开始洗衣。")
                        .font(.subheadline)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
                .padding(18)
                .frame(maxWidth: .infinity, alignment: .leading)
                .nishiCard(cornerRadius: 20)
            } else {
                ForEach(devices) { device in
                    Button {
                        openDevice(device.goodsId)
                    } label: {
                        HStack(spacing: 14) {
                            NishiIconBadge(systemName: "washer.fill", tint: Color(uiColor: .systemBlue), size: 50)
                            VStack(alignment: .leading, spacing: 4) {
                                Text(device.goodsName ?? "洗衣机 \(device.goodsId)")
                                    .font(.body.weight(.semibold))
                                    .foregroundStyle(NishiTheme.inkPrimary)
                                Text(device.orgName ?? "校园洗衣房")
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.inkSecondary)
                                if let clock = running[device.goodsId] {
                                    WashRemainLabel(finishAt: clock.finishAt)
                                }
                            }
                            Spacer()
                            HStack(spacing: 4) {
                                Text(device.isIdle && running[device.goodsId] == nil ? "空闲" : "使用中")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(device.isIdle && running[device.goodsId] == nil ? NishiTheme.signalGreen : NishiTheme.inkSecondary)
                                Image(systemName: "chevron.right")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(NishiTheme.inkTertiary)
                            }
                        }
                        .padding(16)
                        .nishiCard(cornerRadius: 20)
                    }
                    .buttonStyle(.plain)
                    .disabled(isBusy)
                }
            }
            if let user {
                Text("账户 \(user.phone ?? phone) · 余额 \(user.balance.map { "\($0) 元" } ?? "--")")
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkTertiary)
            }
        }
    }

    private var ordersPage: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("历史订单")
                .font(.title3.weight(.bold))
            if orders.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Text("暂无洗衣订单")
                        .font(.body.weight(.semibold))
                    Text("完成一次扫码洗衣后，订单会出现在这里。")
                        .font(.subheadline)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
                .padding(18)
                .frame(maxWidth: .infinity, alignment: .leading)
                .nishiCard(cornerRadius: 20)
            } else {
                ForEach(orders, id: \.stableId) { order in
                    Button {
                        Task { await open(order) }
                    } label: {
                        VStack(alignment: .leading, spacing: 8) {
                            HStack {
                                Text(order.createTime ?? "")
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.inkSecondary)
                                Spacer()
                                Text(washStatus(order.orderStatus))
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(washStatusTint(order.orderStatus))
                            }
                            Text(order.machineName ?? order.shopName ?? "校园洗衣机")
                                .font(.body.weight(.semibold))
                                .foregroundStyle(NishiTheme.inkPrimary)
                            HStack {
                                Text(order.machineFunctionName ?? "自助洗衣")
                                    .font(.subheadline)
                                    .foregroundStyle(NishiTheme.inkSecondary)
                                Spacer()
                                Text(priceText(order.payPrice ?? order.markPrice))
                                    .font(.subheadline.weight(.semibold))
                                    .monospacedDigit()
                            }
                        }
                        .padding(16)
                        .nishiCard(cornerRadius: 20)
                    }
                    .buttonStyle(.plain)
                }
                if orderHasMore {
                    Button(ordersLoading ? "正在加载" : "加载更多") {
                        Task { await loadOrders(reset: false) }
                    }
                    .frame(maxWidth: .infinity)
                    .disabled(ordersLoading)
                }
            }
        }
    }

    private func washField(
        _ title: String,
        text: Binding<String>,
        keyboard: UIKeyboardType,
        content: UITextContentType? = nil
    ) -> some View {
        TextField(title, text: text)
            .keyboardType(keyboard)
            .textContentType(content)
            .padding(.horizontal, 14)
            .padding(.vertical, 14)
            .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private var phoneOK: Bool {
        phone.count == 11 && phone.hasPrefix("1") && phone.allSatisfy(\.isNumber)
    }

    private func restore() async {
        if phone.isEmpty {
            phone = env.keychain.loadString(forKey: KeychainKey.washPhone) ?? ""
        }
        if env.isDemoMode {
            if token.isEmpty {
                phone = "13800001234"
                smsCode = "000000"
                await login()
            }
            return
        }
        if token.isEmpty, let saved = env.keychain.loadString(forKey: KeychainKey.washToken), !saved.isEmpty {
            token = saved
            await loadAccountData()
        }
    }

    private func sendSMS() async {
        guard phoneOK else {
            show("请输入 11 位手机号", error: true)
            return
        }
        isBusy = true
        do {
            try await env.washService.sendSmsCode(phone: phone)
        } catch {
            isBusy = false
            show(error.localizedDescription, error: true)
            return
        }
        isBusy = false
        show("短信已发送", error: false)
        smsSeconds = 60
        for remaining in stride(from: 59, through: 0, by: -1) {
            try? await Task.sleep(nanoseconds: 1_000_000_000)
            if Task.isCancelled { return }
            smsSeconds = remaining
        }
    }

    private func login() async {
        guard phoneOK, !smsCode.isEmpty else { return }
        isBusy = true
        defer { isBusy = false }
        do {
            let epoch = env.sessionEpoch
            let target = phone
            let newToken = try await env.washService.login(phone: target, code: smsCode.trimmingCharacters(in: .whitespacesAndNewlines))
            guard epoch == env.sessionEpoch else { return }
            token = newToken
            var warning: String?
            if !env.isDemoMode {
                warning = NishiKeychainWrite.save(env, newToken, forKey: KeychainKey.washToken)
                    ?? NishiKeychainWrite.save(env, target, forKey: KeychainKey.washPhone)
            }
            if let warning {
                show(warning, error: true)
            } else {
                message = nil
            }
            await loadAccountData()
        } catch {
            if nishiIsCancellation(error) { return }
            if nishiIsSessionExpired(error) { expireWashSession() }
            show(error.localizedDescription, error: true)
        }
    }

    private func loadAccountData() async {
        let epoch = env.sessionEpoch
        guard !token.isEmpty else { return }
        do {
            let info = try await env.washService.validateSession(token: token)
            guard epoch == env.sessionEpoch else { return }
            user = info
        } catch {
            if nishiIsCancellation(error) || epoch != env.sessionEpoch { return }
            if nishiIsSessionExpired(error) { expireWashSession() }
            show(error.localizedDescription, error: true)
            return
        }
        do {
            let list = try await env.washService.latestUsed(token: token)
            guard epoch == env.sessionEpoch else { return }
            devices = list
        } catch {
            if nishiIsCancellation(error) || epoch != env.sessionEpoch { return }
            if nishiIsSessionExpired(error) { expireWashSession() }
            show(error.localizedDescription, error: true)
        }
        await loadOrders(reset: true)
        await loadRunningClocks(epoch: epoch)
    }

    private func loadOrders(reset: Bool) async {
        let epoch = env.sessionEpoch
        guard !token.isEmpty, !ordersLoading else { return }
        let page = reset ? 1 : orderPage + 1
        ordersLoading = true
        defer { ordersLoading = false }
        do {
            let result = try await env.washService.orderList(token: token, page: page, pageSize: 20)
            guard epoch == env.sessionEpoch else { return }
            let items = result.items ?? []
            if reset {
                orders = items
            } else {
                let seen = Set(orders.map(\.stableId))
                orders.append(contentsOf: items.filter { !seen.contains($0.stableId) })
            }
            orderPage = page
            orderHasMore = items.count >= 20
        } catch {
            if nishiIsCancellation(error) || epoch != env.sessionEpoch { return }
            if nishiIsSessionExpired(error) { expireWashSession() }
            show(error.localizedDescription, error: true)
        }
    }

    private func loadRunningClocks(epoch: Int) async {
        guard !token.isEmpty else { return }
        let heads = Array(orders.prefix(8))
        var clocks: [Int: WashRunningClock] = [:]
        var seen = Set<String>()
        let account = token
        for order in heads {
            guard epoch == env.sessionEpoch, account == token, !Task.isCancelled else { return }
            let orderNo = order.orderNo ?? order.id ?? ""
            guard !orderNo.isEmpty, seen.insert(orderNo).inserted else { continue }
            guard let detail = try? await env.washService.orderDetail(token: account, orderId: orderNo) else { continue }
            guard epoch == env.sessionEpoch, account == token, !Task.isCancelled else { return }
            guard let finish = washDate(detail.completeTime), finish > Date() else { continue }
            guard let goodsId = detail.lineItems?.first?.goodsId, goodsId > 0 else { continue }
            if let existing = clocks[goodsId], existing.finishAt >= finish { continue }
            let start = washDate(detail.createTime) ?? finish
            clocks[goodsId] = WashRunningClock(
                finishAt: finish,
                totalSeconds: max(1, Int(finish.timeIntervalSince(start)))
            )
        }
        guard epoch == env.sessionEpoch, account == token, !Task.isCancelled else { return }
        running = clocks
    }

    private func loadSelection() async {
        let epoch = env.sessionEpoch
        guard let goodsID = selectedID, !token.isEmpty else {
            detail = nil
            skus = []
            addons = []
            return
        }
        detail = nil
        skus = []
        addons = []
        addonCounts = [:]
        detailError = nil
        detailLoading = true
        defer {
            if selectedID == goodsID && !Task.isCancelled { detailLoading = false }
        }
        func stillHere() -> Bool {
            epoch == env.sessionEpoch && selectedID == goodsID && !Task.isCancelled
        }
        do {
            let fetchedDetail = try await env.washService.goodsDetails(token: token, goodsId: goodsID)
            guard stillHere() else { return }
            guard fetchedDetail.goodsId == goodsID else {
                detailError = "设备编号不一致，请核对机身后重新选择"
                return
            }
            detail = fetchedDetail
        } catch {
            if nishiIsCancellation(error) || !stillHere() { return }
            detailError = error.localizedDescription
            return
        }
        do {
            let fetchedSkus = try await env.washService.goodsSkus(token: token, goodsId: goodsID)
            guard stillHere() else { return }
            skus = fetchedSkus
        } catch {
            if nishiIsCancellation(error) || !stillHere() { return }
            detailError = error.localizedDescription
            return
        }
        if washDeviceIsTimed(categoryCode: detail?.categoryCode, skus: skus) {
            return
        }
        do {
            let fetchedAddons = try await env.washService.attachList(token: token, goodsId: goodsID)
            guard stillHere() else { return }
            addons = fetchedAddons
        } catch {
            if nishiIsCancellation(error) || !stillHere() { return }
            detailError = "加购加载失败，套餐仍可查看"
        }
    }

    private func open(_ order: WashOrderItem) async {
        let epoch = env.sessionEpoch
        let selection = OpenedWashOrder(order: order)
        openedOrder = selection
        orderDetail = nil
        let identifier = order.orderNo ?? order.id ?? ""
        guard !identifier.isEmpty else { return }
        let fetched = try? await env.washService.orderDetail(token: token, orderId: identifier)
        guard epoch == env.sessionEpoch, openedOrder?.id == selection.id else { return }
        orderDetail = fetched
    }

    private func logout() {
        phone = ""
        smsCode = ""
        expireWashSession()
        if !env.isDemoMode {
            env.keychain.delete(forKey: KeychainKey.washPhone)
        }
        show("已退出洗衣账号", error: false)
    }

    private func expireWashSession() {
        token = ""
        user = nil
        devices = []
        orders = []
        orderPage = 1
        orderHasMore = false
        running = [:]
        selectedID = nil
        showDetail = false
        openedOrder = nil
        orderDetail = nil
        detail = nil
        skus = []
        addons = []
        addonCounts = [:]
        if !env.isDemoMode {
            env.keychain.delete(forKey: KeychainKey.washToken)
        }
    }

    private func openDevice(_ goodsID: Int) {
        guard goodsID > 0, !token.isEmpty, payingSkuID == nil else { return }
        detail = nil
        skus = []
        addons = []
        detailError = nil
        detailLoading = true
        selectedID = goodsID
        showDetail = true
    }

    private func scan(_ raw: String, manual: Bool = false) async {
        guard !isBusy, payingSkuID == nil else { return }
        guard !token.isEmpty else {
            show("请先登录洗衣账户", error: true)
            return
        }
        guard let input = WashDeviceInput.parse(raw, manual: manual) else {
            show("未识别到设备，请检查编号或二维码中的 NQT", error: true)
            return
        }
        let nqt: String
        switch input {
        case .device(let id):
            openDevice(id)
            return
        case .scan(let code):
            nqt = code
        }
        let epoch = env.sessionEpoch
        isBusy = true
        defer { isBusy = false }
        do {
            let scanned = try await env.washService.goodsScan(token: token, code: nqt)
            guard epoch == env.sessionEpoch else { return }
            guard let goodsID = Int(scanned.id ?? ""), goodsID > 0 else {
                show("无效设备二维码", error: true)
                return
            }
            message = nil
            openDevice(goodsID)
        } catch {
            if nishiIsCancellation(error) || epoch != env.sessionEpoch { return }
            if nishiIsSessionExpired(error) { expireWashSession() }
            show(error.localizedDescription, error: true)
        }
    }

    private func pay(_ sku: WashSku, minutes: Int? = nil) async {
        guard let detail else {
            show("设备信息尚未加载完成", error: true)
            return
        }
        guard payingSkuID == nil, !detailLoading, detail.goodsId == selectedID, !token.isEmpty,
              sku.skuId > 0, !sku.isAddon, skus.contains(sku) else { return }
        let timed = !sku.timeTiers.isEmpty || isTimedWashCategory(detail.categoryCode)
        if timed {
            guard sku.portAvailable else {
                show("这个出风口暂不可用", error: true)
                return
            }
            guard let minutes, enabledWashTier(sku, minutes: minutes) != nil else {
                show("请选择能用的时长", error: true)
                return
            }
        }
        if env.isDemoMode {
            let label = minutes.map { "\($0) 分钟" } ?? (sku.name ?? "套餐")
            show("演示模式已选中\(label)，不会发起真实支付", error: false)
            return
        }
        let epoch = env.sessionEpoch
        let account = token
        payingSkuID = sku.skuId
        defer { payingSkuID = nil }
        do {
            let promotions: [[String: String]] = timed ? [] : [[
                "assetId": "0",
                "oldPromotionId": "3482",
                "orgId": String(detail.orgId),
                "promotionId": "0",
                "promotionType": "4",
            ]]
            let quantity = timed ? String(minutes ?? 0) : "1"
            var items: [[String: String]] = [
                washPrimaryTradeItem(goodsId: String(detail.goodsId), skuId: String(sku.skuId), quantity: quantity),
            ]
            if !timed && sku.supportsWashAddons {
                let offers = washAddonOffers(
                    addons: addons,
                    extras: skus.filter(\.isAddon),
                    deviceGoodsID: detail.goodsId
                )
                for offer in offers {
                    let count = addonCounts[offer.id] ?? 0
                    guard count > 0, let variant = offer.variants.first(where: { $0.copies == count }) else { continue }
                    items.append([
                        "amount": String(count),
                        "goodsId": variant.goodsId,
                        "num": "1",
                        "skuId": variant.skuId,
                        "soldType": "1",
                    ])
                }
            }
            let promotionsJSON = String(data: try JSONSerialization.data(withJSONObject: promotions), encoding: .utf8) ?? "[]"
            let itemsJSON = String(data: try JSONSerialization.data(withJSONObject: items), encoding: .utf8) ?? "[]"
            let trade = try await env.washService.createTrade(token: account, promotions: promotionsJSON, items: itemsJSON)
            guard epoch == env.sessionEpoch, account == token, selectedID == detail.goodsId else { return }
            let orderNo = trade.orderId.flatMap { $0.isEmpty ? nil : $0 } ?? trade.tradeNo.flatMap { $0.isEmpty ? nil : $0 }
            guard let orderNo else {
                showDetail = false
                show("订单结果未确认，请先核对历史订单，勿重复下单", error: true)
                return
            }
            let prepay = try await env.washService.prePay(token: account, orderNo: orderNo, payType: 13)
            guard epoch == env.sessionEpoch, account == token, selectedID == detail.goodsId else { return }
            guard let param = prepay.prepayParam, !param.isEmpty else {
                showDetail = false
                show("订单已创建，暂时无法付款，请查看历史订单", error: true)
                return
            }
            let outcome = await withCheckedContinuation { continuation in
                AlipayPay.start(param) { result in
                    continuation.resume(returning: result)
                }
            }
            guard epoch == env.sessionEpoch, account == token else { return }
            showDetail = false
            switch outcome {
            case .success:
                show(washPaidMessage(categoryCode: detail.categoryCode, portName: sku.name, minutes: timed ? minutes : nil), error: false)
                await loadAccountData()
            case .cancelled:
                show("已取消支付，请在历史订单核对记录", error: true)
            case .failed:
                show("支付结果未确认，请先核对历史订单，勿重复下单", error: true)
            }
        } catch {
            if nishiIsCancellation(error) || epoch != env.sessionEpoch || account != token { return }
            showDetail = false
            if nishiIsSessionExpired(error) {
                expireWashSession()
                show(error.localizedDescription, error: true)
            } else {
                show("下单或支付结果未确认，请先核对历史订单，勿重复下单", error: true)
            }
        }
    }

    private func show(_ text: String, error: Bool) {
        messageToken += 1
        let token = messageToken
        message = text
        messageIsError = error
        guard !error else { return }
        Task {
            try? await Task.sleep(nanoseconds: 2_200_000_000)
            if messageToken == token {
                message = nil
            }
        }
    }

    private func priceText(_ raw: String?) -> String {
        guard let raw, !raw.isEmpty else { return "--" }
        return raw.hasSuffix("元") ? raw : "\(raw) 元"
    }

    private func washStatus(_ status: Int) -> String {
        switch status {
        case 0: return "待支付"
        case 1: return "已超时"
        case 2: return "已支付"
        case 3: return "已完成"
        default: return "订单 \(status)"
        }
    }

    private func washStatusTint(_ status: Int) -> Color {
        switch status {
        case 0: return NishiTheme.signalOrange
        case 2: return NishiTheme.signalIndigo
        case 3: return NishiTheme.signalGreen
        default: return NishiTheme.inkSecondary
        }
    }
}

private struct WashOrderSheet: View {
    @Environment(\.dismiss) private var dismiss
    let order: WashOrderItem
    let detail: WashOrderDetail?

    var body: some View {
        NavigationStack {
            List {
                Section("订单") {
                    LabeledContent("设备", value: detail?.machineName ?? order.machineName ?? "--")
                    LabeledContent("套餐", value: detail?.machineFunctionName ?? order.machineFunctionName ?? "--")
                    LabeledContent("下单", value: detail?.createTime ?? order.createTime ?? "--")
                    LabeledContent("实付", value: money(detail?.payPrice ?? order.payPrice))
                    if let finish = detail?.finishTime ?? detail?.completeTime, !finish.isEmpty {
                        LabeledContent("完成", value: finish)
                    }
                }
                if let lines = detail?.lineItems, !lines.isEmpty {
                    Section("明细") {
                        ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                            HStack {
                                Text(line.skuName ?? "项目")
                                Spacer()
                                Text(money(line.realPrice))
                                    .monospacedDigit()
                            }
                        }
                    }
                }
                if order.markMinutes > 0 {
                    Section {
                        LabeledContent("时长", value: "\(order.markMinutes) 分钟")
                    }
                }
            }
            .navigationTitle(order.orderNo ?? "订单详情")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成") { dismiss() }
                }
            }
        }
    }

    private func money(_ raw: String?) -> String {
        guard let raw, !raw.isEmpty else { return "--" }
        return raw.hasSuffix("元") ? raw : "\(raw) 元"
    }
}

private struct WashRunningClock: Equatable {
    var finishAt: Date
    var totalSeconds: Int
}

private struct WashRemainLabel: View {
    let finishAt: Date

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let remain = Int(finishAt.timeIntervalSince(context.date))
            if remain <= 0 {
                Text("已结束")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(NishiTheme.inkTertiary)
            } else {
                Text(String(format: "预计剩余 %02d:%02d", remain / 60, remain % 60))
                    .font(.caption2.weight(.semibold).monospacedDigit())
                    .foregroundStyle(NishiTheme.signalTeal)
            }
        }
    }
}

private func washDate(_ raw: String?) -> Date? {
    guard let raw else { return nil }
    let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty else { return nil }
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = TimeZone(identifier: "Asia/Shanghai")
    for pattern in ["yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd HH:mm", "yyyy-MM-dd'T'HH:mm:ss"] {
        formatter.dateFormat = pattern
        if let date = formatter.date(from: text) { return date }
    }
    return nil
}

private enum WashPage {
    case nearby
    case orders
}

private struct WashManualSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Binding var text: String
    var isBusy: Bool
    var submit: () -> Void

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 16) {
                Text("纯数字按设备编号查询。也可粘贴二维码链接或 NQT，纯数字令牌请加 NQT=。")
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
                TextField("设备编号 / NQT", text: $text)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .padding(14)
                    .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                Button(isBusy ? "正在识别" : "查看设备") {
                    submit()
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(isBusy || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                Spacer()
            }
            .padding(20)
            .navigationTitle("手动输入")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("关闭") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium])
    }
}

private struct WashDetailSheet: View {
    @Environment(\.dismiss) private var dismiss
    let detail: WashGoodsDetail?
    let skus: [WashSku]
    let extras: [WashSku]
    let addons: [WashAddon]
    @Binding var addonCounts: [String: Int]
    let isLoading: Bool
    let errorText: String?
    let isBusy: Bool
    let payingSkuID: Int?
    var onRetry: () -> Void
    var onPay: (WashSku, Int?) -> Void
    @State private var selectedPortID: Int?
    @State private var selectedMinutes: Int?
    @State private var review: OrderReview?

    private struct OrderReview: Identifiable {
        let id = UUID()
        let sku: WashSku
        let minutes: Int?
    }

    private func summary(_ review: OrderReview) -> String {
        guard let detail else { return "请重新选择设备" }
        let sku = review.sku
        var lines = ["\(detail.name ?? kind) · ID \(detail.goodsId)"]
        if let org = detail.orgName, !org.isEmpty { lines.append(org) }
        let label = sku.name ?? "套餐 \(sku.skuId)"
        if let minutes = review.minutes {
            let tier = enabledWashTier(sku, minutes: minutes)
            lines.append("\(label) · \(minutes) 分钟 · \(priceLabel(tier?.price))")
        } else {
            lines.append("\(label) · \(priceLabel(sku.price))")
            let extras = washAddonSummary(offers: offers, counts: addonCounts)
            if !extras.isEmpty { lines.append(sku.supportsWashAddons ? extras : "此模式不含已选洗护用品") }
        }
        lines.append("\n以上为标价，实付以支付宝为准。")
        return lines.joined(separator: "\n")
    }

    private var timed: Bool { washDeviceIsTimed(categoryCode: detail?.categoryCode, skus: skus) }
    private var kind: String {
        guard timed else { return "洗衣机" }
        let name = washCategoryKind(detail?.categoryCode)
        return name == "设备" ? "计时设备" : name
    }
    private var ports: [WashSku] { skus.filter { !$0.timeTiers.isEmpty } }
    private var freePortCount: Int { ports.filter(\.portAvailable).count }
    private var selectedPort: WashSku? { ports.first { $0.skuId == selectedPortID && $0.portAvailable } }
    private var selectedTier: WashTimeTier? {
        guard let selectedPort, let selectedMinutes else { return nil }
        return enabledWashTier(selectedPort, minutes: selectedMinutes)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if let errorText {
                        VStack(alignment: .leading, spacing: 12) {
                            Text(errorText)
                                .font(.body)
                                .foregroundStyle(NishiTheme.signalRed)
                            Button("重试", action: onRetry)
                                .buttonStyle(.borderedProminent)
                                .disabled(isLoading || isBusy)
                        }
                        .padding(18)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .nishiCard(cornerRadius: 20)
                    }
                    if let detail {
                        VStack(alignment: .leading, spacing: 8) {
                            Text(detail.name ?? "\(kind) \(detail.goodsId)")
                                .font(.title2.weight(.bold))
                            Text([detail.orgName, detail.brandName].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · "))
                                .font(.subheadline)
                                .foregroundStyle(NishiTheme.inkSecondary)
                            if let phone = detail.serviceTelephone, !phone.isEmpty {
                                Text("客服 \(phone)")
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.inkTertiary)
                            }
                        }
                        .padding(18)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .nishiCard(cornerRadius: 20)
                    } else if isLoading {
                        ProgressView("正在读取\(kind)")
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 40)
                    } else if errorText == nil {
                        VStack(alignment: .leading, spacing: 12) {
                            Text("没有读到这台\(kind)")
                                .font(.body.weight(.semibold))
                            Button("重试", action: onRetry)
                                .buttonStyle(.borderedProminent)
                        }
                        .padding(18)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .nishiCard(cornerRadius: 20)
                    }
                    if timed {
                        timedSection
                    } else {
                        addonSection
                    }
                    if timed {
                        EmptyView()
                    } else if skus.isEmpty {
                        if detail != nil, errorText == nil {
                            Text(isBusy || isLoading ? "正在读取套餐" : "这台设备没有返回套餐")
                                .foregroundStyle(NishiTheme.inkSecondary)
                        }
                    } else {
                        Text("选择洗衣模式")
                            .font(.title3.weight(.bold))
                        ForEach(skus) { sku in
                            Button {
                                review = OrderReview(sku: sku, minutes: nil)
                            } label: {
                                HStack(alignment: .center, spacing: 12) {
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text(sku.name ?? "套餐 \(sku.skuId)")
                                            .font(.body.weight(.semibold))
                                            .foregroundStyle(NishiTheme.inkPrimary)
                                        let note = [sku.feature, sku.unit].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
                                        if !note.isEmpty {
                                            Text(note)
                                                .font(.caption)
                                                .foregroundStyle(NishiTheme.inkSecondary)
                                        }
                                    }
                                    Spacer()
                                    if payingSkuID == sku.skuId {
                                        ProgressView()
                                    } else {
                                        Text(priceLabel(sku.price))
                                            .font(.title3.weight(.bold))
                                            .monospacedDigit()
                                            .foregroundStyle(Color(uiColor: .systemBlue))
                                    }
                                }
                                .padding(16)
                                .nishiCard(cornerRadius: 18)
                            }
                            .buttonStyle(.plain)
                            .disabled(isBusy || isLoading)
                        }
                    }
                }
                .padding(16)
            }
            .background(NishiTheme.canvasBackground)
            .navigationTitle("\(kind)详情")
            .navigationBarTitleDisplayMode(.inline)
            .interactiveDismissDisabled(payingSkuID != nil)
            .alert(item: $review) { order in
                Alert(
                    title: Text("核对设备与订单"),
                    message: Text(summary(order)),
                    primaryButton: .default(Text("确认下单并去支付")) {
                        guard !isBusy, !isLoading, skus.contains(order.sku) else { return }
                        onPay(order.sku, order.minutes)
                    },
                    secondaryButton: .cancel(Text("返回修改"))
                )
            }
            .onAppear(perform: chooseDefaults)
            .onChange(of: skus) { _, _ in chooseDefaults() }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("关闭") { dismiss() }
                        .disabled(payingSkuID != nil)
                }
                if detail != nil {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button("刷新", action: onRetry)
                            .disabled(isLoading || isBusy)
                    }
                }
            }
        }
    }

    private func chooseDefaults() {
        let available = ports.first { $0.portAvailable }
        selectedPortID = available?.skuId
        selectedMinutes = nil
    }

    @ViewBuilder
    private var timedSection: some View {
        if ports.isEmpty {
            Text("这台\(kind)没有返回可用时长。单价不能直接付款，否则设备不会启动。")
                .font(.subheadline)
                .foregroundStyle(NishiTheme.inkSecondary)
                .padding(18)
                .frame(maxWidth: .infinity, alignment: .leading)
                .nishiCard(cornerRadius: 18)
        } else {
            HStack {
                Text("选择出风口")
                    .font(.title3.weight(.bold))
                Spacer()
                let summary = washPortSummary(ports)
                if !summary.isEmpty {
                    Text(summary)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(freePortCount > 0 ? NishiTheme.signalGreen : NishiTheme.inkSecondary)
                }
            }
            HStack(spacing: 10) {
                ForEach(ports) { port in
                    let chosen = port.portAvailable && port.skuId == selectedPort?.skuId
                    Button {
                        guard port.portAvailable, !isBusy else { return }
                        nishiLightHaptic()
                        selectedPortID = port.skuId
                        if enabledWashTier(port, minutes: selectedMinutes ?? -1) == nil {
                            selectedMinutes = nil
                        }
                    } label: {
                        VStack(spacing: 4) {
                            Text(port.name ?? "出风口")
                                .font(.body.weight(.semibold))
                            Text(port.portAvailable ? "空闲" : "使用中")
                                .font(.caption2.weight(.medium))
                                .foregroundStyle(
                                    port.portAvailable
                                        ? (chosen ? NishiTheme.accentBlue : NishiTheme.signalGreen)
                                        : NishiTheme.inkTertiary
                                )
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 14)
                        .foregroundStyle(port.portAvailable ? NishiTheme.inkPrimary : NishiTheme.inkTertiary)
                        .background(
                            RoundedRectangle(cornerRadius: 16, style: .continuous)
                                .fill(chosen ? NishiTheme.accentBlue.opacity(0.14) : NishiTheme.cardBackground)
                        )
                        .overlay(
                            RoundedRectangle(cornerRadius: 16, style: .continuous)
                                .strokeBorder(chosen ? NishiTheme.accentBlue : NishiTheme.hairline.opacity(0.28), lineWidth: chosen ? 1.5 : 0.5)
                        )
                    }
                    .buttonStyle(.plain)
                    .disabled(!port.portAvailable || isBusy)
                }
            }
            Text("选择\(kind)时间")
                .font(.title3.weight(.bold))
            if freePortCount == 0 {
                Text("这台\(kind)的出风口目前都在使用中，请稍后点右上角「刷新」查看。")
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
                    .padding(18)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .nishiCard(cornerRadius: 18)
            } else if let selectedPort {
                let enabledTiers = selectedPort.timeTiers.filter(\.enabled)
                if enabledTiers.isEmpty {
                    Text("这个出风口暂时没有可买的时长")
                        .font(.subheadline)
                        .foregroundStyle(NishiTheme.inkSecondary)
                        .padding(18)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .nishiCard(cornerRadius: 18)
                } else {
                    ForEach(enabledTiers, id: \.minutes) { option in
                        let chosen = option.minutes == selectedTier?.minutes
                        Button {
                            guard option.enabled, !isBusy else { return }
                            nishiLightHaptic()
                            selectedMinutes = option.minutes
                        } label: {
                            HStack {
                                Text("\(option.minutes)分钟")
                                    .font(.body.weight(.medium))
                                Spacer()
                                Text(option.enabled ? priceLabel(option.price) : "暂不可用")
                                    .font(.body.weight(.bold))
                                    .monospacedDigit()
                            }
                            .foregroundStyle(option.enabled ? NishiTheme.inkPrimary : NishiTheme.inkTertiary)
                            .padding(16)
                            .background(
                                RoundedRectangle(cornerRadius: 16, style: .continuous)
                                    .fill(chosen ? NishiTheme.accentBlue.opacity(0.14) : NishiTheme.cardBackground)
                            )
                            .overlay(
                                RoundedRectangle(cornerRadius: 16, style: .continuous)
                                    .strokeBorder(chosen ? NishiTheme.accentBlue : NishiTheme.hairline.opacity(0.28), lineWidth: chosen ? 1.5 : 0.5)
                            )
                        }
                        .buttonStyle(.plain)
                        .disabled(!option.enabled || isBusy)
                    }
                }
            } else {
                Text("请选择一个空闲的出风口")
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
            Button {
                guard let selectedPort, let selectedTier else { return }
                review = OrderReview(sku: selectedPort, minutes: selectedTier.minutes)
            } label: {
                Group {
                    if payingSkuID != nil {
                        ProgressView()
                    } else if freePortCount == 0 {
                        Text("暂无可用出风口")
                            .font(.body.weight(.semibold))
                    } else if let selectedTier {
                        Text("核对订单 · \(priceLabel(selectedTier.price))")
                            .font(.body.weight(.semibold))
                    } else {
                        Text("请选择时长")
                            .font(.body.weight(.semibold))
                    }
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 6)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .disabled(selectedTier == nil || isBusy || isLoading)
            Text("付款成功后由胖乖自动启动所选出风口，不需要在机器上再点开始。")
                .font(.caption)
                .foregroundStyle(NishiTheme.inkSecondary)
        }
    }

    private var offers: [WashAddonOffer] {
        washAddonOffers(addons: addons, extras: extras, deviceGoodsID: detail?.goodsId ?? 0)
    }

    @ViewBuilder
    private var addonSection: some View {
        if !offers.isEmpty {
            Text("洗护用品")
                .font(.title3.weight(.bold))
                .foregroundStyle(NishiTheme.inkPrimary)
            ForEach(offers) { offer in
                addonCard(offer)
            }
            let summary = washAddonSummary(offers: offers, counts: addonCounts)
            if !summary.isEmpty {
                Text(summary)
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
        }
    }

    private func addonCard(_ offer: WashAddonOffer) -> some View {
        let count = addonCounts[offer.id] ?? 0
        let selected = count > 0
        let shown = offer.variants.first { $0.copies == count } ?? offer.variants.first
        return HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(offer.title)
                    .font(.body.weight(.semibold))
                    .foregroundStyle(NishiTheme.inkPrimary)
                    .lineLimit(1)
                Text(selected ? "\(count)份" : "不加购")
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
            Spacer(minLength: 8)
            Text(priceLabel(shown?.price))
                .font(.body.weight(.bold))
                .monospacedDigit()
                .foregroundStyle(NishiTheme.inkPrimary)
            copyStepper(offer, count: count)
        }
        .padding(14)
        .background(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .fill(selected ? NishiTheme.accentBlue.opacity(0.14) : NishiTheme.cardBackground)
        )
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .strokeBorder(selected ? NishiTheme.accentBlue.opacity(0.55) : NishiTheme.hairline.opacity(0.28), lineWidth: selected ? 1.5 : 0.5)
        )
    }

    private func copyStepper(_ offer: WashAddonOffer, count: Int) -> some View {
        let copies = offer.variants.map(\.copies)
        return HStack(spacing: 0) {
            Button {
                nishiLightHaptic()
                if let previous = copies.last(where: { $0 < count }) {
                    addonCounts[offer.id] = previous
                } else {
                    addonCounts[offer.id] = 0
                }
            } label: {
                Image(systemName: "minus")
                    .font(.body.weight(.semibold))
                    .frame(width: 32, height: 32)
            }
            .buttonStyle(.plain)
            .disabled(isBusy || count == 0)
            Text("\(count)")
                .font(.body.weight(.semibold))
                .monospacedDigit()
                .frame(minWidth: 24)
            Button {
                nishiLightHaptic()
                if count == 0, let first = copies.first {
                    addonCounts[offer.id] = first
                } else if let next = copies.first(where: { $0 > count }) {
                    addonCounts[offer.id] = next
                }
            } label: {
                Image(systemName: "plus")
                    .font(.body.weight(.semibold))
                    .frame(width: 32, height: 32)
            }
            .buttonStyle(.plain)
            .disabled(isBusy || (copies.max() ?? 0) <= count)
        }
        .foregroundStyle(NishiTheme.inkPrimary)
        .background(NishiTheme.secondarySurface, in: Capsule())
    }

    private func priceLabel(_ raw: String?) -> String {
        guard let raw, !raw.isEmpty else { return "--" }
        if raw.hasPrefix("¥") || raw.hasPrefix("￥") || raw.hasSuffix("元") { return raw }
        return "¥\(raw)"
    }
}

private struct OpenedWashOrder: Identifiable {
    let id = UUID()
    let order: WashOrderItem
}

fileprivate struct WashAddonOffer: Identifiable, Equatable {
    let id: String
    let title: String
    let variants: [WashAddonVariant]
}

fileprivate struct WashAddonVariant: Equatable {
    let copies: Int
    let skuId: String
    let goodsId: String
    let price: String
}

fileprivate func washAddonOffers(addons: [WashAddon], extras: [WashSku], deviceGoodsID: Int) -> [WashAddonOffer] {
    let configured = addons.filter(\.isConfigured)
    if !configured.isEmpty {
        return washGroupedOffers(configured.map { addon in
            let copies = washCopyCount(name: addon.name, feature: addon.feature, description: addon.description, fallback: addon.copies)
            return (washAddonBaseName(addon.name), copies, addon.skuId, addon.goodsId, addon.price)
        })
    }
    return washGroupedOffers(extras.map { sku in
        let name = sku.name ?? ""
        let feature = sku.feature ?? ""
        let copies = washCopyCount(name: name, feature: feature, description: sku.unit ?? "", fallback: 1)
        return (washAddonBaseName(name), copies, String(sku.skuId), String(deviceGoodsID), sku.price ?? "")
    })
}

fileprivate func washGroupedOffers(_ rows: [(String, Int, String, String, String)]) -> [WashAddonOffer] {
    let grouped = Dictionary(grouping: rows, by: { $0.0 })
    return grouped.map { name, items in
        var seen = Set<Int>()
        let variants = items
            .sorted { $0.1 < $1.1 }
            .filter { seen.insert($0.1).inserted }
            .map { WashAddonVariant(copies: $0.1, skuId: $0.2, goodsId: $0.3, price: $0.4) }
        return WashAddonOffer(id: name, title: name, variants: variants)
    }
    .filter { !$0.variants.isEmpty }
    .sorted { $0.title.localizedStandardCompare($1.title) == .orderedAscending }
}

fileprivate func washCopyCount(name: String, feature: String, description: String, fallback: Int) -> Int {
    let pattern = #"(\d+)\s*份"#
    for source in [description, feature, name] {
        guard let range = source.range(of: pattern, options: .regularExpression) else { continue }
        let digits = source[range].filter(\.isNumber)
        if let value = Int(digits), value > 0 { return value }
    }
    return max(fallback, 1)
}

fileprivate func washAddonBaseName(_ raw: String) -> String {
    let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let range = trimmed.range(of: #"\s*\d+\s*份\s*$"#, options: .regularExpression) else {
        return trimmed.isEmpty ? "洗护用品" : trimmed
    }
    let base = trimmed[..<range.lowerBound].trimmingCharacters(in: .whitespacesAndNewlines)
    return base.isEmpty ? trimmed : base
}

fileprivate func washAddonSummary(offers: [WashAddonOffer], counts: [String: Int]) -> String {
    let parts = offers.compactMap { offer -> String? in
        let count = counts[offer.id] ?? 0
        guard count > 0, let variant = offer.variants.first(where: { $0.copies == count }) else { return nil }
        return "\(offer.title) ×\(count)（\(washMoney(variant.price))）"
    }
    guard !parts.isEmpty else { return "" }
    return "已加购：" + parts.joined(separator: "、")
}

fileprivate func washMoney(_ raw: String) -> String {
    let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty { return "+¥0.00" }
    if trimmed.hasPrefix("+") { return trimmed }
    if trimmed.hasPrefix("¥") || trimmed.hasPrefix("￥") { return "+\(trimmed)" }
    let numeric = trimmed.replacingOccurrences(of: "元", with: "")
    if let value = Double(numeric) {
        return String(format: "+¥%.2f", value)
    }
    return "+\(trimmed)"
}

fileprivate func nishiLightHaptic() {
    UIImpactFeedbackGenerator(style: .light).impactOccurred()
}
