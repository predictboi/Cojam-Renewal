import SwiftUI
import WebKit

@MainActor
final class Browser: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
    let page: WKWebView
    @Published private(set) var loading = true
    @Published private(set) var failed = false
    @Published private(set) var canGoBack = false
    private var historyObserver: NSKeyValueObservation?

    override init() {
        let config = WKWebViewConfiguration()
        config.applicationNameForUserAgent = Deployment.userAgentSuffix
        config.allowsInlineMediaPlayback = true
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        page = WKWebView(frame: .zero, configuration: config)
        super.init()
        page.allowsBackForwardNavigationGestures = true
        page.navigationDelegate = self
        page.uiDelegate = self
        historyObserver = page.observe(\.canGoBack, options: [.new]) { [weak self] _, change in
            guard let enabled = change.newValue else { return }
            Task { @MainActor in self?.canGoBack = enabled }
        }
        openLogin()
    }

    private func openLogin() {
        page.load(URLRequest(url: Deployment.login, cachePolicy: .reloadIgnoringLocalCacheData))
    }

    func reload() {
        let retryLogin = failed || !Deployment.isFirstParty(page.url)
        failed = false
        loading = true
        if retryLogin { openLogin() } else { page.reload() }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let tapped = action.navigationType == .linkActivated && action.sourceFrame.isMainFrame &&
            Deployment.isFirstParty(action.sourceFrame.request.url)
        let destination = Deployment.destination(
            for: action.request.url, inFrame: action.targetFrame?.isMainFrame == false,
            newWindow: action.targetFrame == nil, tappedInMainPage: tapped
        )
        switch destination {
        case .app, .frame:
            decisionHandler(.allow)
        case .external:
            decisionHandler(.cancel)
            if let url = action.request.url { UIApplication.shared.open(url) }
        case .reject:
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let destination = Deployment.destination(
            for: response.response.url, inFrame: !response.isForMainFrame,
            newWindow: false, tappedInMainPage: false
        )
        let status = (response.response as? HTTPURLResponse)?.statusCode ?? 200
        if destination == .reject || !response.canShowMIMEType || status >= 400 {
            if response.isForMainFrame { fail() }
            decisionHandler(.cancel)
        } else {
            decisionHandler(.allow)
        }
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        let allowed = type == .camera && frame.isMainFrame && origin.protocol == "https" &&
            origin.host == Deployment.host && (origin.port == 0 || origin.port == 443)
        decisionHandler(allowed ? .prompt : .deny)
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        loading = true
        failed = false
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loading = false
    }

    private func fail(_ error: Error? = nil) {
        if let error = error as NSError?, error.domain == NSURLErrorDomain, error.code == NSURLErrorCancelled {
            return
        }
        loading = false
        failed = true
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                 withError error: Error) { fail(error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { fail(error) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { fail() }
}

struct WebSurface: UIViewRepresentable {
    let page: WKWebView
    func makeUIView(context: Context) -> WKWebView { page }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
}
