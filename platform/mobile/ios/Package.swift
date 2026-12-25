// swift-tools-version: 5.9
import PackageDescription

// The Xcode app and these cross-platform tests compile the same Foundation sources.
let package = Package(
    name: "CojamCore",
    platforms: [.iOS(.v16), .macOS(.v13)],
    targets: [
        .target(name: "CojamCore", path: "Core"),
        .testTarget(name: "CojamCoreTests", dependencies: ["CojamCore"], path: "Tests")
    ]
)
