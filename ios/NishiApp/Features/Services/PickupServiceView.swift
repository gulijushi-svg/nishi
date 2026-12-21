import SwiftUI
import UIKit

struct PickupServiceView: View {
    @State private var notice: String?
    @State private var failure: String?
    @State private var opening = false
    @State private var showIdentity = PickupIdentityLaunch.openIdentityTab

    var body: some View {
        VStack(spacing: 0) {
            pagePicker
            if showIdentity {
                PickupIdentityView()
            } else {
                packagesPage
            }
        }
        .background(NishiTheme.canvasBackground)
        .navigationTitle("快递")
        .navigationBarTitleDisplayMode(.inline)
        .alert("无法打开快递服务", isPresented: Binding(
            get: { failure != nil },
            set: { if !$0 { failure = nil } }
        )) {
            Button("知道了", role: .cancel) { failure = nil }
        } message: {
            Text(failure ?? "")
        }
    }

    private var pagePicker: some View {
        HStack(spacing: 0) {
            pageTab(title: "包裹", systemImage: "shippingbox", selected: !showIdentity, identifier: "pickup.tab.packages") {
                showIdentity = false
            }
            pageTab(title: "身份码", systemImage: "qrcode", selected: showIdentity, identifier: "pickup.tab.identity") {
                showIdentity = true
            }
        }
        .padding(3)
        .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .padding(.bottom, 4)
    }

    private func pageTab(title: String, systemImage: String, selected: Bool, identifier: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 6) {
                Image(systemName: systemImage)
                    .font(.system(size: 15, weight: .semibold))
                Text(title)
                    .font(.subheadline.weight(selected ? .bold : .medium))
            }
            .foregroundStyle(selected ? NishiTheme.accentBlue : NishiTheme.inkSecondary)
            .frame(maxWidth: .infinity, minHeight: 40)
            .background(selected ? NishiTheme.cardBackground : Color.clear, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier(identifier)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private var packagesPage: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("取件码和快递列表")
                        .font(.title3.weight(.bold))
                        .foregroundStyle(NishiTheme.inkPrimary)
                    Text("打开拼多多、菜鸟或淘宝查看。泥石不读取、也不保存包裹信息。")
                        .font(.subheadline)
                        .foregroundStyle(NishiTheme.inkSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(18)
                .frame(maxWidth: .infinity, alignment: .leading)
                .nishiCard(cornerRadius: 20)

                if let notice {
                    NishiBanner(text: notice, tint: NishiTheme.inkSecondary)
                }

                destinationSection(.code, tint: NishiTheme.signalIndigo)
                destinationSection(.list, tint: NishiTheme.signalOrange)
            }
            .padding(16)
        }
    }

    private func destinationSection(_ group: PickupDestination.Group, tint: Color) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            NishiSectionHeader(title: group.rawValue)
            VStack(spacing: 0) {
                let items = PickupDestination.inGroup(group)
                ForEach(Array(items.enumerated()), id: \.element.id) { index, destination in
                    Button {
                        open(destination)
                    } label: {
                        HStack(spacing: 12) {
                            NishiIconBadge(systemName: destination.systemImage, tint: tint, size: 34)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(destination.title)
                                    .font(.body.weight(.semibold))
                                    .foregroundStyle(NishiTheme.inkPrimary)
                                Text(destination.detail)
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.inkSecondary)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            Image(systemName: "arrow.up.forward")
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(NishiTheme.inkTertiary)
                        }
                        .padding(.horizontal, 16)
                        .padding(.vertical, 12)
                        .frame(minHeight: 60)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .disabled(opening)
                    .accessibilityIdentifier("pickup.\(destination.id)")
                    if index < items.count - 1 {
                        Divider().padding(.leading, 62)
                    }
                }
            }
            .nishiCard(cornerRadius: 20)
        }
    }

    @MainActor
    private func open(_ destination: PickupDestination) {
        guard !opening else { return }
        opening = true
        notice = nil
        NishiHaptics.selection()
        Task { @MainActor in
            defer { opening = false }
            let result = await PickupLaunch.launch(
                destination,
                canOpen: { UIApplication.shared.canOpenURL($0) },
                open: { await UIApplication.shared.open($0, options: [:]) }
            )
            switch result {
            case .app, .web:
                notice = result.notice
            case .unavailable, .failed:
                failure = result.notice
            }
        }
    }
}
