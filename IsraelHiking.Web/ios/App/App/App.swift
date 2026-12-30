import SwiftUI
import Capacitor

@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    init() {
        removeScreenSavedBeforeSwiftUI()
    }

    var body: some Scene {
        WindowGroup {
            CapacitorView()
                .ignoresSafeArea()
                .onOpenURL { url in
                    SceneDelegateProxy.shared.handle(openURL: url)
                }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    SceneDelegateProxy.shared.handle(userActivity: activity)
                }
        }
    }

    /// Versions before 9.21.466 saved a screen named "iPhone", which iOS restores after an update without a window, leaving
    /// the app black. Without the saved screen iOS creates a new one.
    /// HM TODO: remove 31.12.2027
    private func removeScreenSavedBeforeSwiftUI() {
        guard let library = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first,
              let bundleId = Bundle.main.bundleIdentifier else { return }
        let sessions = library.appendingPathComponent("Saved Application State/\(bundleId).savedState/KnownSceneSessions/data.data")
        guard let saved = try? Data(contentsOf: sessions), saved.range(of: Data("iPhone".utf8)) != nil else { return }
        try? FileManager.default.removeItem(at: sessions)
    }
}
