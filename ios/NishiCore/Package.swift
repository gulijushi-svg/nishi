// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "NishiCore",
    platforms: [
        .iOS(.v17),
        .macOS(.v14),
    ],
    products: [
        .library(
            name: "NishiCore",
            targets: ["NishiCore"]
        ),
    ],
    targets: [
        .target(
            name: "NishiCore",
            path: "Sources/NishiCore"
        ),
        .testTarget(
            name: "NishiCoreTests",
            dependencies: ["NishiCore"],
            path: "Tests/NishiCoreTests"
        ),
    ]
)
