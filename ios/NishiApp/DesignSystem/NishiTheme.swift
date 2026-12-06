import NishiCore
import SwiftUI

public enum NishiTheme {
    public static let canvasBackground = Color(uiColor: .systemGroupedBackground)
    public static let cardBackground = Color(uiColor: .secondarySystemGroupedBackground)
    public static let secondarySurface = Color(uiColor: .tertiarySystemGroupedBackground)
    public static let hairline = Color(uiColor: .separator)

    public static let inkPrimary = Color(uiColor: .label)
    public static let inkSecondary = Color(uiColor: .secondaryLabel)
    public static let inkTertiary = Color(uiColor: .tertiaryLabel)

    public static let accentBlue = Color.accentColor
    public static let signalGreen = Color(uiColor: .systemGreen)
    public static let signalOrange = Color(uiColor: .systemOrange)
    public static let signalRed = Color(uiColor: .systemRed)
    public static let signalIndigo = Color(uiColor: .systemIndigo)
    public static let signalTeal = Color(uiColor: .systemTeal)
}

public struct NishiCoursePalette: Sendable, Equatable {
    public let container: Color
    public let title: Color
    public let body: Color
    public let dot: Color

    private static let hues: [Double] = [0, 25, 50, 85, 130, 165, 195, 225, 265, 300, 330, 355]

    public static func palette(at index: Int, dark: Bool) -> NishiCoursePalette {
        let count = hues.count
        let idx = ((index % count) + count) % count
        let h = hues[idx] / 360.0
        if dark {
            return NishiCoursePalette(
                container: Color(hue: h, saturation: 0.36, brightness: 0.24),
                title: Color(hue: h, saturation: 0.40, brightness: 0.94),
                body: Color(hue: h, saturation: 0.28, brightness: 0.82),
                dot: Color(hue: h, saturation: 0.68, brightness: 0.72)
            )
        } else {
            return NishiCoursePalette(
                container: Color(hue: h, saturation: 0.22, brightness: 0.96),
                title: Color(hue: h, saturation: 0.68, brightness: 0.34),
                body: Color(hue: h, saturation: 0.56, brightness: 0.40),
                dot: Color(hue: h, saturation: 0.65, brightness: 0.52)
            )
        }
    }

    public static func paletteMap(for courses: [CourseBlock], dark: Bool) -> [String: NishiCoursePalette] {
        let grouped = Dictionary(grouping: courses, by: \.name)
        var result: [String: NishiCoursePalette] = [:]
        var usedByCourse: [String: Int] = [:]
        let sortedNames = grouped.keys.sorted()

        for name in sortedNames {
            let weeks = Set(grouped[name]?.flatMap(\.weeks) ?? [])
            var usedIndices = Set<Int>()
            for (otherName, idx) in usedByCourse {
                let otherWeeks = Set(grouped[otherName]?.flatMap(\.weeks) ?? [])
                if !weeks.isDisjoint(with: otherWeeks) {
                    usedIndices.insert(idx)
                }
            }
            let fallback = (sortedNames.firstIndex(of: name) ?? 0) % hues.count
            let chosen = (0..<hues.count).first { !usedIndices.contains($0) } ?? fallback
            usedByCourse[name] = chosen
            result[name] = palette(at: chosen, dark: dark)
        }
        return result
    }
}

public extension View {
    func nishiCard(cornerRadius: CGFloat = 16) -> some View {
        self
            .background(NishiTheme.cardBackground, in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .strokeBorder(NishiTheme.hairline.opacity(0.28), lineWidth: 0.5)
            )
    }

    @ViewBuilder
    func nishiGlassSurface(cornerRadius: CGFloat = 20) -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            self.glassEffect(.regular, in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
        } else {
            self
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                        .strokeBorder(Color.white.opacity(0.22), lineWidth: 0.5)
                )
        }
        #else
        self
            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .strokeBorder(Color.white.opacity(0.22), lineWidth: 0.5)
            )
        #endif
    }
}
