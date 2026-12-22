import CoreGraphics
import CoreImage
import CoreImage.CIFilterBuiltins
import Foundation
import SwiftUI

/// In-memory-only render cache for crisp native Code 128 barcodes and QR codes.
/// Never persists rendered code bitmaps to disk.
final class PickupBarcodeCache: @unchecked Sendable {
    static let shared = PickupBarcodeCache()

    struct Key: Hashable {
        let content: String
        let format: IdentityCodeFormat
        let targetWidthPx: Int
    }

    private let lock = NSLock()
    private let capacity: Int
    private var entries: [Key: CGImage] = [:]
    private var order: [Key] = []
    private var renderHits = 0
    private var renderMisses = 0

    init(capacity: Int = 12) {
        self.capacity = max(1, capacity)
    }

    func image(for content: String, format: IdentityCodeFormat, targetWidthPx: Int) -> CGImage? {
        let bucket = max(64, min(targetWidthPx, 2048))
        let key = Key(content: content, format: format, targetWidthPx: bucket)
        lock.lock()
        if let existing = entries[key] {
            renderHits += 1
            lock.unlock()
            return existing
        }
        lock.unlock()

        guard let generated = PickupBarcodeRenderer.generateCGImage(
            content: content,
            format: format,
            targetWidthPx: bucket
        ) else {
            return nil
        }

        lock.lock()
        renderMisses += 1
        entries[key] = generated
        order.removeAll { $0 == key }
        order.append(key)
        while order.count > capacity {
            let evicted = order.removeFirst()
            entries.removeValue(forKey: evicted)
        }
        lock.unlock()
        return generated
    }

    func clear() {
        lock.lock()
        entries.removeAll()
        order.removeAll()
        lock.unlock()
    }

    var stats: (hits: Int, misses: Int, count: Int) {
        lock.lock()
        defer { lock.unlock() }
        return (renderHits, renderMisses, entries.count)
    }
}

/// Crisp native Code 128 (single-scanline) and QR renderer using CoreImage.
enum PickupBarcodeRenderer {
    static let maxBarcodeLength = 80
    static let maxQRUTF8Bytes = 2048
    static let qrQuietZoneModules = 4

    private static let context = CIContext()

    static func canRender(_ content: String, format: IdentityCodeFormat) -> Bool {
        guard !content.isEmpty else { return false }
        switch format {
        case .barcode:
            guard content.count <= maxBarcodeLength else { return false }
            return content.unicodeScalars.allSatisfy { $0.value >= 0x20 && $0.value <= 0x7E }
        case .qr:
            return content.utf8.count <= maxQRUTF8Bytes
        }
    }

    /// Generates an exact pure black/white grayscale `CGImage`.
    /// - Code 128: renders a single 1px-tall scanline integer-scaled to `targetWidthPx` so every bar module
    ///   has identical pixel width and SwiftUI stretches vertically with `.interpolation(.none)`.
    /// - QR: includes a 4-module pure white quiet zone and integer-scales each module uniformly.
    static func generateCGImage(
        content: String,
        format: IdentityCodeFormat,
        targetWidthPx: Int = 960
    ) -> CGImage? {
        guard canRender(content, format: format) else { return nil }
        let clampedWidth = max(64, min(targetWidthPx, 2048))
        switch format {
        case .barcode:
            return generateSingleScanlineCode128(content: content, targetWidthPx: clampedWidth)
        case .qr:
            return generateQRCode(content: content, targetSidePx: clampedWidth)
        }
    }

    private static func generateSingleScanlineCode128(content: String, targetWidthPx: Int) -> CGImage? {
        let filter = CIFilter.code128BarcodeGenerator()
        filter.message = Data(content.utf8)
        filter.quietSpace = 10
        filter.barcodeHeight = 1
        guard let output = filter.outputImage else { return nil }
        guard let native = renderGrayscaleBytes(from: output) else { return nil }

        let nativeWidth = native.width
        let sampleRow = native.height / 2
        let rowOffset = sampleRow * nativeWidth
        let scaleX = max(1, targetWidthPx / max(1, nativeWidth))
        let outWidth = nativeWidth * scaleX
        var pixels = [UInt8](repeating: 255, count: outWidth)

        for x in 0..<nativeWidth {
            let value: UInt8 = native.bytes[rowOffset + x] < 128 ? 0 : 255
            let base = x * scaleX
            for dx in 0..<scaleX {
                pixels[base + dx] = value
            }
        }
        return makeGrayscaleCGImage(pixels: pixels, width: outWidth, height: 1)
    }

    private static func generateQRCode(content: String, targetSidePx: Int) -> CGImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(content.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage else { return nil }
        guard let native = renderGrayscaleBytes(from: output) else { return nil }

        let quiet = qrQuietZoneModules
        let modulesW = native.width + quiet * 2
        let modulesH = native.height + quiet * 2
        let maxModules = max(modulesW, modulesH)
        let scale = max(1, targetSidePx / max(1, maxModules))
        let outWidth = modulesW * scale
        let outHeight = modulesH * scale
        var pixels = [UInt8](repeating: 255, count: outWidth * outHeight)

        for y in 0..<native.height {
            let srcRow = y * native.width
            let dstStartY = (y + quiet) * scale
            for x in 0..<native.width {
                if native.bytes[srcRow + x] < 128 {
                    let dstStartX = (x + quiet) * scale
                    for dy in 0..<scale {
                        let rowBase = (dstStartY + dy) * outWidth + dstStartX
                        for dx in 0..<scale {
                            pixels[rowBase + dx] = 0
                        }
                    }
                }
            }
        }
        return makeGrayscaleCGImage(pixels: pixels, width: outWidth, height: outHeight)
    }

    private static func renderGrayscaleBytes(from image: CIImage) -> (bytes: [UInt8], width: Int, height: Int)? {
        let extent = image.extent.integral
        let width = Int(extent.width)
        let height = Int(extent.height)
        guard width > 0, height > 0 else { return nil }
        guard let rawCG = context.createCGImage(image, from: extent) else { return nil }

        var bytes = [UInt8](repeating: 255, count: width * height)
        let colorSpace = CGColorSpaceCreateDeviceGray()
        let bitmapInfo = CGImageAlphaInfo.none.rawValue
        let drawn: Bool = bytes.withUnsafeMutableBytes { buffer in
            guard let baseAddress = buffer.baseAddress,
                  let cgContext = CGContext(
                      data: baseAddress,
                      width: width,
                      height: height,
                      bitsPerComponent: 8,
                      bytesPerRow: width,
                      space: colorSpace,
                      bitmapInfo: bitmapInfo
                  ) else {
                return false
            }
            cgContext.interpolationQuality = .none
            cgContext.draw(rawCG, in: CGRect(x: 0, y: 0, width: width, height: height))
            return true
        }
        return drawn ? (bytes, width, height) : nil
    }

    private static func makeGrayscaleCGImage(pixels: [UInt8], width: Int, height: Int) -> CGImage? {
        guard width > 0, height > 0, pixels.count == width * height else { return nil }
        let data = Data(pixels) as CFData
        guard let provider = CGDataProvider(data: data) else { return nil }
        return CGImage(
            width: width,
            height: height,
            bitsPerComponent: 8,
            bitsPerPixel: 8,
            bytesPerRow: width,
            space: CGColorSpaceCreateDeviceGray(),
            bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
            provider: provider,
            decode: nil,
            shouldInterpolate: false,
            intent: .defaultIntent
        )
    }
}

struct PickupBarcodeView: View {
    @Environment(\.displayScale) private var displayScale
    @Environment(\.colorScheme) private var colorScheme

    let content: String
    let format: IdentityCodeFormat
    let targetWidth: CGFloat
    var barHeight: CGFloat = 104
    var qrSide: CGFloat = 160
    var cache: PickupBarcodeCache = .shared

    var body: some View {
        let pixelWidth = max(120, Int((targetWidth * max(displayScale, 1)).rounded()))
        if let cgImage = cache.image(for: content, format: format, targetWidthPx: pixelWidth) {
            Group {
                if format == .barcode {
                    Image(decorative: cgImage, scale: 1)
                        .interpolation(.none)
                        .resizable()
                        .frame(maxWidth: .infinity)
                        .frame(height: barHeight)
                        .padding(.vertical, colorScheme == .dark ? 10 : 6)
                        .padding(.horizontal, 8)
                } else {
                    Image(decorative: cgImage, scale: 1)
                        .interpolation(.none)
                        .resizable()
                        .aspectRatio(1, contentMode: .fit)
                        .frame(maxWidth: qrSide, maxHeight: qrSide)
                        .padding(6)
                }
            }
            .background(Color.white, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        } else {
            Text("无法显示身份码，请刷新")
                .font(.subheadline)
                .foregroundStyle(NishiTheme.inkSecondary)
                .frame(maxWidth: .infinity, minHeight: format == .barcode ? barHeight : qrSide)
        }
    }
}
