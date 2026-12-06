import SwiftUI

public struct NishiIconBadge: View {
    public let systemName: String
    public let tint: Color
    public var size: CGFloat = 34

    public init(systemName: String, tint: Color, size: CGFloat = 34) {
        self.systemName = systemName
        self.tint = tint
        self.size = size
    }

    public var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: size * 0.28, style: .continuous)
                .fill(tint.opacity(0.14))
                .frame(width: size, height: size)
            Image(systemName: systemName)
                .font(.system(size: size * 0.46, weight: .semibold))
                .foregroundStyle(tint)
        }
        .accessibilityHidden(true)
    }
}

public struct NishiStatusPill: View {
    public let text: String
    public let tint: Color

    public init(text: String, tint: Color) {
        self.text = text
        self.tint = tint
    }

    public var body: some View {
        Text(text)
            .font(.caption2.weight(.semibold))
            .foregroundStyle(tint)
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background(tint.opacity(0.14), in: Capsule())
    }
}

public struct NishiSectionHeader: View {
    public let title: String
    public var trailing: String? = nil

    public init(title: String, trailing: String? = nil) {
        self.title = title
        self.trailing = trailing
    }

    public var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title)
                .font(.headline)
                .foregroundStyle(NishiTheme.inkPrimary)
            Spacer()
            if let trailing, !trailing.isEmpty {
                Text(trailing)
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
        }
    }
}

public struct NishiStatTile: View {
    public let title: String
    public let value: String
    public let subtitle: String
    public let icon: String
    public let tint: Color

    public init(title: String, value: String, subtitle: String, icon: String, tint: Color) {
        self.title = title
        self.value = value
        self.subtitle = subtitle
        self.icon = icon
        self.tint = tint
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                NishiIconBadge(systemName: icon, tint: tint, size: 26)
                Text(title)
                    .font(.caption.weight(.medium))
                    .foregroundStyle(NishiTheme.inkSecondary)
                    .lineLimit(1)
            }
            Text(value)
                .font(.title3.weight(.bold))
                .monospacedDigit()
                .foregroundStyle(NishiTheme.inkPrimary)
                .lineLimit(1)
                .minimumScaleFactor(0.75)
            Text(subtitle)
                .font(.caption2)
                .foregroundStyle(NishiTheme.inkSecondary)
                .lineLimit(1)
                .minimumScaleFactor(0.82)
        }
        .frame(maxWidth: .infinity, minHeight: 96, alignment: .leading)
        .padding(12)
        .nishiCard(cornerRadius: 16)
    }
}

public struct NishiEmptyState: View {
    public let systemName: String
    public let title: String
    public let message: String

    public init(systemName: String, title: String, message: String) {
        self.systemName = systemName
        self.title = title
        self.message = message
    }

    public var body: some View {
        VStack(spacing: 10) {
            Image(systemName: systemName)
                .font(.system(size: 36, weight: .regular))
                .foregroundStyle(NishiTheme.inkTertiary)
            Text(title)
                .font(.headline)
                .foregroundStyle(NishiTheme.inkPrimary)
            Text(message)
                .font(.subheadline)
                .foregroundStyle(NishiTheme.inkSecondary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 32)
        .padding(.horizontal, 20)
    }
}

public struct NishiSettingRow<Trailing: View>: View {
    public let icon: String
    public let tint: Color
    public let title: String
    public var subtitle: String? = nil
    public var showsChevron: Bool = false
    @ViewBuilder public let trailing: () -> Trailing

    public init(
        icon: String,
        tint: Color,
        title: String,
        subtitle: String? = nil,
        showsChevron: Bool = false,
        @ViewBuilder trailing: @escaping () -> Trailing
    ) {
        self.icon = icon
        self.tint = tint
        self.title = title
        self.subtitle = subtitle
        self.showsChevron = showsChevron
        self.trailing = trailing
    }

    public var body: some View {
        HStack(spacing: 12) {
            NishiIconBadge(systemName: icon, tint: tint, size: 30)
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.body)
                    .foregroundStyle(NishiTheme.inkPrimary)
                    .lineLimit(1)
                if let subtitle, !subtitle.isEmpty {
                    Text(subtitle)
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 8)
            trailing()
            if showsChevron {
                Image(systemName: "chevron.right")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(NishiTheme.inkTertiary)
            }
        }
        .contentShape(Rectangle())
    }
}

public extension NishiSettingRow where Trailing == EmptyView {
    init(
        icon: String,
        tint: Color,
        title: String,
        subtitle: String? = nil,
        showsChevron: Bool = false
    ) {
        self.init(icon: icon, tint: tint, title: title, subtitle: subtitle, showsChevron: showsChevron) {
            EmptyView()
        }
    }
}

public struct NishiMonogramAvatar: View {
    public let name: String
    public let isSignedIn: Bool
    public var size: CGFloat = 56

    public init(name: String, isSignedIn: Bool, size: CGFloat = 56) {
        self.name = name
        self.isSignedIn = isSignedIn
        self.size = size
    }

    private var initialText: String {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let first = trimmed.first, trimmed != "未登录同学", trimmed != "学生" else {
            return ""
        }
        return String(first).uppercased()
    }

    public var body: some View {
        ZStack {
            Circle()
                .fill(
                    isSignedIn
                        ? LinearGradient(
                            colors: [NishiTheme.accentBlue, NishiTheme.signalIndigo],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                        : LinearGradient(
                            colors: [NishiTheme.inkTertiary.opacity(0.32), NishiTheme.inkTertiary.opacity(0.18)],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                )
                .frame(width: size, height: size)

            if initialText.isEmpty {
                Image(systemName: "person.fill")
                    .font(.system(size: size * 0.44, weight: .semibold))
                    .foregroundStyle(.white)
            } else {
                Text(initialText)
                    .font(.system(size: size * 0.42, weight: .bold, design: .rounded))
                    .foregroundStyle(.white)
            }
        }
        .accessibilityHidden(true)
    }
}

public enum NishiDisplayUtils {
    /// Shortens verbose electricity dorm names such as "西校区_怡馨公寓 2_1层_9113房间" or "东校区 · 3号公寓 412".
    public static func cleanDormRoomName(_ raw: String?) -> String {
        let trimmed = raw?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !trimmed.isEmpty else { return "" }

        let parts = trimmed
            .components(separatedBy: CharacterSet(charactersIn: "_·•"))
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }

        guard parts.count > 1 else {
            if trimmed.hasSuffix("房间"), trimmed.count > 2 {
                return String(trimmed.dropLast(2)) + "室"
            }
            return trimmed
        }

        let filtered = parts.enumerated().compactMap { idx, token -> String? in
            if idx == 0 && token.hasSuffix("校区") && parts.count >= 2 {
                return nil
            }
            if token.range(of: #"^\d+层$"#, options: .regularExpression) != nil && parts.count >= 3 {
                return nil
            }
            if token.hasSuffix("房间"), token.count > 2 {
                return String(token.dropLast(2))
            }
            return token
        }

        return (filtered.isEmpty ? parts : filtered).joined(separator: " · ")
    }

    public static func mondayAlignedWeekStart(from date: Date) -> Date {
        let cal = NishiFormat.shanghaiCalendar
        let start = cal.startOfDay(for: date)
        let weekday = cal.component(.weekday, from: start) // 1=Sun, 2=Mon..7=Sat
        let daysSinceMonday = (weekday + 5) % 7
        return cal.date(byAdding: .day, value: -daysSinceMonday, to: start) ?? start
    }
}
