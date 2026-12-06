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
