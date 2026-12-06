// CURSOR-OWNED: Cursor expands Features/Services/ with full Electricity binding, Water control & Wash ordering screens.
import NishiCore
import SwiftUI

public struct ServicesEntryView: View {
    @Environment(AppEnvironment.self) private var env

    public init() {}

    public var body: some View {
        NavigationStack {
            List {
                Section("宿舍电费") {
                    if let room = env.electricitySnapshot?.rooms.first {
                        HStack {
                            NishiIconBadge(systemName: "bolt.fill", tint: NishiTheme.signalOrange)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(room.roomName).font(.body.weight(.semibold))
                                Text(room.isPoweredOn ? "供电正常 · 已用 \(String(format: "%.1f", room.usedKwh)) 度" : "已断电")
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.inkSecondary)
                            }
                            Spacer()
                            Text("\(String(format: "%.1f", room.remainingKwh)) 度")
                                .font(.headline.monospacedDigit())
                                .foregroundStyle(NishiTheme.signalOrange)
                        }
                    } else {
                        Text("暂未绑定宿舍电费")
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                }

                Section("校园饮水与洗衣") {
                    HStack {
                        NishiIconBadge(systemName: "drop.fill", tint: NishiTheme.signalTeal)
                        Text("校园饮水")
                        Spacer()
                        Text(env.isDemoMode ? "2 台常用设备" : "点击配置")
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                    HStack {
                        NishiIconBadge(systemName: "washer.fill", tint: NishiTheme.accentBlue)
                        Text("校园洗衣")
                        Spacer()
                        Text(env.isDemoMode ? "3 台设备 · 2 台空闲" : "点击配置")
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                }
            }
            .navigationTitle("校园服务")
        }
    }
}
