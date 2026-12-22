import Foundation

/// Type-safe, Sendable JSON value preserving exact JSON primitive types
/// (distinguishing Bool, Int64, Double, String, Null cleanly like kotlinx.serialization.json).
public enum PickupJSON: Sendable, Equatable, Codable {
    case object([String: PickupJSON])
    case array([PickupJSON])
    case string(String)
    case int(Int64)
    case double(Double)
    case bool(Bool)
    case null

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let boolValue = try? container.decode(Bool.self) {
            self = .bool(boolValue)
        } else if let intValue = try? container.decode(Int64.self) {
            self = .int(intValue)
        } else if let doubleValue = try? container.decode(Double.self) {
            self = .double(doubleValue)
        } else if let stringValue = try? container.decode(String.self) {
            self = .string(stringValue)
        } else if let arrayValue = try? container.decode([PickupJSON].self) {
            self = .array(arrayValue)
        } else if let objectValue = try? container.decode([String: PickupJSON].self) {
            self = .object(objectValue)
        } else {
            throw DecodingError.dataCorruptedError(in: container, debugDescription: "Unsupported JSON value")
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .null:
            try container.encodeNil()
        case .bool(let value):
            try container.encode(value)
        case .int(let value):
            try container.encode(value)
        case .double(let value):
            try container.encode(value)
        case .string(let value):
            try container.encode(value)
        case .array(let value):
            try container.encode(value)
        case .object(let value):
            try container.encode(value)
        }
    }

    public static func parse(_ text: String) throws -> PickupJSON {
        guard let data = text.data(using: .utf8) else {
            throw PickupTransportError("Invalid UTF-8 JSON")
        }
        return try JSONDecoder().decode(PickupJSON.self, from: data)
    }

    public static func parseObject(_ text: String) throws -> [String: PickupJSON] {
        guard case .object(let dict) = try parse(text) else {
            throw PickupTransportError("JSON root is not an object")
        }
        return dict
    }

    public func toJSONString(sortedKeys: Bool = true) -> String {
        let encoder = JSONEncoder()
        var formatting: JSONEncoder.OutputFormatting = [.withoutEscapingSlashes]
        if sortedKeys {
            formatting.insert(.sortedKeys)
        }
        encoder.outputFormatting = formatting
        guard let data = try? encoder.encode(self),
              let text = String(data: data, encoding: .utf8) else {
            return "{}"
        }
        return text
    }

    public var objectValue: [String: PickupJSON]? {
        if case .object(let dict) = self { return dict }
        return nil
    }

    public var arrayValue: [PickupJSON]? {
        if case .array(let arr) = self { return arr }
        return nil
    }

    public var isString: Bool {
        if case .string = self { return true }
        return false
    }

    public var isNull: Bool {
        if case .null = self { return true }
        return false
    }

    public var exactStringValue: String? {
        if case .string(let s) = self { return s }
        return nil
    }

    /// Equivalent to kotlinx JsonPrimitive.contentOrNull (returns nil for null/object/array).
    public var primitiveContent: String? {
        switch self {
        case .string(let s): return s
        case .int(let i): return String(i)
        case .double(let d): return String(d)
        case .bool(let b): return b ? "true" : "false"
        case .null, .object, .array: return nil
        }
    }

    public var boolValue: Bool? {
        switch self {
        case .bool(let b): return b
        case .string(let s):
            switch s.lowercased() {
            case "true": return true
            case "false": return false
            default: return nil
            }
        default:
            return nil
        }
    }

    public var int64Value: Int64? {
        switch self {
        case .int(let i): return i
        case .string(let s): return Int64(s)
        default: return nil
        }
    }

    public subscript(key: String) -> PickupJSON? {
        objectValue?[key]
    }
}

public extension Dictionary where Key == String, Value == PickupJSON {
    func optStr(_ key: String) -> String? {
        self[key]?.primitiveContent
    }

    func nonBlankStr(_ key: String) -> String? {
        guard let value = self[key]?.primitiveContent,
              !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return nil
        }
        return value
    }

    func optInt64(_ key: String) -> Int64? {
        self[key]?.int64Value
    }

    func optBool(_ key: String) -> Bool? {
        self[key]?.boolValue
    }

    func optObject(_ key: String) -> [String: PickupJSON]? {
        self[key]?.objectValue
    }

    func optArray(_ key: String) -> [PickupJSON]? {
        self[key]?.arrayValue
    }

    func toJSONString(sortedKeys: Bool = true) -> String {
        PickupJSON.object(self).toJSONString(sortedKeys: sortedKeys)
    }
}
