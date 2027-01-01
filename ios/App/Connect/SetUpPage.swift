import Core
import SwiftUI
import Wire

/// A new Feed, set up from the phone in three pages: where the papers live, a passcode for the web app, and two small
/// things. This iPhone then makes its own token.
struct SetUpPage: View {
  let desk: Desk
  @State var model: SetUpModel
  @State private var code = ""
  @State private var first = ""
  @State private var digits = 6
  @State private var said = ""
  @State private var shaken = 0
  @State private var place = false
  @State private var weather = false
  @State private var byHand = false
  @Environment(\.paper) private var paper
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    Page {
      HStack(spacing: 7) {
        ForEach(0..<3) { at in
          Capsule().fill((at <= model.step ? paper.spot : paper.dent).color).frame(height: 5)
        }
      }
      .padding(.bottom, 16)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("Page \(model.step + 1) of 3")
      switch model.step {
      case 0: keys
      case 1: passcode
      default: small
      }
    }
    .overlay(alignment: .topLeading) {
      if model.step == 0 {
        RoundKey(.back, "Back") { dismiss() }
          .padding(.leading, Measure.glass).padding(.top, Measure.keys).ignoresSafeArea()
      }
    }
    .overlay { DoneCapsule(messages: desk.done, keyboard: desk.keyboard) }
    .foregroundStyle(paper.ink.color)
    .animation(Press.isStill ? nil : .smooth(duration: 0.4), value: model.step)
    .task { await model.begin() }
  }

  @ViewBuilder private var keys: some View {
    Title("Where do your papers live?", size: 36)
    Says("Feed keeps everything in your own Supabase.")
    if model.unreadable {
      Note(
        "A saved configuration is here, and it cannot be read: it was saved with another `APP_SECRET`. Put that one back, or go on and set Feed up again."
      )
    }
    if model.hasKeys {
      Says("Your keys are saved. What is left is to make the tables.")
    } else if model.sql == nil {
      VStack(spacing: 14) {
        ForEach(SetUpModel.Field.allCases.filter { $0 != .database || byHand }, id: \.self) { field in
          SetUpField(field: field, model: model)
        }
      }
      .padding(.bottom, 8)
      if !byHand {
        Plate {
          RowKey("The tables can’t be made with the keys alone?", "A Postgres connection string", sign: .down) {
            byHand = true
          }
        }
      }
    }
    VStack(alignment: .leading, spacing: 0) {
      ForEach(Array(model.checks.enumerated()), id: \.offset) { at, text in
        CheckLine(text, done: at < model.passed)
      }
    }
    .padding(.vertical, 12)
    if let sql = model.sql {
      Coupon(
        title: "Setup SQL", text: sql,
        about: "Feed has no way to make its tables itself. Run all of it in your Supabase’s SQL editor, and check again."
      )
    }
    if !model.said.isEmpty {
      Note(model.said, alarm: true).accessibilityIdentifier("setup-said")
    }
    Key(model.sql == nil ? "Connect" : "Check again", .main, waits: model.waits) {
      Task { await model.connect() }
    }
    .shakes(model.shaken)
  }

  @ViewBuilder private var passcode: some View {
    Title(first.isEmpty ? "Choose a passcode" : "Once more", size: 36)
    Says(
      first.isEmpty
        ? "For the web app, six digits or more. This iPhone gets a token by itself."
        : "So that it is the one you meant")
    CodeEntry(
      code: $code, of: digits, said: said, shaken: shaken, waits: model.waits,
      longer: first.isEmpty && digits < 12 ? { digits += 1 } : nil
    ) { typed in
      if first.isEmpty {
        first = typed
        code = ""
        said = ""
      } else if typed != first {
        again("That was another one. From the start.")
      } else {
        Task {
          let trouble = await model.choose(typed)
          if let trouble { again(trouble) }
          code = ""
          first = ""
        }
      }
    }
    .padding(.horizontal, -Measure.margin)
  }
  private func again(_ text: String) {
    Haptics.shared.play(.error)
    Sounds.shared.play(.no)
    shaken += 1
    said = text
    code = ""
    first = ""
  }

  @ViewBuilder private var small: some View {
    Title("Two small things", size: 36)
    Says("All of it is optional, and can change later.")
    Plate {
      RowSwitch(
        "Say where I am", "Each thought gets a place name, worked out on your phone.", isOn: place
      ) {
        place = $0
        if $0 { desk.whereabouts.ask() } else { desk.whereabouts.forget() }
      }
      RowSwitch(
        "Note the weather", "Your server asks for it, with a rounded location.", isOn: weather
      ) { weather = $0 }
    }
    Plate {
      VStack(alignment: .leading, spacing: 0) {
        Text("Two things to do on your server").font(Face.ui(17, .bold)).padding(.top, 10)
        Note("Switch off sign-ups in Supabase: `GOTRUE_DISABLE_SIGNUP=true`")
        Note("Back up the `/data` folder. The key to your settings is in it.")
      }
    }
    Key("Print the first edition", .main) {
      guard let account = model.account else { return }
      desk.wishes = (place, weather)
      model.done(account)
    }
    .padding(.top, 14)
  }
}

private struct SetUpField: View {
  let field: SetUpModel.Field
  let model: SetUpModel
  @FocusState private var writes: Bool
  var body: some View {
    EntryField(
      field.label, field.hint,
      text: Binding(get: { model.typed[field] ?? "" }, set: { model.type($0, in: field) }),
      state: model.states[field] ?? .open, said: model.wrong[field] ?? "", secret: field != .url,
      fixed: model.fixed.contains(field)
    ) { model.look(at: field) }
    .focused($writes)
    .keyboardType(field == .url ? .URL : .asciiCapable)
    .onChange(of: writes) { if !$1 { model.look(at: field) } }
  }
}

/// A line that is stamped when it has really passed.
struct CheckLine: View {
  let text: String
  let done: Bool
  var failed = false
  @Environment(\.paper) private var paper
  init(_ text: String, done: Bool, failed: Bool = false) {
    self.text = text
    self.done = done
    self.failed = failed
  }
  var body: some View {
    HStack(spacing: 12) {
      Rectangle().strokeBorder(paper.ink.color, lineWidth: 1.5).frame(width: 22, height: 22)
        .overlay {
          if done {
            Glyph(.check, 15).foregroundStyle(paper.spot.color)
              .transition(.asymmetric(insertion: .scale(scale: 2.6).combined(with: .opacity), removal: .opacity))
          }
        }
      Text(text).font(Face.ui(16)).strikethrough(failed)
        .foregroundStyle((failed ? paper.alarm : paper.ink).color)
    }
    .frame(minHeight: 38)
    .animation(Press.isStill ? nil : .spring(response: 0.26, dampingFraction: 0.6), value: done)
    .accessibilityElement(children: .combine)
    .accessibilityValue(failed ? "Failed" : done ? "Done" : "Not yet")
  }
}

/// Something to cut out: the tables as SQL, for whoever makes them by hand.
struct Coupon: View {
  let title: String
  let text: String
  let about: String
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper
  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack {
        Text(title).font(Face.ui(16, .bold))
        Spacer()
        Text("\(max(1, text.utf8.count / 1000)) KB").font(Face.ui(16, .medium))
      }
      Text(text.prefix(220) + "…").font(.system(size: 14, weight: .medium, design: .monospaced))
        .lineLimit(4)
      Note(about)
      Key("Copy it", .small) {
        UIPasteboard.general.string = text
        desk.say("Copied.")
      }
    }
    .padding(16)
    .background(paper.paper.color)
    .overlay {
      Rectangle().strokeBorder(
        paper.ink.color, style: StrokeStyle(lineWidth: 2, dash: [7, 5]))
    }
    .padding(.vertical, 12)
  }
}

@MainActor @Observable final class SetUpModel {
  enum Field: String, CaseIterable {
    case url = "supabase_url"
    case anon = "anon_key"
    case secret = "service_role_key"
    case database = "database_url"
    var label: String {
      switch self {
      case .url: "Supabase address"
      case .anon: "Publishable key (anon)"
      case .secret: "Secret key (service role)"
      case .database: "Postgres connection string"
      }
    }
    var hint: String {
      switch self {
      case .url: "https://database.example.com"
      case .anon, .secret: "From your Supabase settings"
      case .database: "postgresql://postgres:…@host:5432/postgres"
      }
    }
  }

  private(set) var step = 0
  private(set) var typed: [Field: String] = [:]
  private(set) var states: [Field: ConnectModel.State] = [:]
  private(set) var wrong: [Field: String] = [:]
  private(set) var fixed: Set<Field> = []
  private(set) var hasKeys = false
  private(set) var unreadable = false
  /// How many of the four have passed.
  private(set) var passed = 0
  private(set) var isQuiet = false
  private(set) var said = ""
  private(set) var shaken = 0
  private(set) var waits = false
  private(set) var sql: String?
  private(set) var account: Account?
  let done: @MainActor (Account) -> Void
  @ObservationIgnored private let server: Connection?
  @ObservationIgnored private var busy = false

  init(
    address: Address?, transport: any Transport = Network(),
    done: @escaping @MainActor (Account) -> Void
  ) {
    server = address.map { Connection(address: $0, token: nil, transport: transport) }
    self.done = done
  }

  var checks: [String] {
    [
      "Reached it", "Both keys work",
      isQuiet ? "No live updates; Feed asks instead" : "Live updates are on", "Tables are ready",
    ]
  }

  private struct Setup: Decodable {
    let stage: String
    let unreadable: Bool?
    let from_env: [String: JSON]?
  }
  func begin() async {
    guard let server, step == 0, typed.isEmpty else { return }
    guard let state = try? await server.read("setup/state", as: Setup.self) else { return }
    unreadable = state.unreadable ?? false
    fixed = Set(
      Field.allCases.filter { field in
        switch state.from_env?[field.rawValue] {
        case .none, .some(.null), .some(.bool(false)): false
        default: true
        }
      })
    hasKeys = state.stage == "database"
    if hasKeys { passed = 3 }
    if state.stage == "passcode" { step = 1 }
  }

  func type(_ text: String, in field: Field) {
    guard typed[field] != text else { return }
    typed[field] = text
    states[field] = .open
    wrong[field] = nil
    said = ""
    passed = 0
  }

  private struct FieldCheck: Decodable {
    let ok: Bool
    let message: String?
  }
  /// What is wrong with it, as it is left.
  func look(at field: Field) {
    guard let server, let text = typed[field], !text.isEmpty, (states[field] ?? .open) == .open
    else { return }
    states[field] = .asks
    Task {
      var asked = values
      asked["field"] = field.rawValue
      let answer = try? await server.act("POST", "setup/check", sending: asked, as: FieldCheck.self)
      guard typed[field] == text else { return }
      guard let answer else {
        states[field] = .open
        return
      }
      states[field] = answer.ok ? .right : .wrong
      wrong[field] = answer.ok ? nil : answer.message
    }
  }
  private var values: [String: String] {
    Dictionary(
      uniqueKeysWithValues: typed.compactMap { field, text in
        let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return clean.isEmpty ? nil : (field.rawValue, clean)
      })
  }

  private struct Checked: Decodable {
    struct One: Decodable {
      let id: String
      let ok: Bool
      let message: String?
    }
    let ok: Bool
    let checks: [One]
  }
  private struct Made: Decodable {
    let ok: Bool
    let method: String?
    let message: String?
  }
  func connect() async {
    guard let server, !busy else { return }
    busy = true
    said = ""
    let sign = Task {
      try? await Task.sleep(for: .milliseconds(120))
      if !Task.isCancelled { waits = true }
    }
    defer {
      sign.cancel()
      waits = false
      busy = false
    }
    do throws(Trouble) {
      if !hasKeys {
        let missing = [Field.url, .anon, .secret].contains {
          !fixed.contains($0) && (typed[$0] ?? "").trimmingCharacters(in: .whitespaces).isEmpty
        }
        guard !missing else { return fail("All three are needed.") }
        passed = 0
        isQuiet = false
        let answer = try await server.act(
          "POST", "setup/connect", sending: values, as: Checked.self)
        func fine(_ id: String) -> Bool { answer.checks.contains { $0.id == id && $0.ok } }
        if fine("url") { await stamp(1) }
        guard answer.ok else {
          let message = answer.checks.first { !$0.ok && $0.id != "live" }?.message ?? ""
          return fail(wrong.values.contains(message) ? "" : message)
        }
        await stamp(2)
        isQuiet = !fine("live")
        await stamp(3)
        hasKeys = true
      }
      let made = try await server.act(
        "POST", "setup/migrate", sending: [String: String](), as: Made.self)
      guard made.ok else {
        guard made.method == "manual" else { return fail(made.message ?? "") }
        if let text = try await server.read("setup/sql", etag: nil)?.body {
          sql = String(decoding: text, as: UTF8.self)
        }
        return fail("")
      }
      await stamp(4)
      try? await Task.sleep(for: .milliseconds(480))
      step = 1
    } catch { fail(Self.words(error)) }
  }
  private func stamp(_ count: Int) async {
    passed = count
    Haptics.shared.play(.thud)
    Sounds.shared.play(.stamp)
    try? await Task.sleep(for: .milliseconds(140))
  }
  private func fail(_ text: String) {
    said = text
    shaken += 1
    Haptics.shared.play(.error)
    Sounds.shared.play(.no)
  }
  private static func words(_ trouble: Trouble) -> String {
    switch trouble {
    case .refused(let no) where !no.message.isEmpty: no.message
    case .wait(_, let no) where !no.message.isEmpty: no.message
    case .noSignal: "No signal. Try it again when there is."
    default: "Your server cannot be reached."
    }
  }

  private struct Session: Decodable { let access_token: String }
  private struct NewToken: Decodable { let token: String }
  private struct Passcode: Encodable {
    let passcode: String
    var confirm: String?
    var device: [String: String]?
  }
  private var isChosen = false

  /// The passcode is set, and with it this iPhone makes its token once. The passcode is then forgotten. Nil when all of
  /// it went well, else what to say.
  func choose(_ passcode: String) async -> String? {
    guard let server, !busy else { return nil }
    busy = true
    waits = true
    defer {
      busy = false
      waits = false
    }
    do throws(Trouble) {
      if !isChosen {
        try await server.act(
          "POST", "setup/passcode", body: body(Passcode(passcode: passcode, confirm: passcode)))
        isChosen = true
      }
      let session = try await server.act(
        "POST", "auth/passcode",
        sending: Passcode(passcode: passcode, device: ["name": "This iPhone", "kind": "client"]),
        as: Session.self)
      let signedIn = Connection(
        address: server.address, token: session.access_token, transport: server.transport)
      let made = try await signedIn.act(
        "POST", "tokens", sending: ["name": "This iPhone"], as: NewToken.self)
      account = Account(address: server.address, token: made.token)
      _ = try? await signedIn.act("POST", "auth/signout", body: Data("{}".utf8))
      step = 2
      return nil
    } catch { return Self.words(error) }
  }
  private func body(_ value: some Encodable) -> Data? { try? JSONEncoder().encode(value) }

  #if STEPS
    /// A moment of it, for its pictures.
    func pretend(
      step: Int = 0, typed: [Field: String] = [:], states: [Field: ConnectModel.State] = [:],
      wrong: [Field: String] = [:], passed: Int = 0, sql: String? = nil
    ) {
      self.step = step
      self.typed = typed
      self.states = states
      self.wrong = wrong
      self.passed = passed
      self.sql = sql
    }
  #endif
}
