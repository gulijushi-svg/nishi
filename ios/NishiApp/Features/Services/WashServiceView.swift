// CURSOR-OWNED: laundry login, devices, SKUs, add-ons, and orders.
import NishiCore
import SwiftUI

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
    @State private var openedOrder: OpenedWashOrder?
    @State private var orderDetail: WashOrderDetail?
    @State private var isBusy = false
    @State private var message: String?
    @State private var messageIsError = false

    var body: some View {
        List {
            if let message {
                Section {
                    NishiBanner(text: message, tint: messageIsError ? NishiTheme.signalRed : NishiTheme.signalGreen)
                }
            }
            if token.isEmpty {
                loginSection
            } else {
                accountSection
                deviceSection
                if selectedID != nil {
                    packageSection
                }
                orderSection
                Section {
                    Button("退出洗衣账号", role: .destructive) { logout() }
                }
            }
        }
        .navigationTitle("校园洗衣")
        .navigationBarTitleDisplayMode(.inline)
        .task { await restore() }
        .task(id: selectedID) { await loadSelection() }
        .sheet(item: $openedOrder) { selection in
            WashOrderSheet(order: selection.order, detail: orderDetail)
        }
    }

    private var loginSection: some View {
        Section("短信登录") {
            TextField("手机号", text: $phone)
                .keyboardType(.phonePad)
                .textContentType(.telephoneNumber)
            Button(smsSeconds > 0 ? "\(smsSeconds) 秒后可重发" : "获取短信验证码") {
                Task { await sendSMS() }
            }
            .disabled(!phoneOK || smsSeconds > 0 || isBusy)
            TextField("短信验证码", text: $smsCode)
                .keyboardType(.numberPad)
            Button(isBusy ? "正在登录" : "登录") {
                Task { await login() }
            }
            .disabled(!phoneOK || smsCode.isEmpty || isBusy)
            if env.isDemoMode {
                Button("使用演示账号") {
                    phone = "13800001234"
                    smsCode = "000000"
                    Task { await login() }
                }
            }
        }
    }

    private var accountSection: some View {
        Section("账户") {
            LabeledContent("手机号", value: user?.phone ?? phone)
            LabeledContent("余额", value: user?.balance.map { "\($0) 元" } ?? "--")
        }
    }

    private var deviceSection: some View {
        Section(devices.isEmpty ? "常用设备" : "常用设备 \(devices.count)") {
            if devices.isEmpty {
                Text("还没有常用设备。")
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
            ForEach(devices) { device in
                Button {
                    selectedID = device.goodsId
                } label: {
                    HStack(spacing: 12) {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(device.goodsName ?? "洗衣设备 \(device.goodsId)")
                                .font(.body.weight(.semibold))
                                .foregroundStyle(NishiTheme.inkPrimary)
                            Text(device.orgName ?? "洗衣房")
                                .font(.caption)
                                .foregroundStyle(NishiTheme.inkSecondary)
                        }
                        Spacer()
                        NishiStatusPill(
                            text: device.isIdle ? "空闲" : "使用中",
                            tint: device.isIdle ? NishiTheme.signalGreen : NishiTheme.signalOrange
                        )
                        if selectedID == device.goodsId {
                            Image(systemName: "checkmark.circle.fill")
                                .foregroundStyle(NishiTheme.accentBlue)
                        }
                    }
                }
            }
        }
    }

    private var packageSection: some View {
        Section {
            if let detail {
                VStack(alignment: .leading, spacing: 4) {
                    Text(detail.name ?? "设备详情")
                        .font(.body.weight(.semibold))
                    Text([detail.orgName, detail.brandName].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · "))
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                    if let phone = detail.serviceTelephone, !phone.isEmpty {
                        Text("客服 \(phone)")
                            .font(.caption2)
                            .foregroundStyle(NishiTheme.inkTertiary)
                    }
                }
                .padding(.vertical, 4)
            }
            if skus.isEmpty {
                Text(isBusy ? "正在读取套餐" : "这台设备没有返回套餐")
                    .foregroundStyle(NishiTheme.inkSecondary)
            } else {
                ForEach(skus) { sku in
                    HStack {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(sku.name ?? "套餐 \(sku.skuId)")
                                .font(.subheadline.weight(.semibold))
                            Text([sku.feature, sku.unit].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · "))
                                .font(.caption)
                                .foregroundStyle(NishiTheme.inkSecondary)
                        }
                        Spacer()
                        Text(priceText(sku.price))
                            .font(.subheadline.weight(.semibold))
                            .monospacedDigit()
                    }
                }
            }
            if !addons.isEmpty {
                ForEach(addons) { addon in
                    VStack(alignment: .leading, spacing: 3) {
                        HStack {
                            Text(addon.name.isEmpty ? "加购" : addon.name)
                                .font(.subheadline.weight(.semibold))
                            Spacer()
                            Text(priceText(addon.price))
                                .monospacedDigit()
                        }
                        Text([addon.feature, addon.description].filter { !$0.isEmpty }.joined(separator: " · "))
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                }
            }
        } header: {
            Text("套餐与加购")
        }
    }

    private var orderSection: some View {
        Section("订单") {
            if orders.isEmpty {
                Text("还没有洗衣订单")
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
            ForEach(orders, id: \.stableId) { order in
                Button {
                    Task { await open(order) }
                } label: {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(order.machineName ?? "洗衣订单")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(NishiTheme.inkPrimary)
                            Spacer()
                            NishiStatusPill(text: washStatus(order.orderStatus), tint: order.orderStatus == 3 ? NishiTheme.signalTeal : NishiTheme.inkSecondary)
                        }
                        Text([order.machineFunctionName, order.shopName, order.createTime].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · "))
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                        HStack {
                            if let price = order.payPrice, !price.isEmpty {
                                Text("实付 \(price) 元")
                            }
                            Spacer()
                            if order.orderStatus == 3, order.markMinutes > 0, let start = washStartDate(order.createTime) {
                                WashRemainLabel(start: start, minutes: order.markMinutes)
                            } else if order.markMinutes > 0 {
                                Text("\(order.markMinutes) 分钟")
                                    .foregroundStyle(NishiTheme.inkTertiary)
                            }
                        }
                        .font(.caption.monospacedDigit())
                    }
                }
            }
        }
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
            let newToken = try await env.washService.login(phone: phone, code: smsCode.trimmingCharacters(in: .whitespacesAndNewlines))
            token = newToken
            if !env.isDemoMode {
                try? env.keychain.saveString(newToken, forKey: KeychainKey.washToken)
                try? env.keychain.saveString(phone, forKey: KeychainKey.washPhone)
            }
            show("洗衣账号已登录", error: false)
            await loadAccountData()
        } catch {
            show(error.localizedDescription, error: true)
        }
    }

    private func loadAccountData() async {
        guard !token.isEmpty else { return }
        user = try? await env.washService.validateSession(token: token)
        do {
            devices = try await env.washService.latestUsed(token: token)
            if selectedID == nil {
                selectedID = devices.first?.goodsId
            }
            let page = try await env.washService.orderList(token: token, page: 1, pageSize: 20)
            orders = page.items ?? []
        } catch {
            show(error.localizedDescription, error: true)
        }
    }

    private func loadSelection() async {
        guard let goodsID = selectedID, !token.isEmpty else {
            detail = nil
            skus = []
            addons = []
            return
        }
        do {
            detail = try await env.washService.goodsDetails(token: token, goodsId: goodsID)
            skus = try await env.washService.goodsSkus(token: token, goodsId: goodsID)
            addons = try await env.washService.attachList(token: token, goodsId: goodsID)
        } catch {
            show(error.localizedDescription, error: true)
        }
    }

    private func open(_ order: WashOrderItem) async {
        openedOrder = OpenedWashOrder(order: order)
        orderDetail = nil
        let identifier = order.orderNo ?? order.id ?? ""
        guard !identifier.isEmpty else { return }
        orderDetail = try? await env.washService.orderDetail(token: token, orderId: identifier)
    }

    private func logout() {
        token = ""
        user = nil
        devices = []
        orders = []
        selectedID = nil
        detail = nil
        skus = []
        addons = []
        if !env.isDemoMode {
            env.keychain.delete(forKey: KeychainKey.washToken)
        }
        show("已退出洗衣账号", error: false)
    }

    private func show(_ text: String, error: Bool) {
        message = text
        messageIsError = error
    }

    private func priceText(_ raw: String?) -> String {
        guard let raw, !raw.isEmpty else { return "--" }
        return raw.hasSuffix("元") ? raw : "\(raw) 元"
    }

    private func washStatus(_ status: Int) -> String {
        switch status {
        case 1: return "待支付"
        case 2: return "已支付"
        case 3: return "进行中"
        case 4: return "已完成"
        case 5: return "已取消"
        default: return "状态 \(status)"
        }
    }
}

private struct WashRemainLabel: View {
    let start: Date
    let minutes: Int

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let remain = minutes * 60 - Int(context.date.timeIntervalSince(start))
            if remain <= 0 {
                Text("时长已结束")
                    .foregroundStyle(NishiTheme.inkTertiary)
            } else {
                Text(String(format: "剩余 %02d:%02d", remain / 60, remain % 60))
                    .foregroundStyle(NishiTheme.signalTeal)
            }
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
                if order.orderStatus == 3, order.markMinutes > 0, let start = washStartDate(order.createTime) {
                    Section {
                        WashRemainLabel(start: start, minutes: order.markMinutes)
                            .font(.title3.weight(.semibold))
                            .monospacedDigit()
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

private func washStartDate(_ raw: String?) -> Date? {
    guard let raw else { return nil }
    let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty else { return nil }
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "zh_CN")
    formatter.timeZone = TimeZone(identifier: "Asia/Shanghai")
    for pattern in ["yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd HH:mm"] {
        formatter.dateFormat = pattern
        if let date = formatter.date(from: text) { return date }
    }
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = formatter.timeZone
    if text.hasPrefix("今天") {
        let clock = text.replacingOccurrences(of: "今天", with: "").trimmingCharacters(in: .whitespaces)
        formatter.dateFormat = "HH:mm"
        guard let time = formatter.date(from: clock) else { return nil }
        let hour = calendar.component(.hour, from: time)
        let minute = calendar.component(.minute, from: time)
        var parts = calendar.dateComponents([.year, .month, .day], from: Date())
        parts.hour = hour
        parts.minute = minute
        parts.timeZone = formatter.timeZone
        return calendar.date(from: parts)
    }
    return nil
}

private struct OpenedWashOrder: Identifiable {
    let id = UUID()
    let order: WashOrderItem
}
