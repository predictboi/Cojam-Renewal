import Foundation

struct DailyQuestion: Codable, Identifiable, Equatable {
    enum Outcome: Int, Codable { case no = 1, yes = 2 }
    struct Copy: Codable, Equatable {
        let title: String
        let rule: String
        let settle: String?
    }
    var id: String { "\(roundID)-\(number)" }
    let roundID: String
    let number: Int
    let closesAt: Date
    let text: [String: Copy]
    let outcome: Outcome?
    let briefing: [String: String]?

    func localized(_ language: String) -> Copy {
        text[language] ?? text["en"] ?? Copy(title: "COJAM", rule: "", settle: nil)
    }

    func shareText(_ language: String) -> String {
        let copy = localized(language)
        return [copy.title, copy.rule, "COJAM QA · \(Deployment.shareURL(roundID, language: language).absoluteString)"]
            .joined(separator: "\n\n")
    }
}

struct DailyRound: Codable, Equatable {
    let id: String
    let openedAt: Date
    let closesAt: Date
    let fetchedAt: Date
    let open: Bool
    let questions: [DailyQuestion]
    static let maxBytes = 512 * 1024

    enum Issue: Error { case invalid, unavailable }

    private struct Payload: Decodable {
        struct Market: Decodable {
            let text: [String: DailyQuestion.Copy]
            let briefing: [String: String]?
            let price: Double?
            let threshold: Double?
            let decision: String?
            let outcome: DailyQuestion.Outcome?
            let observed: Bool?
        }
        let settlement: String?
        let stagingOnly: Bool
        let id, source, kind, status, openedAt, closesAt: String
        let markets: [Market]
    }

    private static func timestamp(_ string: String) -> Date? {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions.insert(.withFractionalSeconds)
        return formatter.date(from: string) ?? ISO8601DateFormatter().date(from: string)
    }

    static func parse(_ data: Data, now: Date = Date()) throws -> DailyRound {
        guard data.count <= maxBytes else { throw Issue.invalid }
        let payload = try JSONDecoder().decode(Payload.self, from: data)
        guard payload.stagingOnly, payload.source == "MULTI", payload.kind == "daily",
              Deployment.validRound(payload.id),
              let start = timestamp(payload.openedAt), let end = timestamp(payload.closesAt),
              start < end, payload.markets.count == 5 else { throw Issue.invalid }

        let questions = try payload.markets.enumerated().map { index, market in
            guard market.text["en"] != nil, market.text.values.allSatisfy({
                !$0.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
                !$0.rule.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            }) else { throw Issue.invalid }
            // Individual markets can settle before the entire round does.
            let perMarket = payload.settlement == "per-market"
            let final = perMarket ? market.decision == "confirmed" : payload.status == "settled"
            if final {
                guard payload.status != "open", let price = market.price,
                      let threshold = market.threshold, !perMarket || market.observed == true,
                      market.outcome == (price > threshold ? .yes : .no) else { throw Issue.invalid }
            }
            return DailyQuestion(roundID: payload.id, number: index + 1, closesAt: end,
                                 text: market.text, outcome: final ? market.outcome : nil,
                                 briefing: final ? market.briefing : nil)
        }
        return DailyRound(id: payload.id, openedAt: start, closesAt: end, fetchedAt: now,
                          open: payload.status == "open", questions: questions)
    }

    func active(at now: Date) -> Bool {
        open && openedAt <= now && now < closesAt
    }
}

// Only public copy and timestamps go to disk. No cookies, answers or account identifiers.
struct ReadingList: Codable, Equatable {
    var daily: DailyRound?
    private(set) var saved: [DailyQuestion] = []
    static let limit = 100

    mutating func refresh(with round: DailyRound) {
        daily = round
        updateSaved(from: round)
    }

    mutating func updateSaved(from round: DailyRound) {
        for question in round.questions {
            if let index = saved.firstIndex(where: { $0.id == question.id }) {
                if saved[index].outcome != nil && question.outcome == nil { continue }
                saved[index] = question
            }
        }
    }

    func contains(_ question: DailyQuestion) -> Bool {
        saved.contains { $0.id == question.id }
    }

    mutating func toggle(_ question: DailyQuestion) -> Bool {
        if contains(question) {
            saved.removeAll { $0.id == question.id }
        } else {
            guard saved.count < Self.limit else { return false }
            saved.insert(question, at: 0)
        }
        return true
    }
}
