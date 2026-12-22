import Foundation

/// 聚合码编码策略接口（输入为「平台 → 身份码内容」有序序列或映射）
public protocol AggFormat: Sendable {
    /// 策略名（UI 展示）
    var name: String { get }

    /// 格式说明（UI 展示）
    var desc: String { get }

    /// 按给定顺序编码
    func encode(_ orderedCodes: [(PickupPlatform, String)]) -> String
}

public extension AggFormat {
    /// 按平台枚举固定顺序（PDD, TAOBAO, SF）编码字典，保证结果确定性。
    func encode(_ codes: [PickupPlatform: String]) -> String {
        let ordered = PickupPlatform.allCases.compactMap { platform -> (PickupPlatform, String)? in
            guard let value = codes[platform] else { return nil }
            return (platform, value)
        }
        return encode(ordered)
    }
}

/// 聚合码编码策略集合（与 Android AggFormats 逐字对齐）
public enum AggFormats {
    /// 返回全部候选策略（顺序即 UI 默认切换顺序）
    public static func all() -> [any AggFormat] {
        [V1Pipe(), V2LenPrefix(), V3Json(), V4Tsv(), V5Hex()]
    }

    /// 校验/解析辅助：V2LenPrefix 可无损解析回平台 → 内容映射
    public static func decodeV2(_ raw: String) -> [PickupPlatform: String]? {
        guard raw.hasPrefix("AGG2") else { return nil }
        let chars = Array(raw.dropFirst(4))
        var out: [PickupPlatform: String] = [:]
        var i = 0
        while i < chars.count {
            guard i + 5 <= chars.count else { return nil }
            let marker = chars[i]
            guard let platform = PickupPlatform.allCases.first(where: { $0.rawValue.first == marker }) else {
                return nil
            }
            let lenStr = String(chars[(i + 1)..<(i + 5)])
            guard let len = Int(lenStr), len >= 0, i + 5 + len <= chars.count else {
                return nil
            }
            let content = String(chars[(i + 5)..<(i + 5 + len)])
            out[platform] = content
            i += 5 + len
        }
        return out
    }

    /// V1 —— 竖线分隔拼接
    /// 与 Android Kotlin `joinToString("|", prefix = "AGG1")` 保持一致
    public struct V1Pipe: AggFormat {
        public let name = "V1 竖线拼接"
        public let desc = "AGG1|P:xxx|T:xxx|S:xxx"

        public init() {}

        public func encode(_ orderedCodes: [(PickupPlatform, String)]) -> String {
            let body = orderedCodes.map { platform, content in
                let letter: Character
                switch platform {
                case .pdd: letter = "P"
                case .taobao: letter = "T"
                case .sf: letter = "S"
                }
                return "\(letter):\(content)"
            }.joined(separator: "|")
            return "AGG1" + body
        }
    }

    /// V2 —— 长度前缀（二进制安全、可无损解析）
    /// 格式：AGG2 + 循环[平台字母 + 4位内容长度 + 内容]
    public struct V2LenPrefix: AggFormat {
        public let name = "V2 长度前缀"
        public let desc = "AGG2 + [平台1字符+4位长度+内容]×N，可无损解析"

        public init() {}

        public func encode(_ orderedCodes: [(PickupPlatform, String)]) -> String {
            var result = "AGG2"
            for (platform, content) in orderedCodes {
                if let first = platform.rawValue.first {
                    result.append(first)
                }
                let lenText = String(content.count)
                if lenText.count < 4 {
                    result.append(String(repeating: "0", count: 4 - lenText.count))
                }
                result.append(lenText)
                result.append(content)
            }
            return result
        }
    }

    /// V3 —— 紧凑 JSON（通用工具可读）
    /// 格式：{"v":1,"p":"PDD:xxx;TB:xxx;..."}
    public struct V3Json: AggFormat {
        public let name = "V3 紧凑JSON"
        public let desc = #"{"v":1,"p":"PDD:xxx;TB:xxx;..."}"#

        public init() {}

        public func encode(_ orderedCodes: [(PickupPlatform, String)]) -> String {
            let inner = orderedCodes.map { "\($0.0.rawValue):\($0.1)" }.joined(separator: ";")
            return "{\"v\":1,\"p\":\"\(inner)\"}"
        }
    }

    /// V4 —— 制表符分隔
    /// 格式：PDD<TAB>xxx<TAB>TAOBAO<TAB>xxx...
    public struct V4Tsv: AggFormat {
        public let name = "V4 制表符分隔"
        public let desc = "平台名\\t内容 依次拼接，无包头"

        public init() {}

        public func encode(_ orderedCodes: [(PickupPlatform, String)]) -> String {
            orderedCodes.map { "\($0.0.rawValue)\t\($0.1)" }.joined(separator: "\t")
        }
    }

    /// V5 —— 纯内容顺连
    public struct V5Hex: AggFormat {
        public let name = "V5 纯内容顺连"
        public let desc = "无包头无分隔，四段内容直接顺连（兼容性极限测试）"

        public init() {}

        public func encode(_ orderedCodes: [(PickupPlatform, String)]) -> String {
            orderedCodes.map(\.1).joined()
        }
    }
}
