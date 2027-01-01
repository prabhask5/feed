import AppIntents
import Core

/// Printed without the app: Siri asks, one says it.
struct PrintIntent: AppIntent {
  static let title: LocalizedStringResource = "Print a thought"
  static let description = IntentDescription("Prints what you say or pass on, at once.")

  @Parameter(title: "Thought", requestValueDialog: "What’s the news?")
  var words: String

  static var parameterSummary: some ParameterSummary { Summary("Print \(\.$words)") }

  @MainActor func perform() async throws -> some IntentResult & ProvidesDialog & ReturnsValue<
    String
  > {
    let journal = Feed.shared.desk.journal
    let text = words.trimmingCharacters(in: .whitespacesAndNewlines)
    guard journal.account != nil else {
      return .result(value: "", dialog: "Open Feed once, and tell it where your Feed is.")
    }
    guard !text.isEmpty else { throw $words.needsValueError("What’s the news?") }
    await journal.opened()
    // (the blank page's own draft is another thought, and stays)
    let left = Journal.Left(text)
    try await journal.takeIn(tray: [left])
    await journal.refresh()
    Feed.shared.outside.write()
    let isSent = journal.isReached && journal.waiting == 0
    return .result(
      value: left.id, dialog: isSent ? "Printed. Page one." : "Printed, and kept here.")
  }
}

struct TodayIntent: AppIntent {
  static let title: LocalizedStringResource = "Open today’s paper"
  static let openAppWhenRun = true
  @MainActor func perform() async throws -> some IntentResult {
    Doorway.leave(Doorway.today)
    return .result()
  }
}

struct FindIntent: AppIntent {
  static let title: LocalizedStringResource = "Find in Feed"
  static let openAppWhenRun = true
  @Parameter(title: "Words") var words: String?
  @MainActor func perform() async throws -> some IntentResult {
    Doorway.leave(Doorway.find)
    if let words, !words.isEmpty { Feed.shared.desk.pages.find.ask(words, Feed.shared.desk) }
    return .result()
  }
}

struct BackPageIntent: AppIntent {
  static let title: LocalizedStringResource = "Open the back page"
  static let openAppWhenRun = true
  @MainActor func perform() async throws -> some IntentResult {
    Doorway.leave(Doorway.back)
    return .result()
  }
}

struct Said: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: PrintIntent(),
      phrases: ["Print a thought in \(.applicationName)", "Write in \(.applicationName)"],
      shortTitle: "Print a thought", systemImageName: "square.and.pencil")
    AppShortcut(
      intent: TodayIntent(), phrases: ["Open today’s paper in \(.applicationName)"],
      shortTitle: "Today’s paper", systemImageName: "newspaper")
    AppShortcut(
      intent: FindIntent(), phrases: ["Find in \(.applicationName)"], shortTitle: "Find a story",
      systemImageName: "magnifyingglass")
    AppShortcut(
      intent: BackPageIntent(), phrases: ["Open the back page in \(.applicationName)"],
      shortTitle: "The back page", systemImageName: "square.grid.3x3")
  }
}
