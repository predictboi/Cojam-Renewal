import SwiftUI

private final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

@MainActor
final class ReaderStore: ObservableObject {
    @Published private(set) var list = ReadingList()
    @Published private(set) var loading = false
    @Published private(set) var cached = true
    @Published var notice: LocalizedStringKey?
    private let file = URL.applicationSupportDirectory.appending(path: "Daily/daily-v1.json")

    init() {
        if let data = try? Data(contentsOf: file),
           let existing = try? JSONDecoder().decode(ReadingList.self, from: data) {
            list = existing
        }
    }

    private func persist(_ updated: ReadingList) throws {
        var directory = file.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        var attributes = URLResourceValues()
        attributes.isExcludedFromBackup = true
        try directory.setResourceValues(attributes)
        try JSONEncoder().encode(updated).write(to: file, options: [.atomic, .completeFileProtection])
    }

    func toggle(_ question: DailyQuestion) {
        var updated = list
        guard updated.toggle(question) else {
            notice = "saved.limit"
            return
        }
        do {
            try persist(updated)
            list = updated
        } catch { notice = "saved.failed" }
    }

    func refresh() async {
        guard !loading else { return }
        loading = true
        defer { loading = false }
        do {
            let latest = try await fetch(Deployment.round)
            list.refresh(with: latest)
            cached = false
            do { try persist(list) } catch { notice = "saved.failed" }
        } catch { cached = true }
    }

    func checkResult(_ question: DailyQuestion) async {
        guard !loading, let url = Deployment.archive(question.roundID) else { return }
        loading = true
        defer { loading = false }
        do {
            let result = try await fetch(url)
            guard result.id == question.roundID,
                  let updated = result.questions.first(where: { $0.id == question.id }) else {
                throw DailyRound.Issue.invalid
            }
            list.updateSaved(from: result)
            do { try persist(list) } catch { notice = "saved.failed"; return }
            if updated.outcome == nil { notice = "result.pending" }
        } catch { notice = "result.failed" }
    }

    private func fetch(_ url: URL) async throws -> DailyRound {
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.httpCookieStorage = nil
        config.urlCache = nil
        config.timeoutIntervalForRequest = 15
        config.timeoutIntervalForResource = 25
        let session = URLSession(configuration: config, delegate: NoRedirects(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        let (bytes, response) = try await session.bytes(from: url)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200,
              http.url == url, http.mimeType == "application/json",
              http.expectedContentLength <= DailyRound.maxBytes else {
            throw DailyRound.Issue.unavailable
        }
        var data = Data()
        for try await byte in bytes {
            guard data.count < DailyRound.maxBytes else { throw DailyRound.Issue.invalid }
            data.append(byte)
        }
        try Task.checkCancellation()
        return try DailyRound.parse(data)
    }
}
