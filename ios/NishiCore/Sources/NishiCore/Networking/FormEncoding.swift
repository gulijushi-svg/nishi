import Foundation

enum FormEncoding {
    private static let unescaped = Set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~".utf8)
    private static let hex = Array("0123456789ABCDEF".utf8)

    static func encode(_ fields: [(String, String)]) -> Data {
        var body = Data()
        for (index, field) in fields.enumerated() {
            if index > 0 { body.append(0x26) }
            append(field.0, to: &body)
            body.append(0x3D)
            append(field.1, to: &body)
        }
        return body
    }

    private static func append(_ value: String, to body: inout Data) {
        for byte in value.utf8 {
            if unescaped.contains(byte) {
                body.append(byte)
            } else {
                body.append(0x25)
                body.append(hex[Int(byte >> 4)])
                body.append(hex[Int(byte & 0x0F)])
            }
        }
    }
}
