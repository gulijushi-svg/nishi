import SwiftUI
import UIKit

struct PickupServiceView: View {
    @State private var notice: String?
    @State private var failure: String?
    @State private var opening = false

    var body: some View {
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
        .background(NishiTheme.canvasBackground)
        .navigationTitle("快递取件")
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
