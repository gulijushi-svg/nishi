import SwiftUI
import UIKit

struct PickupServiceView: View {
    @State private var notice: String?
    @State private var noticeIsError = false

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

                destinationSection(.code, tint: NishiTheme.signalIndigo)
                destinationSection(.list, tint: NishiTheme.signalOrange)

                if let notice {
                    NishiBanner(text: notice, tint: noticeIsError ? NishiTheme.signalRed : NishiTheme.inkSecondary)
                }
            }
            .padding(16)
        }
        .background(NishiTheme.canvasBackground)
        .navigationTitle("快递取件")
        .navigationBarTitleDisplayMode(.inline)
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
                    .accessibilityIdentifier("pickup.\(destination.id)")
                    if index < items.count - 1 {
                        Divider().padding(.leading, 62)
                    }
                }
            }
            .nishiCard(cornerRadius: 20)
        }
    }

    private func open(_ destination: PickupDestination) {
        NishiHaptics.selection()
        let choice = PickupLaunch.choose(destination) { UIApplication.shared.canOpenURL($0) }
        notice = choice.notice
        noticeIsError = {
            if case .unavailable = choice { return true }
            return false
        }()
        if let url = choice.url {
            UIApplication.shared.open(url)
        }
    }
}
