import Core
import Standards
import SwiftUI
import Wire

/// What holds the app together: where one is, how one goes on, what is asked and what is said. Every page has it from
/// `@Environment(Desk.self)`.
@MainActor @Observable final class Desk {
  let journal: Journal
  let press = Press()
  /// Whatever asks the server goes through it: once, and it shows that it waits.
  let presses = Presses()
  /// What one did, over the bar.
  let done = Messages()
  /// What arrives, out of the Dynamic Island.
  let island = Island()
  let bar = Bar()
  let lock: Lock
  let choices: Choices
  let whereabouts: Whereabouts
  let connect: ConnectModel
  /// What only the server knows, as it was when it was read last.
  let lists = Lists()
  /// What the pages and their keys share (App/Screens).
  let pages = PageModels()

  private(set) var place: Place
  /// Where one came from, the last one last.
  private(set) var trail: [Place] = []
  /// What stands before the whole app.
  var before: Before?
  enum Before: Equatable {
    /// The address and the token are asked for.
    case connect
    /// The first papers come in.
    case bringing
  }

  /// How often something from outside led here: no film then.
  private(set) var opened = 0
  /// How high the keyboard stands, 0 when it is away.
  private(set) var keyboard: CGFloat = 0
  /// The opening plays. It is a film of the whole screen: the keyboard waits for its end, and the page is laid out for
  /// it already.
  private(set) var isFilming = false
  private(set) var question: Question?
  private(set) var proof: Proof?
  /// The day on this iPhone's clock. It turns at midnight, while one looks.
  private(set) var today: Day
  /// A moment at which the clock stands, for a picture. Nil: it runs.
  @ObservationIgnored var clock: Date?
  /// What iOS has: day or night. The root says so.
  var systemIsDark = false
  /// What has just come under the finger takes no second press of the same thumb.
  @ObservationIgnored private var came = JustCame(at: .now - .seconds(1))

  /// Where a day's tile is, and where a story stands on its page, in the coordinates of the press. The pages say so.
  @ObservationIgnored var tileOf: @MainActor (Day) -> CGRect? = { _ in nil }
  @ObservationIgnored var storyOf: @MainActor (String) -> StoryPlace? = { _ in nil }

  init(
    journal: Journal, lock: Lock, choices: Choices? = nil, whereabouts: Whereabouts? = nil,
    place: Place = .write, today: Day? = nil
  ) {
    self.journal = journal
    self.lock = lock
    self.choices = choices ?? Choices()
    self.whereabouts = whereabouts ?? Whereabouts()
    connect = ConnectModel(journal)
    self.place = place
    self.today = today ?? Day.today()
    if journal.account == nil { before = .connect }
    self.whereabouts.found = { latitude, longitude, accuracy in
      Task { await journal.isAt(latitude, longitude, accuracy: accuracy) }
    }
  }

  /// The store could not be opened. Connect says so itself, and tries again with its own key.
  var isSpilled: Bool { journal.isBroken && before != .connect }
  /// A field has the cursor: with a hardware keyboard nothing else shows it.
  @ObservationIgnored private var fields = 0
  private(set) var isTyping = false
  func field(begins: Bool) {
    fields = max(0, fields + (begins ? 1 : -1))
    if isTyping != (fields > 0) { isTyping = fields > 0 }
  }

  #if STEPS
    /// What is open on a page, for the step that shows it.
    @ObservationIgnored var shows: String?
  #endif

  // MARK: Paper

  var isNight: Bool {
    switch journal.preferences.theme {
    case .night: true
    case .day: false
    case .system: systemIsDark
    }
  }
  /// A day and its stories are on their own paper, everything else on today's.
  func paper(of place: Place) -> Paper {
    switch place {
    case .paper(let day): Paper(weekday: day.weekday, night: isNight)
    case .story(let id):
      Paper(weekday: (journal.thought(id)?.day ?? today).weekday, night: isNight)
    default: Paper(weekday: today.weekday, night: isNight)
    }
  }
  var paper: Paper { paper(of: place) }

  // MARK: Going on

  /// Goes there, as paper does: it knows by itself how, from where one is. `from` is what was pressed, where the page
  /// grows out of it; `by` is a movement of one's own.
  func go(_ to: Place, from: CGRect? = nil, by: Way? = nil) {
    guard to != place else { return bar.toTop() }
    guard came.takes() else { return }
    let here = place
    let way = by ?? self.way(to, from: from)
    trail.append(here)
    if trail.count > 24 { trail.removeFirst() }
    turn(to, way) { [self] in
      place = here
      _ = trail.popLast()
    }
  }

  /// Back to where one came from, by the same movement the other way. One that still goes there turns round.
  func back() {
    if press.turnBack() { return }
    guard came.takes() else { return }
    let here = place
    let to: Place
    switch here {
    case .settings(.list): to = .papers
    case .settings(let page): to = .settings(page.under)
    default: to = trail.last ?? .paper(today)
    }
    // (the trail is what one sees of a pile: what lay over `to` is gone with this page)
    if let at = trail.lastIndex(of: to) { trail.removeSubrange(at...) }
    var way = self.way(to, from: nil)
    if case .story(let id) = here {
      way = .storyBack { [self] in
        storyOf(id) ?? StoryPlace(CGRect(x: 24, y: 300, width: 354, height: 120))
      }
    }
    turn(to, way, undo: nil)
  }

  /// At once and with no movement: what a widget, a link or Siri opens, and the page under a finger.
  func show(_ to: Place) {
    place = to
    bar.open()
    reads()
  }
  /// From outside: what moved is over, and the way back leads to today's paper.
  func open(_ to: Place) {
    opened += 1
    press.finish()
    question = nil
    trail = to == .write ? [] : [.paper(today)]
    show(to)
  }

  /// A page that is changed without going anywhere, such as by night: the movement alone.
  func turn(_ way: Way, _ change: @escaping @MainActor () -> Void) {
    let paper = paper
    Task { await press.go(way, paper: paper, change: change) }
  }

  private func turn(_ to: Place, _ way: Way, undo: (@MainActor () -> Void)?) {
    came = JustCame()
    let paper = paper(of: to)
    var back: (@MainActor () -> Void)?
    if let undo {
      back = { [self] in
        undo()
        reads()
      }
    }
    Task {
      if case .back(let year) = to { await pages.back.ready(year, self) }
      await press.go(way, paper: paper, undo: back) { self.show(to) }
    }
  }

  private func way(_ to: Place, from: CGRect?) -> Way {
    switch (place, to) {
    case (_, .write): return .freshSheet
    case (.write, .paper):
      if let from { return .unfold(from: from) }
      return .putAway
    case (_, .story(let id)):
      if let at = storyOf(id) { return .story(at) }
      if let from { return .lift(from: from) }
      return .cover
    case (.write, _): return .putAway
    case (.papers, .paper(let day)):
      if let tile = from ?? tileOf(day) { return .unfold(from: tile) }
      return .cover
    case (.back, .paper(let day)):
      if let from { return .unfold(from: from) }
      return day == today ? .turnOver(toBack: false) : .cover
    case (.paper(let day), .papers):
      return .foldOnto { [self] in
        tileOf(day) ?? CGRect(x: 150, y: 400, width: 109, height: 134)
      }
    case (.papers, .find), (.find, .papers): return .cover
    case (_, .back): return .turnOver(toBack: true)
    default: return .cover
    }
  }

  /// Core is told what is read, so that nothing from elsewhere moves it.
  private func reads() {
    journal.reading =
      switch place {
      case .paper(let day): .paper(day)
      case .story(let id): .story(id)
      case .papers: .papers
      case .find: .found
      default: .nothing
      }
  }

  // MARK: What is said and asked

  /// A capsule over the bar: 4 seconds, or as many as it is told.
  func say(_ text: String, _ about: String? = nil, seconds: Double = 4) {
    Haptics.shared.play(.tap)
    done.say(.says(text, about: about, key: "did"))
    guard seconds > 4 else { return }
    done.hold()
    Task {
      try? await Task.sleep(for: .seconds(seconds - 4))
      done.letGo()
    }
  }
  /// What can be undone: 6 seconds.
  func undo(_ text: String, _ run: @escaping @MainActor @Sendable () async -> Void) {
    Haptics.shared.play(.tap)
    done.say(.undo(text, key: "did", run: run))
  }

  /// Before what cannot be undone. Its verb waits until `run` is done.
  func ask(
    _ title: String, _ line: String, verb: String, run: @escaping @MainActor () async -> Void
  ) {
    guard question == nil else { return }
    Sounds.shared.play(.leaf)
    question = Question(title: title, line: line, verb: verb, run: run)
  }
  func stay() { question = nil }

  /// What the server keeps from a token alone: asks for the web app's passcode, on glass from below, and runs `work`
  /// with it. Wrong tries and waits are the sheet's. True when it is done; false when it was put away or came to
  /// nothing, and then that was said. `failed`: what to say when nobody knows whether it was done.
  @discardableResult
  func withPasscode(
    _ why: String, failed: String = "Your server cannot be reached.",
    _ work: @escaping @MainActor (_ passcode: String) async throws -> Void
  ) async -> Bool {
    guard proof == nil else { return false }
    guard journal.takesProof else {
      say("Your server has to be updated for this.", "The web app can do it now.", seconds: 6)
      return false
    }
    return await withCheckedContinuation { goesOn in
      Sounds.shared.play(.leaf)
      proof = Proof(why: why, failed: failed, work: work) { [self] done in
        guard proof != nil else { return }
        proof = nil
        goesOn.resume(returning: done)
      }
    }
  }

  // MARK: Connected, and not any more

  /// What was switched on while a new Feed was set up.
  @ObservationIgnored var wishes: (place: Bool, weather: Bool)?
  /// The phone listens, and what is said is printed.
  var listens = false

  /// The token is right: the papers come in, if it takes long enough to be seen.
  func connected() {
    if let wishes {
      if wishes.place { journal.set(.place(true)) }
      if wishes.weather { journal.set(.weather(true)) }
      self.wishes = nil
    }
    turnBefore(.cover) { [self] in
      place = .write
      trail = []
      before = journal.isWhole ? nil : .bringing
      connect.forget()
    }
  }
  /// The first papers go on behind the blank page.
  func writesAlready() {
    guard before == .bringing else { return }
    turnBefore(.freshSheet) { [self] in before = nil }
  }
  /// All of them are here: the top of the pile opens.
  func cameIn() {
    guard before == .bringing else { return }
    let newest = journal.front(today).count > 0 ? today : journal.book.older(than: today) ?? today
    place = .paper(newest)
    turnBefore(.unfold(from: CGRect(x: 292, y: 318, width: 92, height: 40))) { [self] in
      before = nil
    }
  }
  private func turnBefore(_ way: Way, _ change: @escaping @MainActor () -> Void) {
    let paper = paper
    Task {
      await press.go(way, paper: paper) {
        change()
        reads()
      }
    }
  }
  /// A token that was stopped: where the new one is given, and back to what is on the phone.
  func asksForToken() { turnBefore(.cover) { [self] in before = .connect } }
  func readsOn() { turnBefore(.cover) { [self] in before = nil } }

  func askToDisconnect() {
    let waiting = journal.unsent
    ask(
      "Disconnect this iPhone?",
      "Your thoughts are taken off this phone. They stay on your server. "
        + (waiting == 0
          ? "Nothing is waiting to be sent."
          : waiting == 1
            ? "One has not been sent yet, and would be lost."
            : "\(Words.number(waiting)) have not been sent yet, and would be lost."),
      verb: "Disconnect"
    ) { [self] in Task { await disconnect() } }
  }
  /// With the web app's passcode, so that the token stops. Where that cannot be it may go without, and says so.
  private func disconnect() async {
    if journal.takesProof {
      let done = await withPasscode("To stop this iPhone’s token.") { [self] in
        try await journal.disconnect(passcode: $0)
      }
      if done { return gone() }
    }
    ask(
      "Disconnect without it?", "The token goes on working. Stop it in the web app.",
      verb: "Disconnect"
    ) { [self] in
      do { try await journal.disconnect(passcode: nil) } catch {
        return say("This iPhone could not be emptied.", "Try it once more.")
      }
      gone()
    }
  }
  private func gone() {
    lists.devices.put(nil)
    lists.tokens.put(nil)
    lock.switchOff()
    turnBefore(.cover) { [self] in
      connect.forget()
      trail = []
      place = .write
      before = .connect
    }
  }

  // MARK: The clock, the keyboard

  /// Each minute, and when the app comes back.
  func tick(_ now: Date = Date()) {
    let day = Day.today(now)
    guard day != today else { return }
    let was = today
    today = day
    if place == .paper(was) { show(.paper(day)) }
  }

  func keyboard(stands height: CGFloat) {
    if height > 200 { UserDefaults.standard.set(Double(height), forKey: Self.lastKeyboard) }
    guard !isFilming else { return }
    if height != keyboard { keyboard = height }
  }
  private static let lastKeyboard = "keyboard.height"

  /// Once, before the first frame.
  func filmBegins() {
    guard !hasFilmed else { return }
    hasFilmed = true
    isFilming = true
    let last = UserDefaults.standard.double(forKey: Self.lastKeyboard)
    keyboard = last > 0 ? last : 335
  }
  func filmEnds() {
    guard isFilming else { return }
    isFilming = false
    // (with a keyboard of its own on a cable none comes up)
    Task {
      try? await Task.sleep(for: .milliseconds(1200))
      if !hasKeyboard { keyboard = 0 }
    }
  }
  @ObservationIgnored private var hasFilmed = false
  /// Whether iOS has shown one since the film.
  @ObservationIgnored var hasKeyboard = false

  /// The bar is away while one writes or finds, and where there is nowhere to go.
  var barIsDown: Bool { keyboard > 0 || before != nil }

  // MARK: What arrives

  func tell(_ news: News) {
    switch news {
    case .noSignal:
      Haptics.shared.play(.warning)
      Sounds.shared.play(.away)
      island.say("signal", "No signal.", "Your thoughts are kept here.")
    case .notAnswering:
      Haptics.shared.play(.warning)
      Sounds.shared.play(.away)
      island.say(
        "signal", "Your server isn’t answering.", "Nothing is lost. It keeps trying.", "Try now"
      ) { [self] in await journal.tryNow() }
    case .back(let sent):
      island.say(
        "signal", "Back online.",
        sent > 0 ? "\(Words.number(sent)) sent." : "Everything is sent.")
      arrive()
    case .more(let new):
      let text =
        new == 0 ? "Changed on another device." : "\(Words.number(new)) more from another device."
      island.say("more", text, nil, "Show") { [self] in
        journal.letIn()
        return true
      }
      arrive()
    case .bothKept(let id):
      island.say("both", "Changed on two devices.", "Both are kept.", "Look") { [self] in look(id) }
      arrive()
    case .thrownAway(let id):
      island.say("away", "Thrown away on another device.", "It is still here.", "Undo") { [self] in
        journal.bringBack(id)
        return true
      }
      arrive()
    case .refused(let id):
      Haptics.shared.play(.warning)
      island.say("refused", "A thought was not taken.", "It is kept here.", "Look") { [self] in
        look(id)
      }
    case .stopped(let waiting):
      Haptics.shared.play(.warning)
      island.say(
        "stopped", "Your token was stopped.",
        waiting == 0
          ? nil
          : waiting == 1
            ? "One thing waits to be sent." : "\(Words.number(waiting)) things wait to be sent.",
        "New token"
      ) { [self] in
        asksForToken()
        return true
      }
    }
  }
  private func look(_ id: String) -> Bool {
    if place != .story(id) { go(.story(id), by: .cover) }
    return true
  }
  private func arrive() {
    Haptics.shared.play(.success)
    Sounds.shared.play(.arrive)
  }
}

/// What is asked before something that cannot be undone.
@MainActor struct Question: Identifiable {
  let id = UUID()
  let title: String
  let line: String
  let verb: String
  let run: @MainActor () async -> Void
}

/// The web app's passcode, asked for one deed.
@MainActor struct Proof: Identifiable {
  let id = UUID()
  let why: String
  let failed: String
  let work: @MainActor (String) async throws -> Void
  let done: @MainActor (Bool) -> Void
}

/// The bar at the foot: open, or drawn together when one scrolls down.
@MainActor @Observable final class Bar {
  private(set) var isSmall = false
  /// Goes up when the place one is at was pressed again: its page scrolls to the top.
  private(set) var tops = 0
  @ObservationIgnored private var at: CGFloat = 0
  /// Where the finger last turned round.
  @ObservationIgnored private var turned: CGFloat = 0
  @ObservationIgnored private var goesDown = false

  func scrolled(to y: CGFloat) {
    guard y != at else { return }
    if (y > at) != goesDown {
      goesDown.toggle()
      turned = at
    }
    at = y
    if !isSmall, goesDown, y > 40, y - turned > 40 { isSmall = true }
    if isSmall, !goesDown && turned - y > 7 || y <= 4 { isSmall = false }
  }
  func open() {
    at = 0
    turned = 0
    if isSmall { isSmall = false }
  }
  func toTop() { tops += 1 }
}
