import UIKit
import Capacitor
import CapacitorDownloaderPlugin

class AppDelegate: NSObject, UIApplicationDelegate {

    /// Override point for customization after application launch.
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        
        UIApplication.shared.applicationSupportsShakeToEdit = false;
        CapacitorDownloaderLifecycle.warmUpBackgroundSessions()
        return true
    }
    /// Hands the downloader plugin the events of its background session when iOS relaunched the app for them, so that
    /// the offline files that finished downloading while the app was not running are moved into place.
    func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String,
                     completionHandler: @escaping () -> Void) {
        CapacitorDownloaderLifecycle.handleEventsForBackgroundURLSession(identifier: identifier, completionHandler: completionHandler)
    }
    /// Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
    /// Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    func applicationWillResignActive(_ application: UIApplication) {

    }
    /// Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
    /// If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    func applicationDidEnterBackground(_ application: UIApplication) {
    }
    /// Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    func applicationWillEnterForeground(_ application: UIApplication) {
        
    }
    /// Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    func applicationDidBecomeActive(_ application: UIApplication) {
        
    }

    /// Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.

    func applicationWillTerminate(_ application: UIApplication) {
    }

    /// Called when the app was launched with a url. Feel free to add additional processing here,
    /// but if you want the App API to support tracking app url opens, make sure to keep this call

    /// Called when the app was launched with an activity, including Universal Links.
    /// Feel free to add additional processing here, but if you want the App API to support
    /// tracking app url opens, make sure to keep this call

    func application(
        _ application: UIApplication,
        configurationForConnecting connectingSceneSession: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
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

