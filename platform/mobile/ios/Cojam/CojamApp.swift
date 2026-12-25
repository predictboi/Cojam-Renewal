import SwiftUI
import WebKit

@main
struct CojamApp: App {
    var body: some Scene {
        WindowGroup { MainWindow() }
    }
}

extension Color {
    static let cojam = Color(red: 18 / 255, green: 76 / 255, blue: 196 / 255)
    static let ink = Color(red: 10 / 255, green: 20 / 255, blue: 48 / 255)
    static let lime = Color(red: 218 / 255, green: 255 / 255, blue: 59 / 255)
    static let paper = Color(red: 239 / 255, green: 244 / 255, blue: 255 / 255)
}

struct MainWindow: View {
    @StateObject private var browser = Browser()
    @StateObject private var reader = ReaderStore()
    @State private var showDaily = false
    @State private var openBrowser = false
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 0) {
                if browser.canGoBack && !browser.failed {
                    Button { browser.page.goBack() } label: {
                        Image(systemName: "chevron.backward").frame(width: 44, height: 44)
                    }.accessibilityLabel("back")
                }
                Button { showDaily = true } label: {
                    Label("daily", systemImage: "book.closed.fill")
                        .font(.subheadline.bold())
                        .padding(.horizontal, 12).padding(.vertical, 5)
                        .foregroundStyle(Color.ink).background(Color.lime, in: Capsule())
                        .frame(minHeight: 44)
                }
                Spacer()
                if browser.loading {
                    ProgressView().tint(.white).frame(width: 44, height: 44)
                } else {
                    Button { browser.reload() } label: {
                        Image(systemName: "arrow.clockwise").frame(width: 44, height: 44)
                    }.accessibilityLabel("retry")
                }
                Button { openBrowser = true } label: {
                    ViewThatFits(in: .horizontal) {
                        Label("passkey", systemImage: "key.fill").fixedSize()
                        Image(systemName: "key.fill").accessibilityLabel("passkey")
                    }
                    .font(.subheadline.weight(.semibold)).frame(minWidth: 44, minHeight: 44)
                }
                .confirmationDialog("passkey", isPresented: $openBrowser, titleVisibility: .visible) {
                    Button("browser.open") { openURL(Deployment.login) }
                    Button("cancel", role: .cancel) {}
                } message: { Text("browser.session") }
            }
            .padding(.leading, browser.canGoBack ? 0 : 14)
            .padding(.trailing, 14)
            .tint(.white)
            .foregroundStyle(.white)
            .background(Color.cojam)
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)

            if browser.failed {
                VStack(spacing: 16) {
                    Image("LaunchMark")
                    Text("web.failed").font(.headline)
                    Button("retry") { browser.reload() }.buttonStyle(.borderedProminent)
                    Button("daily.open") { showDaily = true }.frame(minHeight: 44)
                }
                .multilineTextAlignment(.center).padding().frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                WebSurface(page: browser.page)
            }
        }
        .overlay {
            if phase == .background {
                Color.white.ignoresSafeArea().overlay { Image("LaunchMark") }
            }
        }
        .tint(Color.cojam)
        .preferredColorScheme(.light)
        .sheet(isPresented: $showDaily) {
            DailyReader(store: reader)
        }
        .task { await reader.refresh() }
    }
}
