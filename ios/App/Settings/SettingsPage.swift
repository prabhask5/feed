import Core
import Standards
import SwiftUI
import Wire

/// Settings and everything under it, by its name.
struct SettingsPage: View {
  let page: Place.Setting
  var body: some View {
    switch page {
    case .list: SettingsList()
    case .lock: LockSettings()
    case .newPasscode: NewPasscode()
    case .faceOffer: FaceOffer()
    case .webPasscode: WebPasscode()
    case .newWebPasscode: NewWebPasscode()
    case .devices: DevicesPage()
    case .tokens: TokensPage()
    case .connection: ConnectionScreen()
    case .sound: SoundPage()
    case .haptics: HapticsPage()
    case .anywhere: AnywherePage()
    case .archive: ArchiveScreen()
    case .thrownAway: TrashScreen()
    case .places: PlacesScreen()
    case .about: AboutPage()
    }
  }
}

struct SettingsList: View {
  @Environment(Desk.self) private var desk
  @Environment(\.openURL) private var openURL
  @State private var nightSwitch = CGPoint(x: 340, y: 230)

  var body: some View {
    let journal = desk.journal
    let here = desk.whereabouts
    Page(printed: true) {
      Title("Settings")
      Plate {
        RowSwitch(
          "Night edition", "Dark paper. Follows your phone unless you change it.",
          isOn: desk.isNight
        ) { night($0 ? .night : .day) }
        .onGeometryChange(for: CGRect.self) { $0.frame(in: .named(Press.space)) } action: {
          nightSwitch = CGPoint(x: $0.maxX - 32, y: $0.midY)
        }
        .contextMenu {
          Button("Follow your phone") { night(.system) }
        }
        .accessibilityAction(named: "Follow your phone") { night(.system) }
        if journal.preferences.place, here.isRefused {
          Row("Say where I am", "This phone would not say. iOS Settings has to allow it.") {
            Key("iOS Settings", .small) {
              if let at = URL(string: UIApplication.openSettingsURLString) { openURL(at) }
            }
          }
        } else {
          RowSwitch(
            "Say where I am",
            journal.preferences.place && !here.isOn
              ? "On, on your other devices. Switch it on here for this one."
              : "Each thought gets a place name, worked out on your phone.",
            isOn: journal.preferences.place && here.isOn
          ) { on in
            if on { here.ask() } else { here.forget() }
            if on || !journal.preferences.place || here.wasOn { journal.set(.place(on)) }
          }
        }
        RowSwitch(
          "Note the weather", "Your server asks for it, with a rounded location.",
          isOn: journal.preferences.weather
        ) { journal.set(.weather($0)) }
      }
      Plate {
        leads(.lock, "Lock", "This iPhone’s own passcode, or Face ID")
        leads(.webPasscode, "Passcode", "The web app’s. Change it, passkeys, and how soon it asks")
        leads(.devices, "Devices", devices)
        leads(.tokens, "API tokens", tokens)
        leads(.connection, "Connection", "Your Supabase, and what goes over the wire")
      }
      Plate {
        leads(.sound, "Sound", "Paper, wood and lead type")
        leads(.haptics, "Haptics", desk.choices.haptics ? "On" : "Off")
        leads(.anywhere, "Write from anywhere", "Lock Screen, Action button, Control Center")
        leads(.archive, "Bring in and take out", "Everything as plain files")
        leads(.thrownAway, "Thrown away", "Kept for thirty days")
        leads(.places, "Places", "Your own names for them")
        leads(.about, "About", "Version \(Standards.version)")
      }
      Plate {
        RowKey(
          "Disconnect", "Takes your thoughts off this phone. They stay on your server.",
          alarm: true, sign: nil
        ) { disconnect() }
      }
    }
    .accessibilityIdentifier("settings")
  }

  private func leads(_ page: Place.Setting, _ name: String, _ about: String) -> some View {
    RowKey(name, about) { desk.go(.settings(page)) }.accessibilityIdentifier("to-\(page.rawValue)")
  }
  private var devices: String {
    guard let all = desk.lists.devices.value else { return "Where the web app is signed in" }
    return all.isEmpty ? "None is signed in"
      : "\(Words.number(all.count)) \(all.count == 1 ? "is" : "are") signed in"
  }
  private var tokens: String {
    guard let all = desk.lists.tokens.value else { return "For an iPhone app, a Shortcut or a script" }
    return "\(Words.number(all.count)) in use"
  }

  /// It spreads from the switch that was pressed.
  private func night(_ theme: Preferences.Theme) {
    guard theme != desk.journal.preferences.theme else { return }
    desk.turn(.spread(from: nightSwitch)) { desk.journal.set(.theme(theme)) }
  }

  private func disconnect() {
    let waiting = desk.journal.waiting
    desk.ask(
      "Disconnect this iPhone?",
      "Your thoughts are taken off this phone. They stay on your server. "
        + (waiting == 0
          ? "Nothing is waiting to be sent."
          : waiting == 1
            ? "One has not been sent yet, and would be lost."
            : "\(Words.number(waiting)) have not been sent yet, and would be lost."),
      verb: "Disconnect"
    ) { Task { await desk.disconnect() } }
  }
}

// MARK: The lock of this iPhone

struct LockSettings: View {
  @Environment(Desk.self) private var desk
  @State private var asks = false
  var body: some View {
    let lock = desk.lock
    Page(printed: true) {
      Title("Lock")
      Plate {
        RowSwitch("Lock", "Asks for your passcode when you come back.", isOn: lock.isOn) { on in
          if on { return desk.go(.settings(.newPasscode)) }
          Task {
            if await lock.knows("To switch the lock off.") { return lock.switchOff() }
            asks = true
          }
        }
        if lock.isOn {
          if lock.hasFace {
            RowSwitch(
              "Face ID", "It opens Feed first. Your passcode always works, too.", isOn: lock.usesFace
            ) { on in
              desk.presses.press("face") { _ = await lock.useFace(on, why: "To open your papers.") }
            }
          }
          RowKey("Change the passcode", "6 to 12 digits") { desk.go(.settings(.newPasscode)) }
          RowChoice(
            "Ask for it", "When you come back after", Self.times, chosen: lock.after
          ) { lock.ask($0) }
        }
      }
      Note(
        "The passcode is this phone’s own. The lock keeps your thoughts from other eyes. It is not encryption."
      )
    }
    .sheet(isPresented: $asks) { WhoIsIt { lock.switchOff() } }
  }
  static let times: [(Lock.After, String)] = [
    (.atOnce, "At once"), (.minute, "A minute"), (.fiveMinutes, "Five minutes"), (.hour, "An hour"),
    (.never, "Never"),
  ]
}

/// The passcode there is, before the lock is switched off or its passcode changed.
private struct WhoIsIt: View {
  let right: @MainActor () -> Void
  @Environment(Desk.self) private var desk
  @Environment(\.dismiss) private var dismiss
  @Environment(\.paper) private var paper
  var body: some View {
    VStack(spacing: 0) {
      Title("Your passcode", size: 28).padding(.top, 26)
      KnownCode(low: true) {
        right()
        dismiss()
      }
    }
    .foregroundStyle(paper.ink.color)
    .presentationDetents([.height(500)])
    .presentationDragIndicator(.visible)
  }
}

/// Squares and keys that take the lock's own passcode, and say when it is not that one.
private struct KnownCode: View {
  var low = false
  let right: @MainActor () -> Void
  @Environment(Desk.self) private var desk
  @State private var code = ""
  @State private var said = ""
  @State private var shaken = 0
  var body: some View {
    let lock = desk.lock
    CodeEntry(
      code: $code, of: lock.digits, said: said, shaken: shaken, low: low, rests: lock.rests != nil
    ) { typed in
      Task {
        let answer = await lock.enter(typed)
        if answer == .right { return right() }
        Haptics.shared.play(.error)
        Sounds.shared.play(.no)
        shaken += 1
        said = "Not that one."
        try? await Task.sleep(for: .milliseconds(300))
        code = ""
      }
    }
    .task(id: lock.rests) {
      while let rests = lock.rests, !Task.isCancelled {
        said = "Too many tries. Again in \(Lock.spoken(rests.timeIntervalSinceNow))."
        try? await Task.sleep(for: .seconds(1))
      }
      if said.hasPrefix("Too many") { said = "" }
    }
  }
}

/// Squares, a line under them and keys. `full` hears each code that fills them.
struct CodeEntry: View {
  @Binding var code: String
  let of: Int
  var said = ""
  var shaken = 0
  var low = false
  var rests = false
  var waits = false
  /// One square more, if there may be.
  var longer: (@MainActor () -> Void)?
  let full: @MainActor (String) -> Void
  @Environment(\.paper) private var paper

  var body: some View {
    VStack(spacing: 0) {
      Squares(filled: code.count, of: of, shaken: shaken).waits(waits)
        .padding(.top, 20).padding(.bottom, 6)
      Text(said).font(Face.ui(15)).foregroundStyle(paper.soft.color)
        .multilineTextAlignment(.center)
        .frame(minHeight: 22)
        .accessibilityIdentifier("code-said")
      Keypad(special: longer == nil ? .none : .word("Longer"), low: low, rests: rests) {
        type($0)
      } other: {
        longer?()
      } delete: {
        if !waits { _ = code.popLast() }
      }
      .padding(.top, 16)
      .typesDigits { type($0) } delete: { if !waits { _ = code.popLast() } }
    }
    .frame(maxWidth: .infinity)
  }
  private func type(_ digit: Int) {
    guard !waits, !rests, code.count < of else { return }
    code.append(String(digit))
    guard code.count == of else { return }
    let typed = code
    Task {
      // (the last square is seen full)
      try? await Task.sleep(for: .milliseconds(190))
      full(typed)
    }
  }
}

/// A passcode for this iPhone, twice. Changing it asks for the one there is first, unless Face ID knew its owner.
struct NewPasscode: View {
  @Environment(Desk.self) private var desk
  private enum Step { case now, new, again }
  @State private var step = Step.new
  @State private var first = ""
  @State private var code = ""
  @State private var digits = 6
  @State private var said = ""
  @State private var shaken = 0
  @State private var wasOn = false

  var body: some View {
    Page {
      VStack(spacing: 0) {
        Title(step == .now ? "Your passcode" : step == .new ? "A new one" : "Once more", size: 34)
          .padding(.bottom, -6)
        if step == .now {
          KnownCode { step = .new }
        } else {
          CodeEntry(
            code: $code, of: digits,
            said: !said.isEmpty
              ? said : step == .new ? "Six digits, or more" : "So that it is the one you meant",
            shaken: shaken,
            longer: step == .new && digits < Lock.longest ? { digits += 1 } : nil
          ) { typed in full(typed) }
        }
      }
      .frame(maxWidth: .infinity)
      .padding(.horizontal, -Measure.margin)
    }
    .task {
      wasOn = desk.lock.isOn
      guard wasOn else { return }
      step = .now
      if await desk.lock.knows("To change the passcode.") { step = .new }
    }
  }

  private func full(_ typed: String) {
    if step == .new {
      first = typed
      code = ""
      said = ""
      step = .again
      return
    }
    guard typed == first else {
      Haptics.shared.play(.error)
      Sounds.shared.play(.no)
      shaken += 1
      said = "That was another one. From the start."
      code = ""
      first = ""
      step = .new
      return
    }
    Task {
      guard await desk.lock.choose(typed) else {
        said = "It could not be kept. Try it once more."
        code = ""
        step = .new
        return
      }
      Haptics.shared.play(.success)
      if !wasOn, desk.lock.hasFace {
        desk.go(.settings(.faceOffer))
      } else {
        desk.back()
        if wasOn { desk.say("The passcode is changed.") }
      }
    }
  }
}

/// Once, after a passcode was chosen.
struct FaceOffer: View {
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper
  @State private var turns = false
  @State private var refused = false
  var body: some View {
    Page {
      VStack(spacing: 0) {
        Glyph(.face, 104)
          .scaleEffect(2.3)
          .foregroundStyle(paper.spot.color)
          .frame(width: 168, height: 168)
          .glassEffect(.regular, in: .rect(cornerRadius: 54))
          .rotation3DEffect(.degrees(turns ? 24 : -12), axis: (0, 1, 0), perspective: 0.5)
          .animation(
            Press.isStill ? nil : .easeInOut(duration: 1.7).repeatForever(autoreverses: true),
            value: turns
          )
          .padding(.top, 40).padding(.bottom, 30)
          .accessibilityHidden(true)
        Title("Open with Face ID?").multilineTextAlignment(.center)
        Says("Then a look opens Feed here. Your passcode goes on working.")
          .multilineTextAlignment(.center)
        Key("Use Face ID", .main, waits: desk.presses.shows("face")) {
          desk.presses.press("face") {
            refused = !(await desk.lock.useFace(true, why: "To open your papers."))
            if !refused { desk.back() }
          }
        }
        .padding(.top, 60)
        Key("Not now") { desk.back() }.padding(.top, 10)
        Note(
          refused
            ? "Face ID did not know you, or iOS Settings does not allow it."
            : "You can switch it on later, in Settings under Lock."
        )
        .multilineTextAlignment(.center)
      }
      .frame(maxWidth: .infinity)
    }
    .onAppear { if !Press.isStill { turns = true } }
  }
}

// MARK: What this iPhone does

struct SoundPage: View {
  @Environment(Desk.self) private var desk
  private static let all: [(String, String, Sounds.Sound)] = [
    ("The roller", "felt on lead", .roller), ("The slot", "paper going in", .slot),
    ("Printed", "a thud and a small bell", .printed), ("A paper", "newsprint, opening", .paper),
    ("The back page", "type in its box", .letters), ("Thrown away", "paper tearing", .tear),
  ]
  var body: some View {
    Page(printed: true) {
      Title("Sound")
      Plate {
        RowSwitch(
          "Sounds",
          "Short ones. They keep quiet with the silent switch, and never stop your music.",
          isOn: desk.choices.sounds
        ) {
          desk.choices.sounds = $0
          if $0 { Sounds.shared.play(.bell) }
        }
      }
      Heading("What there is to hear")
      Plate {
        ForEach(Self.all, id: \.0) { name, about, sound in
          Button { Sounds.shared.play(sound) } label: { Fact(name, about).contentShape(.rect) }
            .buttonStyle(Darkens())
            .disabled(!desk.choices.sounds)
        }
      }
    }
  }
}

struct HapticsPage: View {
  @Environment(Desk.self) private var desk
  var body: some View {
    Page(printed: true) {
      Title("Haptics")
      Plate {
        RowSwitch(
          "Haptics", "What you press gives way, and what lands has a weight.",
          isOn: desk.choices.haptics
        ) {
          desk.choices.haptics = $0
          if $0 { Haptics.shared.play(.thud) }
        }
        RowSwitch(
          "Under the typing", "A tick of type for each letter.", isOn: desk.choices.typing
        ) { desk.choices.typing = $0 }
      }
    }
  }
}

struct AnywherePage: View {
  @Environment(Desk.self) private var desk
  var body: some View {
    let name = desk.journal.account?.address.name ?? ""
    Page(printed: true) {
      Title("Write from anywhere")
      Says("One press, and the cursor is there. Nothing has to be set up on your server.")
      Plate {
        way("Lock Screen", "Hold the Lock Screen, Customise, and take Write", .pen)
        way("Action button", "Settings, Action Button, Controls, Write", .pen)
        way("Control Center", "Add a control, Write", .pen)
        way("Home Screen", "A widget: a blank page, the front page, a year ago", .grid)
        way("Share", "In any app: Share, Feed. The words are on the page", .paper)
        way("Siri", "“Print a thought in Feed.” It asks, you say it", .mic)
      }
      Heading("For a script, or a button on the wall")
      Says("Each gets a token of its own.")
      Plate { RowKey("API tokens", "Make one, or stop one") { desk.go(.settings(.tokens)) } }
      Plate {
        Fact("Send to", "\(name)/api/v1/thoughts")
        Fact("With", "Authorization: Bearer, and the token")
        Fact("As JSON", "body, tz, source")
      }
      Heading("From a link")
      Plate { Fact("Words on a page", "\(name)/new?text=…") }
    }
  }
  private func way(_ name: String, _ how: String, _ sign: Sign) -> some View {
    Row(name, how) { Glyph(sign) }.accessibilityElement(children: .combine)
  }
}

struct AboutPage: View {
  @Environment(Desk.self) private var desk
  @Environment(\.openURL) private var openURL
  var body: some View {
    Page(printed: true) {
      Title("About")
      Says("A newspaper of your passing thoughts, on your own server.")
      Plate {
        Fact("Version", Standards.version)
        Fact("On your server", desk.journal.server.version ?? "Not known")
      }
      Plate {
        RowKey("The API", "What a program can ask of Feed") {
          if let at = desk.journal.account?.address.origin {
            openURL(at.appending(path: "api/v1/openapi.json"))
          }
        }
        RowKey("The source", "Under the MIT licence") {
          if let at = URL(string: "https://github.com/prabhask5/feed") { openURL(at) }
        }
      }
      Note("Place names are from GeoNames, CC BY 4.0.")
    }
  }
}
