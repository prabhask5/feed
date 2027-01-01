#if STEPS
  import Core
  import Standards
  import SwiftUI
  import Wire

  /// Every screen and state on invented papers, without a server. Demo/steps.json is the list.
  struct Demo: View {
    let step: String
    let show: (String?) -> Void
    @State private var desk: Desk?
    @Environment(\.colorScheme) private var scheme

    var body: some View {
      Group {
        if let desk {
          Root(desk: desk, opens: step == "opening")
        } else {
          Paper(weekday: 4, night: scheme == .dark).paper.color.ignoresSafeArea()
        }
      }
      .id(step)
      .overlay(alignment: .leading) { if !Standards.still { menu } }
      .transaction { if Standards.still { $0.animation = nil } }
      .task(id: step) { desk = await Self.make(step) }
    }

    /// One dot in the margin: nothing of a page is under it.
    private var menu: some View {
      Menu {
        ForEach(Standards.steps) { one in Button(one.name) { show(one.id) } }
        Divider()
        Button("Leave the demo") {
          Standards.leaveDemo()
          show(nil)
        }
      } label: {
        Circle().fill(.gray.opacity(0.7)).frame(width: 9, height: 9).frame(width: 22, height: 44)
          .contentShape(.rect)
      }
      .accessibilityLabel("Show…")
    }

    // MARK: The steps

    private static func desk(
      _ place: Place, _ server: InventedServer = .init(), lock: Lock? = nil,
      whereabouts: Whereabouts? = nil, _ change: (inout Journal.Shown) -> Void = { _ in }
    ) -> Desk {
      let journal = Journal(showing: Invented.shown(change), transport: server)
      let desk = Desk(
        journal: journal, lock: lock ?? Lock(in: InventedVault(), rounds: 2),
        choices: Choices(in: nil), whereabouts: whereabouts ?? Whereabouts(isOn: true),
        place: place, today: Invented.today)
      // (9:41 pm wherever the iPhone is)
      desk.clock =
        Moment(day: Invented.today, minutes: 21 * 60 + 41, in: TimeZone.current.identifier).date
      desk.island.kept = journal.isReached ? nil : journal.waiting
      return desk
    }
    private static func locked(_ face: InventedFace.Who = .none) async -> Lock {
      let lock = Lock(in: InventedVault(), rounds: 2, biometry: InventedFace(who: .known))
      _ = await lock.choose("123456")
      if face != .none { _ = await lock.useFace(true, why: "") }
      let again = Lock(in: lock.vaultForSteps, rounds: 2, biometry: InventedFace(who: face))
      again.close()
      return again
    }
    private static func waits(_ it: inout Journal.Shown, _ count: Int = 2) {
      it.hasSignal = false
      for at in 0..<count { it.thoughts[at].waits = true }
    }

    static func make(_ step: String) async -> Desk {
      // (two years of papers: not on the thread that draws)
      await Task.detached { _ = Invented.older }.value
      let today = Invented.today
      let settings = Place.settings
      switch step {
      case "opening", "write": return desk(.write)
      case "write-short":
        return desk(.write) {
          $0.draft = Draft(text: "Two pigeons are arguing on the ledge.", begun: Invented.now)
        }
      case "write-long":
        return desk(.write) {
          $0.draft = Draft(
            text: Invented.sun.body + " Nobody in the whole carriage was looking at the sea.",
            begun: Invented.now)
        }
      case "write-right":
        return desk(.write) {
          $0.draft = Draft(
            text: "הקומקום נשמע כמו גשם מהחדר השני.\nAnd then the rain came.", begun: Invented.now)
        }
      case "write-no-signal": return desk(.write) { waits(&$0) }
      case "paper": return desk(.paper(today))
      case "paper-one": return desk(.paper(today - 1))
      case "paper-rain": return desk(.paper(today - 3))
      case "paper-full":
        return desk(.paper(today)) { it in
          for at in 0..<8 {
            it.thoughts.append(
              Invented.thought(
                "more\(at)", today, 9 + at / 2, at * 7,
                "One more small thing, the \(at + 1)th of the morning.", at: 1))
          }
        }
      case "paper-long":
        return desk(.paper(today - 2))
      case "paper-waiting": return desk(.paper(today)) { waits(&$0) }
      case "paper-empty": return desk(.paper(today)) { $0.thoughts = Invented.older }
      case "paper-nothing":
        return desk(.paper(today - 7))
      case "story": return desk(.story("kettle"))
      case "story-long": return desk(.story("lamps"))
      case "story-other": return desk(.story("sun"))
      case "story-corrected":
        return desk(.story("kettle")) { it in
          it.thoughts[0].revision = 2
          it.thoughts[0].updatedAt = Moment(day: today, minutes: 23 * 60 + 2, in: Invented.zone)
          it.versions = [
            "kettle": [
              Version(
                revision: 1, body: "The kettle sounds like rain.",
                writtenAt: it.thoughts[0].writtenAt,
                until: Invented.now)
            ]
          ]
        }
      case "story-correcting":
        return desk(.story("kettle")) {
          $0.corrections = [
            "kettle": Draft(
              text: "The kettle sounds like rain if one is in the other room.", begun: Invented.now,
              revision: 1)
          ]
        }
      case "story-refused":
        return desk(.story("kettle")) {
          $0.thoughts[0].refused = "it is longer than 20,000 letters."
        }
      case "story-versions":
        let it = await make("story-corrected")
        it.shows = "versions"
        return it
      case "story-drawing": return desk(.story("kettle")) { $0.thoughts[0].drawing = "drawn" }
      case "story-both": return desk(.story("kettle")) { $0.thoughts[0].conflict = true }
      case "papers": return desk(.papers)
      case "papers-empty": return desk(.papers) { $0.thoughts = [] }
      case "find", "find-rain", "find-none":
        let it = desk(.find)
        if step == "find-rain" { it.pages.find.ask("rain", it) }
        if step == "find-none" { it.pages.find.ask("giraffe", it) }
        return it
      case "back-page": return desk(.back(2026))
      case "back-page-before": return desk(.back(2025))
      case "back-page-early":
        return desk(.back(2026)) { $0.thoughts = Array(Invented.todays.prefix(3)) }
      case "back-page-few":
        return desk(.back(2025)) { it in
          it.thoughts = Invented.todays + Invented.older.filter { $0.day.year == 2025 }.prefix(4)
        }
      case "spilled": return desk(.write) { $0.isBroken = true }
      case "too-old": return desk(.write) { $0.isTooOld = 2 }
      case "settings": return desk(settings(.list))
      case "settings-place-refused":
        return desk(settings(.list), whereabouts: Whereabouts(isOn: true, isRefused: true))
      case "lock-settings":
        let lock = await locked(.known)
        lock.opened()
        return desk(settings(.lock), lock: lock)
      case "lock-new": return desk(settings(.newPasscode))
      case "lock-face":
        let lock = await locked()
        lock.opened()
        return desk(settings(.faceOffer), lock: lock)
      case "web-passcode": return desk(settings(.webPasscode))
      case "web-passcode-new": return desk(settings(.newWebPasscode))
      case "devices": return desk(settings(.devices))
      case "devices-no-signal":
        return desk(settings(.devices), .init(way: .noSignal)) { $0.hasSignal = false }
      case "tokens": return desk(settings(.tokens))
      case "connection": return desk(settings(.connection))
      case "connection-no-signal":
        return desk(settings(.connection), .init(way: .noSignal)) { waits(&$0) }
      case "connection-test":
        let it = desk(settings(.connection), .init(way: .badKey))
        it.shows = "test"
        return it
      case "connection-sql":
        let it = desk(settings(.connection), .init(way: .behind))
        it.shows = "sql"
        return it
      case "archive-file", "archive-unreadable":
        let it = desk(settings(.archive))
        it.shows = step == "archive-file" ? "file" : "unreadable"
        return it
      case "places-renaming":
        let it = desk(settings(.places))
        it.shows = "renaming"
        return it
      case "connection-behind": return desk(settings(.connection), .init(way: .behind))
      case "sound": return desk(settings(.sound))
      case "haptics": return desk(settings(.haptics))
      case "anywhere": return desk(settings(.anywhere))
      case "archive": return desk(settings(.archive))
      case "thrown-away":
        return desk(settings(.thrownAway)) { it in
          for at in it.thoughts.indices where ["lamps", "post"].contains(it.thoughts[at].id) {
            it.thoughts[at].deletedAt = .now()
          }
        }
      case "thrown-away-none": return desk(settings(.thrownAway))
      case "places": return desk(settings(.places))
      case "places-none":
        return desk(settings(.places)) { it in
          it.places = []
          it.thoughts = []
        }
      case "about": return desk(settings(.about))
      case "question":
        let it = desk(settings(.list))
        it.askToDisconnect()
        return it
      case "passcode":
        let it = desk(settings(.tokens))
        Task {
          await it.withPasscode("To make a token.") { _ in
            throw Trouble.refused(.init(status: 403, code: "wrong_passcode", message: ""))
          }
        }
        return it
      case "connect", "connect-right", "connect-nothing", "connect-not-a-feed", "connect-new",
        "connect-token", "connect-gate":
        let it = desk(.write) { $0.account = nil }
        connects(it.connect, step)
        return it
      case "set-up", "set-up-passcode", "set-up-last":
        let it = desk(.write) { $0.account = nil }
        it.connect.setsUp = true
        it.connect.beginsAt = step == "set-up" ? 0 : step == "set-up-passcode" ? 1 : 2
        return it
      case "first-papers":
        let it = desk(.write) {
          $0.bringing = Bringing(here: 3120, of: 12026, at: Day(year: 2022, month: 3, day: 14))
        }
        it.before = .bringing
        return it
      case "lock": return desk(.write, lock: await locked())
      case "lock-looks": return desk(.write, lock: await locked(.looks))
      case "lock-not-known": return desk(.write, lock: await locked(.stranger))
      case "lock-opens": return desk(.paper(today), lock: await locked(.known))
      case "says-no-signal":
        let it = desk(.paper(today)) { waits(&$0) }
        it.tell(.noSignal)
        return it
      case "says-not-answering":
        let it = desk(.paper(today))
        it.tell(.notAnswering)
        return it
      case "says-more":
        let it = desk(.paper(today))
        it.tell(.more(new: 2))
        return it
      case "says-stopped":
        let it = desk(.paper(today))
        it.tell(.stopped(waiting: 2))
        return it
      case "says-edition":
        let it = desk(.paper(today))
        it.island.say("edition", "A new edition is ready.", "Version 1.1", "Get it") { true }
        return it
      case "undo":
        let it = desk(.paper(today))
        it.undo("Thrown away.") {}
        return it
      case "gone": return desk(.gone)
      default: return desk(.write)
      }
    }

    private static func connects(_ it: ConnectModel, _ step: String) {
      if step != "connect" { it.addressText = "feed.example.com" }
      switch step {
      case "connect-right": it.pretend(.right)
      case "connect-nothing":
        it.pretend(.wrong, "Nothing answers there. Look at the address once more.")
      case "connect-not-a-feed": it.pretend(.wrong, "Something answers, and it is not a Feed.")
      case "connect-gate":
        it.pretend(.wrong, "A sign-in page stands before it. /api has to be open.")
      case "connect-new":
        it.pretend(.wrong, "This Feed is new, and has not been set up yet.", isNew: true)
      case "connect-token":
        it.tokenText = "fd_FAKE"
        it.pretend(
          .right, token: .wrong, "This token is not known. It may have been stopped.")
      default: break
      }
    }
  }
#endif
