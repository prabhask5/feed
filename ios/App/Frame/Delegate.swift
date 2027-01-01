import BackgroundTasks
import UIKit

/// What SwiftUI has no word for: the icon that is held, upright alone, and the next refresh.
final class Delegate: NSObject, UIApplicationDelegate {
  nonisolated static let refresh = (Bundle.main.bundleIdentifier ?? "feed") + ".refresh"

  static func askForRefresh() {
    let ask = BGAppRefreshTaskRequest(identifier: refresh)
    ask.earliestBeginDate = Date().addingTimeInterval(20 * 60)
    Task { try? await BGTaskScheduler.shared.submitTaskRequest(ask) }
  }

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    application.shortcutItems = [
      item("Write", Doorway.write, "square.and.pencil"),
      item("Say a thought", Doorway.say, "mic"),
      item("Today’s paper", Doorway.today, "newspaper"),
      item("Find a story", Doorway.find, "magnifyingglass"),
    ]
    return true
  }
  private func item(_ name: String, _ to: URL, _ sign: String) -> UIApplicationShortcutItem {
    UIApplicationShortcutItem(
      type: to.absoluteString, localizedTitle: name, localizedSubtitle: nil,
      icon: UIApplicationShortcutIcon(systemImageName: sign))
  }
  func application(
    _ application: UIApplication, configurationForConnecting session: UISceneSession,
    options: UIScene.ConnectionOptions
  ) -> UISceneConfiguration {
    let scene = UISceneConfiguration(name: nil, sessionRole: session.role)
    scene.delegateClass = SceneDelegate.self
    if let pressed = options.shortcutItem, let to = URL(string: pressed.type) { Doorway.leave(to) }
    return scene
  }
}

final class SceneDelegate: NSObject, UIWindowSceneDelegate {
  func windowScene(
    _ scene: UIWindowScene, performActionFor item: UIApplicationShortcutItem
  ) async -> Bool {
    guard let to = URL(string: item.type) else { return false }
    Doorway.leave(to)
    return true
  }
}
