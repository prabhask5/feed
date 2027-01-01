import AppIntents
import Foundation

/// The cursor on a blank page: for the control, the Action button, the Lock Screen and a Shortcut.
struct WriteIntent: AppIntent {
  static let title: LocalizedStringResource = "Write"
  static let description = IntentDescription("Opens Feed on a blank page, with the cursor in it.")
  static let openAppWhenRun = true
  func perform() async throws -> some IntentResult {
    Doorway.leave(Doorway.write)
    return .result()
  }
}

/// The phone listens, and what was said is printed.
struct SayIntent: AppIntent {
  static let title: LocalizedStringResource = "Say a thought"
  static let description = IntentDescription("Opens Feed and listens. What you say is printed.")
  static let openAppWhenRun = true
  func perform() async throws -> some IntentResult {
    Doorway.leave(Doorway.say)
    return .result()
  }
}
