import CarPlay
import UIKit
import Capacitor
import CapacitorDownloaderPlugin

class AppDelegate: NSObject, UIApplicationDelegate {

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        UIApplication.shared.applicationSupportsShakeToEdit = false
        CapacitorDownloaderLifecycle.warmUpBackgroundSessions()
        return true
    }

    /// Hands the downloader plugin the events of its background session when iOS relaunched the app for them, so that
    /// the offline files that finished downloading while the app was not running are moved into place.
    func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String,
                     completionHandler: @escaping () -> Void) {
        CapacitorDownloaderLifecycle.handleEventsForBackgroundURLSession(identifier: identifier, completionHandler: completionHandler)
    }

    /// Answering here overrides the scene configurations of Info.plist, so the CarPlay scene is handed back the one
    /// Info.plist declares for it - otherwise CarPlay would get the phone's ``SceneDelegate`` and stay blank.
    func application(
        _ application: UIApplication,
        configurationForConnecting connectingSceneSession: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        if connectingSceneSession.role == .carTemplateApplication {
            return UISceneConfiguration(name: "CarPlay", sessionRole: connectingSceneSession.role)
        }
        let configuration = UISceneConfiguration(name: nil, sessionRole: connectingSceneSession.role)
        configuration.delegateClass = SceneDelegate.self
        return configuration
    }

    func application(
        _ application: UIApplication,
        supportedInterfaceOrientationsFor window: UIWindow?
    ) -> UIInterfaceOrientationMask {
        ApplicationDelegateProxy.shared.application(application, supportedInterfaceOrientationsFor: window)
    }
}
