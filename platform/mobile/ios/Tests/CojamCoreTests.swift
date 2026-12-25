import XCTest
@testable import CojamCore

final class CojamCoreTests: XCTestCase {
    private func fixture(id: String = "world-2026-12-26", count: Int = 5, open: Bool = true,
                         staging: Bool = true, label: String = "Will the index rise?") throws -> Data {
        let topic: [String: Any] = [
            "text": [
                "en": ["title": label, "rule": "Close above the threshold", "settle": "10:00 KST"],
                "ko": ["title": "지수가 오를까요?", "rule": "기준가 초과"]
            ],
            "briefing": ["en": "The index rose."],
            "extraField": "not persisted"
        ]
        return try JSONSerialization.data(withJSONObject: [
            "id": id, "kind": "daily", "source": "MULTI", "status": open ? "open" : "closed",
            "stagingOnly": staging, "openedAt": "2026-12-25T15:00:00.000Z",
            "closesAt": "2026-12-26T14:59:00Z", "markets": Array(repeating: topic, count: count)
        ] as [String: Any])
    }

    func testDailyQuestionLanguageAndFallback() throws {
        let round = try DailyRound.parse(fixture())
        XCTAssertEqual(round.questions.count, 5)
        XCTAssertEqual(Set(round.questions.map(\.id)).count, 5)
        XCTAssertEqual(round.questions[0].localized("ko").title, "지수가 오를까요?")
        XCTAssertEqual(round.questions[1].localized("vi").title, "Will the index rise?")
        XCTAssertNil(round.questions[2].briefing)
        XCTAssertTrue(round.questions[3].shareText("ko").hasSuffix("/?round=world-2026-12-26&lang=ko"))
    }

    func testConfirmedBookmarksAppearBeforeEntireRoundSettles() throws {
        let before = try DailyRound.parse(fixture())
        var list = ReadingList()
        list.refresh(with: before)
        for question in before.questions { XCTAssertTrue(list.toggle(question)) }
        let data = try fixture(open: false)
        var payload = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        payload["settlement"] = "per-market"
        var markets = try XCTUnwrap(payload["markets"] as? [[String: Any]])
        for i in 0..<2 {
            markets[i]["decision"] = "confirmed"
            markets[i]["observed"] = true
            markets[i]["outcome"] = i + 1
            markets[i]["price"] = 100 + i
            markets[i]["threshold"] = 100
        }
        markets[2]["decision"] = "pending"
        markets[2]["outcome"] = 2
        payload["markets"] = markets
        let result = try DailyRound.parse(JSONSerialization.data(withJSONObject: payload))
        XCTAssertEqual(result.questions.map(\.outcome), [.no, .yes, nil, nil, nil])
        XCTAssertNil(result.questions[2].briefing)
        list.updateSaved(from: result)
        list.updateSaved(from: before)
        let second = try XCTUnwrap(list.saved.first { $0.id == before.questions[1].id })
        XCTAssertEqual(second.outcome, .yes)
        XCTAssertEqual(second.briefing?["en"], "The index rose.")
        markets[0]["outcome"] = 2
        payload["markets"] = markets
        XCTAssertThrowsError(try DailyRound.parse(JSONSerialization.data(withJSONObject: payload)))
    }

    func testRejectsReplaysOversizedAndMalformedRounds() throws {
        for data in try [
            fixture(id: "replay-2026-12-23"), fixture(count: 4), fixture(staging: false),
            fixture(label: "  "), Data("{}".utf8),
            Data(repeating: 0, count: DailyRound.maxBytes + 1)
        ] {
            XCTAssertThrowsError(try DailyRound.parse(data))
        }
    }

    func testNeverDisplaysClosedRoundAsOpen() throws {
        let round = try DailyRound.parse(fixture())
        XCTAssertFalse(round.active(at: round.openedAt.addingTimeInterval(-1)))
        XCTAssertTrue(round.active(at: round.openedAt))
        XCTAssertTrue(round.active(at: round.closesAt.addingTimeInterval(-1)))
        XCTAssertFalse(round.active(at: round.closesAt))
        let closed = try DailyRound.parse(fixture(open: false))
        XCTAssertFalse(closed.active(at: closed.openedAt))
    }

    func testReadingListPreservesBookmarksAcrossDaysAndOfflineLaunch() throws {
        var list = ReadingList()
        let original = try DailyRound.parse(fixture())
        list.refresh(with: original)
        XCTAssertTrue(list.toggle(original.questions[0]))
        let revised = try DailyRound.parse(fixture(label: "Updated question"))
        list.refresh(with: revised)
        XCTAssertEqual(list.saved, [revised.questions[0]])
        let tomorrow = try DailyRound.parse(fixture(id: "world-2026-12-27"))
        list.refresh(with: tomorrow)
        XCTAssertFalse(list.contains(tomorrow.questions[0]))
        let data = try JSONEncoder().encode(list)
        XCTAssertFalse(String(decoding: data, as: UTF8.self).contains("not persisted"))
        var offline = try JSONDecoder().decode(ReadingList.self, from: data)
        XCTAssertEqual(offline.saved, [revised.questions[0]])
        XCTAssertEqual(offline.daily, tomorrow)
        XCTAssertTrue(offline.toggle(original.questions[0]))
        XCTAssertTrue(offline.saved.isEmpty)
    }

    func testPinnedArchiveCannotReplaceCurrentRound() throws {
        let yesterday = try DailyRound.parse(fixture())
        let today = try DailyRound.parse(fixture(id: "world-2026-12-27"))
        var list = ReadingList()
        list.refresh(with: today)
        XCTAssertTrue(list.toggle(yesterday.questions[2]))
        let updated = try DailyRound.parse(fixture(open: false, label: "Final"))
        list.updateSaved(from: updated)
        XCTAssertEqual(list.daily, today)
        XCTAssertEqual(list.saved, [updated.questions[2]])
        XCTAssertEqual(Deployment.archive(yesterday.id)?.lastPathComponent, "world-2026-12-26.json")
        XCTAssertNil(Deployment.archive("world-2026-12-26/../"))
        XCTAssertNil(Deployment.archive("world-2026-12-26\n"))
        XCTAssertNil(Deployment.archive("replay-2026-12-26"))
        XCTAssertEqual(Deployment.shareURL("../", language: "ko"), Deployment.login)
    }

    func testFullListDoesNotSilentlyDropBookmarks() throws {
        var list = ReadingList()
        for day in 10...29 {
            for question in try DailyRound.parse(fixture(id: "world-2026-12-\(day)")).questions {
                XCTAssertTrue(list.toggle(question))
            }
        }
        let before = list.saved
        XCTAssertFalse(try list.toggle(DailyRound.parse(fixture(id: "world-2026-12-30")).questions[0]))
        XCTAssertEqual(before, list.saved)
    }

    func testOnlyExactHTTPSOriginIsFirstParty() {
        XCTAssertTrue(Deployment.isFirstParty(Deployment.login))
        XCTAssertTrue(Deployment.isFirstParty(Deployment.round))
        XCTAssertTrue(Deployment.isFirstParty(URL(string: "https://\(Deployment.host):443/login")))
        for bad in ["http://\(Deployment.host)", "https://\(Deployment.host):8443",
                    "https://\(Deployment.host).example.org", "https://user@\(Deployment.host)",
                    "https://\(Deployment.host)@example.org", "data:text/html,blocked", "file:///login"] {
            XCTAssertFalse(Deployment.isFirstParty(URL(string: bad)))
        }
    }

    func testExternalNavigationRequiresTapAndApprovedFrameOrigins() {
        func route(_ value: String, frame: Bool = false, popup: Bool = false, tap: Bool = false) -> Deployment.Destination {
            Deployment.destination(for: URL(string: value), inFrame: frame, newWindow: popup, tappedInMainPage: tap)
        }
        XCTAssertEqual(route(Deployment.login.absoluteString), .app)
        XCTAssertEqual(route(Deployment.login.absoluteString, popup: true), .reject)
        XCTAssertEqual(route("https://auth.privy.io", frame: true), .frame)
        XCTAssertEqual(route("https://auth.privy.io"), .reject)
        XCTAssertEqual(route("https://unrelated.example", frame: true), .reject)
        XCTAssertEqual(route("about:blank", frame: true), .frame)
        XCTAssertEqual(route("https://example.org", tap: true), .external)
        XCTAssertEqual(route("https://example.org", popup: true, tap: true), .external)
        XCTAssertEqual(route("https://example.org"), .reject)
        XCTAssertEqual(route("javascript:void(0)", tap: true), .reject)
        XCTAssertEqual(route("file:///private", tap: true), .reject)
    }
}
