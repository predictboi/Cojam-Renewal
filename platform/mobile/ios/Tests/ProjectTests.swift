import Foundation
import XCTest
@testable import CojamCore

final class ProjectTests: XCTestCase {
    private let root = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent()

    private func resource(_ name: String) throws -> Data {
        try Data(contentsOf: root.appendingPathComponent("Cojam").appendingPathComponent(name))
    }

    private func plist(_ name: String) throws -> [String: Any] {
        let raw = try PropertyListSerialization.propertyList(from: resource(name), format: nil)
        return try XCTUnwrap(raw as? [String: Any])
    }

    func testPrivilegedBuildConfigTargetsOnlyStaging() throws {
        let capabilities = try plist("Cojam.entitlements")
        let domains = try XCTUnwrap(capabilities["com.apple.developer.associated-domains"] as? [String])
        XCTAssertEqual(domains, ["webcredentials:\(Deployment.host)"])
        let config = String(decoding: try resource("Build.xcconfig"), as: UTF8.self)
        XCTAssertTrue(config.contains("PRODUCT_BUNDLE_IDENTIFIER = app.cojam.daily.qa\n"))
        XCTAssertTrue(config.contains("COJAM_WEB_CREDENTIALS = NO\n"))
        XCTAssertFalse(Deployment.userAgentSuffix.contains("CojamPasskeys"))
        let info = try plist("Info.plist")
        XCTAssertNil(info["NSAppTransportSecurity"])
        XCTAssertNotNil(info["NSCameraUsageDescription"])
    }

    func testFourLanguagesShipEquivalentStringTables() throws {
        for table in ["Localizable", "InfoPlist"] {
            let baseline = try plist("en.lproj/\(table).strings")
            XCTAssertFalse(baseline.isEmpty)
            for lang in ["en", "ko", "vi", "ja"] {
                let copy = try plist("\(lang).lproj/\(table).strings")
                XCTAssertEqual(Set(copy.keys), Set(baseline.keys))
                for value in copy.values {
                    XCTAssertFalse(try XCTUnwrap(value as? String).isEmpty)
                }
            }
        }
    }
}
