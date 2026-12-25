import Foundation

enum Deployment {
    static let host = "cojam-daily-qa-6h.onrender.com"
    static let login = URL(string: "https://\(host)/login?topics=1")!
    static let round = URL(string: "https://\(host)/topics/round.json")!

    static func validRound(_ id: String) -> Bool {
        id.utf8.count == 16 &&
            id.range(of: #"^world-[0-9]{4}-[0-9]{2}-[0-9]{2}$"#, options: .regularExpression) != nil
    }

    static func archive(_ id: String) -> URL? {
        guard validRound(id) else { return nil }
        return URL(string: "https://\(host)/topics/round/\(id).json")
    }

    static func shareURL(_ id: String, language: String) -> URL {
        guard validRound(id) else { return login }
        let lang = ["ko", "en", "ja", "vi"].contains(language) ? language : "en"
        return URL(string: "https://\(host)/?round=\(id)&lang=\(lang)") ?? login
    }

    // Keep these in sync with the frame-src list in staging/security.mjs.
    private static let frames: Set<String> = [
        "auth.privy.io", "verify.walletconnect.com", "verify.walletconnect.org",
        "challenges.cloudflare.com", "oauth.telegram.org"
    ]

    static func isFirstParty(_ url: URL?) -> Bool {
        guard let url else { return false }
        return isHTTPS(url) && url.host?.lowercased() == host
    }

    private static func isHTTPS(_ url: URL) -> Bool {
        url.scheme?.lowercased() == "https" && !(url.host ?? "").isEmpty &&
            (url.port == nil || url.port == 443) && url.user == nil && url.password == nil
    }

    enum Destination { case app, frame, external, reject }

    static func destination(for url: URL?, inFrame: Bool, newWindow: Bool,
                            tappedInMainPage: Bool) -> Destination {
        guard let url else { return .reject }
        if inFrame {
            if url.absoluteString == "about:blank" || url.absoluteString == "about:srcdoc" {
                return .frame
            }
            if isFirstParty(url) || (isHTTPS(url) && frames.contains(url.host?.lowercased() ?? "")) {
                return .frame
            }
            return .reject
        }
        if !newWindow && isFirstParty(url) { return .app }
        // Off-site links must be a real tap in the first-party document. Never
        // move an automatic redirect, a subframe or an unknown scheme to Safari.
        if tappedInMainPage && isHTTPS(url) { return .external }
        return .reject
    }

    static var userAgentSuffix: String {
        #if COJAM_WEB_CREDENTIALS && !targetEnvironment(simulator)
        return "CojamIOS/1 CojamPasskeys/1"
        #else
        return "CojamIOS/1"
        #endif
    }
}
