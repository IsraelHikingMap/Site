import Capacitor

/// The Capacitor view controller of the phone app, the counterpart of `MainActivity` on android. It registers the
/// plugins that live in the app rather than in an npm package: `npx cap sync` never lists those in
/// capacitor.config.json, so Capacitor would not register them and the web app would see them as not implemented.
final class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(ReactivePreferencesPlugin())
        bridge?.registerPluginInstance(ValhallaPlugin())
    }
}
