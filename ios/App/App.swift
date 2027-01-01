import Core
import Network
import Observation
import Standards
import SwiftUI
import WidgetKit

@main
struct Main: App {
  @UIApplicationDelegateAdaptor private var delegate: Delegate
  @Environment(\.scenePhase) private var phase

  init() { Face.register() }

  var body: some SwiftUI.Scene {
    WindowGroup { Start() }
      .backgroundTask(.appRefresh(Delegate.refresh)) { await Feed.refreshes() }
      .onChange(of: phase) { if phase == .background { Delegate.askForRefresh() } }
  }
}

/// The app itself, or in a test and a preview the step it was opened with.
private struct Start: View {
  #if STEPS
    @State private var step = Standards.demo
  #endif
  var body: some View {
    #if STEPS
      if let step { Demo(step: step) { self.step = $0 } } else { Live(feed: .shared) }
    #else
      Live(feed: .shared)
    #endif
  }
}

/// What lives as long as the process, so that an intent that runs with no window has the same journal.
@MainActor final class Feed {
  static let shared = Feed()
  let desk: Desk
  let outside: Outsider
  /// The app came by a link, a widget or a control: the cursor at once, and no film.
  private(set) var cameByLink = false
  private let signal = NWPathMonitor()

  private init() {
    let folder = URL.applicationSupportDirectory.appending(path: "Feed")
    let journal = Journal(
      in: folder, vault: Standards.shared,
      towns: Bundle.main.url(forResource: "places", withExtension: "bin"))
    let desk = Desk(journal: journal, lock: Lock(in: Standards.shared))
    let outside = Outsider(desk: desk)
    self.desk = desk
    self.outside = outside
    journal.start()
    signal.pathUpdateHandler = { path in
      let has = path.status != .unsatisfied
      Task { @MainActor in journal.signal(has) }
    }
    signal.start(queue: DispatchQueue(label: "feed.signal"))
    Task { for await news in journal.news { desk.tell(news) } }
    Task {
      let changes = Observations {
        _ = journal.book
        return [journal.waiting, desk.lock.isOn ? 1 : 0, journal.isRead ? 1 : 0, desk.today.number]
      }
      for await _ in changes {
        outside.changed()
        outside.sends()
      }
    }
  }

  /// iOS gives a moment now and then: what waits is sent, what is new is brought, and the widgets hear of it.
  static func refreshes() async {
    Delegate.askForRefresh()
    let feed = Feed.shared
    guard feed.desk.journal.account != nil else { return }
    await feed.takeTray()
    await feed.desk.journal.refresh()
    feed.desk.tick()
    feed.outside.write()
  }

  /// What the share sheet left while the app was away.
  func takeTray() async {
    let journal = desk.journal
    guard journal.account != nil else { return }
    await journal.opened()
    await Tray.empty { try await journal.takeIn(tray: $0) }
  }

  /// `feed://paper/2026-12-31` and its like.
  func open(_ link: URL) {
    cameByLink = true
    guard desk.before != .connect else { return }
    desk.before = nil
    let rest = link.pathComponents.filter { $0 != "/" }
    switch link.host() {
    case "write", "say":
      desk.open(.write)
      let asked = URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems
      if let text = asked?.first(where: { $0.name == "text" })?.value, !text.isEmpty {
        desk.pages.write.take(text, desk)
      }
      desk.listens = link.host() == "say"
    case "today": desk.open(.paper(desk.today))
    case "paper": desk.open(rest.first.flatMap { Day($0) }.map { .paper($0) } ?? .gone)
    case "story":
      let id = rest.first ?? ""
      Task {
        await desk.journal.opened()
        let isThere = desk.journal.thought(id).map { $0.deletedAt == nil } ?? false
        desk.open(isThere ? .story(id) : .gone)
      }
    case "find": desk.open(.find)
    case "papers": desk.open(.papers)
    case "back": desk.open(.back(rest.first.flatMap { Int($0) } ?? desk.today.year))
    default: break
    }
  }
}

private struct Live: View {
  let feed: Feed
  @Environment(\.scenePhase) private var phase

  var body: some View {
    let desk = feed.desk
    let journal = desk.journal
    Root(desk: desk, opens: !desk.lock.isLocked && desk.before == nil && !feed.cameByLink)
      .onOpenURL { feed.open($0) }
      .onReceive(NotificationCenter.default.publisher(for: Doorway.opened)) { _ in takeLeft() }
      .onChange(of: phase, initial: true) { came(phase) }
      .task {
        while !Task.isCancelled {
          desk.tick()
          let past = Date().timeIntervalSince1970.truncatingRemainder(dividingBy: 60)
          try? await Task.sleep(for: .seconds(60.05 - past))
        }
      }
      .onChange(of: journal.isReached, initial: true) { kept() }
      .onChange(of: journal.waiting) { kept() }
      .onChange(of: journal.isFull) {
        desk.say("No room left.", "It could not be kept.", seconds: 8)
      }
      .onChange(of: journal.bringing) { feed.outside.brings() }
      .onChange(of: Updates.shared.newer, initial: true) { newer() }
      .onChange(of: Updates.shared.runsOut, initial: true) { runsOut() }
  }

  /// A small sign in the Island for as long as there is no way to the server.
  private func kept() {
    let journal = feed.desk.journal
    feed.desk.island.kept = journal.isReached ? nil : journal.waiting
  }
  private func newer() {
    guard let newer = Updates.shared.newer else { return }
    feed.desk.island.say(
      "edition", "A new edition is ready.", "Version \(newer.version)", "Get it"
    ) {
      Updates.shared.install()
      Updates.shared.shown()
      return true
    }
  }
  private func runsOut() {
    guard let end = Updates.shared.runsOut else { return }
    feed.desk.island.say(
      "edition", "This edition runs out.", "On \(Words.date(Day.today(end))). Get a new one.",
      "Get it"
    ) {
      Updates.shared.install()
      return true
    }
  }

  private func came(_ phase: ScenePhase) {
    let desk = feed.desk
    switch phase {
    case .active:
      desk.lock.comesBack()
      if desk.journal.wakes(), desk.before == .connect { desk.before = nil }
      desk.journal.sight(true)
      desk.tick()
      takeLeft()
      feed.outside.seen()
      Task {
        await feed.takeTray()
        if desk.journal.wantsSpot { desk.whereabouts.look() }
        await Updates.shared.check()
        await desk.journal.readServer()
      }
    case .inactive: feed.outside.leaves()
    case .background:
      desk.lock.goesAway()
      desk.journal.sight(false)
      // (what was printed as the app closed has a moment to be sent)
      let app = UIApplication.shared
      let held = Held()
      held.task = app.beginBackgroundTask { held.end() }
      Task {
        await desk.journal.settled()
        feed.outside.write()
        for _ in 0..<25 where desk.journal.waiting > 0 { try? await Task.sleep(for: .seconds(1)) }
        held.end()
      }
    @unknown default: break
    }
  }
  private func takeLeft() { if let to = Doorway.take() { feed.open(to) } }
}

/// A moment that iOS gives after the app has gone. It is given back once.
@MainActor private final class Held {
  var task = UIBackgroundTaskIdentifier.invalid
  func end() {
    guard task != .invalid else { return }
    UIApplication.shared.endBackgroundTask(task)
    task = .invalid
  }
}
