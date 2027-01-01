import Core
import SwiftUI
import Wire

/// What the server has and the phone does not keep: shown as it was at once, and read again.
@MainActor @Observable final class Listed<Value: Sendable> {
  private(set) var value: Value?
  private(set) var trouble: Trouble?
  private(set) var isReading = false
  init(_ value: Value? = nil, trouble: Trouble? = nil) {
    self.value = value
    self.trouble = trouble
  }
  func read(_ ask: () async throws -> Value) async {
    guard !isReading else { return }
    isReading = true
    defer { isReading = false }
    do {
      value = try await ask()
      trouble = nil
    } catch is CancellationError {
    } catch { trouble = error as? Trouble ?? .notUnderstood }
  }
  func put(_ value: Value?) { self.value = value }
}
@MainActor @Observable final class Lists {
  let devices = Listed<[SignedIn]>()
  let tokens = Listed<[Token]>()
  init() {}
}

// MARK: Devices

struct DevicesPage: View {
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper
  /// The one that is being signed out: struck through until it is gone.
  @State private var going: Set<String> = []

  var body: some View {
    let list = desk.lists.devices
    let away = list.trouble != nil
    Page(printed: true) {
      Title("Devices")
      Says("Where the web app is signed in.")
      Printed(ready: list.value != nil || away) {
        Plate {
          Row("This iPhone", "Here now, with a token") {
            Text("This one").font(Face.ui(14, .bold)).foregroundStyle(paper.spot.color)
          }
          ForEach(list.value ?? []) { device in
            Row(device.name, device.seenAt.map { "Last seen \(Words.ago($0, now: .now()))" }) {
              Key("Sign out", .small) { signOut(device) }.disabled(away)
                .accessibilityLabel("Sign out \(device.name)")
            }
            .struck(going.contains(device.id))
          }
        }
      } shape: {
        BlindRows(count: 3)
      }
      let layout = AnyLayout(HStackLayout(spacing: 10))
      layout {
        Key("Disconnect here") { desk.askToDisconnect() }
        Key("Sign out everywhere") { everywhere() }
          .disabled(away || (list.value ?? []).isEmpty)
      }
      .padding(.top, 16)
      Note(
        away
          ? "Your server knows them, and it cannot be reached just now."
          : "Tokens go on working. Stop them under API tokens.")
    }
    .task { await read() }
    .animation(Press.isStill ? nil : .smooth(duration: 0.4), value: list.value?.map(\.id))
  }

  private func read() async {
    guard let asks = desk.journal.asks else { return }
    await desk.lists.devices.read { try await asks.devices() }
  }

  private func signOut(_ device: SignedIn) {
    desk.ask("Sign out \(device.name)?", "It has to sign in again to come back.", verb: "Sign out")
    {
      Task {
        going.insert(device.id)
        let done = await desk.withPasscode(
          "To sign out a device.",
          failed: "Your server cannot be reached. Nothing was signed out."
        ) { try await desk.journal.asks?.signOut(device.id, passcode: $0) }
        guard done else {
          going.remove(device.id)
          return await read()
        }
        try? await Task.sleep(for: .milliseconds(Press.isStill ? 0 : 700))
        desk.lists.devices.put(desk.lists.devices.value?.filter { $0.id != device.id })
        going.remove(device.id)
        desk.say("\(device.name) is signed out.")
        await read()
      }
    }
  }
  private func everywhere() {
    desk.ask(
      "Sign out everywhere?",
      "Every browser is signed out. Tokens go on working, this iPhone’s too.", verb: "Sign out"
    ) {
      Task {
        let done = await desk.withPasscode(
          "To sign out everywhere.",
          failed: "Your server cannot be reached. Nothing was signed out."
        ) { try await desk.journal.asks?.signOutEverywhere(passcode: $0) }
        if done {
          desk.lists.devices.put([])
          desk.say("Signed out everywhere.")
        }
        await read()
      }
    }
  }
}

// MARK: API tokens

struct TokensPage: View {
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper
  @State private var going: Set<String> = []
  @State private var name = ""
  /// Shown once: gone when the page is left.
  @State private var made: (name: String, token: String)?
  @FocusState private var writes: Bool

  var body: some View {
    let list = desk.lists.tokens
    let away = list.trouble != nil
    Page(printed: true) {
      Title("API tokens")
      Says(
        "For an iPhone app, a Shortcut or a script. Whoever has one can read and write everything here."
      )
      if let made { new(made.name, made.token) }
      Printed(ready: list.value != nil || away) {
        if let all = list.value, !all.isEmpty {
          Plate {
            ForEach(all) { token in
              Row(token.isMine ? "This iPhone" : token.name, used(token)) {
                Key("Stop it", .small) { stop(token) }.disabled(away)
                  .accessibilityLabel("Stop \(token.name)")
              }
              .struck(going.contains(token.id))
            }
          }
        }
      } shape: {
        BlindRows(count: 3)
      }
      if away {
        Note("Tokens are kept on your server, and it cannot be reached just now.")
      }
      Heading("What is the new one for?")
      GlassField("A Shortcut", text: $name, inUse: writes)
        .focused($writes)
        .submitLabel(.done)
      Key("Make a token", .main) { make() }.disabled(away).padding(.top, 14)
    }
    .task { await read() }
    .animation(Press.isStill ? nil : .smooth(duration: 0.4), value: list.value?.map(\.id))
  }

  private func new(_ name: String, _ token: String) -> some View {
    Plate {
      VStack(alignment: .leading, spacing: 2) {
        Text("For \(name)").font(Face.ui(17, .bold))
        Text("The token is shown only now.").font(Face.ui(14, .medium))
          .foregroundStyle(paper.soft.color)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.vertical, 12)
      Copies("Address", desk.journal.account?.address.origin.absoluteString ?? "")
      Copies("Token", token, secret: true)
    }
  }
  private func used(_ token: Token) -> String {
    let hint = token.hint.isEmpty ? "" : "\(token.hint)…, "
    if token.isMine { return hint + "used now" }
    guard let last = token.usedAt else { return hint + "never used" }
    return hint + "used \(Words.ago(last, now: .now()))"
  }
  private func read() async {
    guard let asks = desk.journal.asks else { return }
    await desk.lists.tokens.read { try await asks.tokens() }
  }

  private func make() {
    writes = false
    let asked = name.trimmingCharacters(in: .whitespacesAndNewlines)
    let called = asked.isEmpty ? "A Shortcut" : asked
    Task {
      var token = ""
      let done = await desk.withPasscode(
        "To make a token.", failed: "The token could not be made."
      ) { token = try await desk.journal.asks?.makeToken(called, passcode: $0).whole ?? "" }
      if done {
        name = ""
        made = (called, token)
      }
      await read()
    }
  }
  private func stop(_ token: Token) {
    desk.ask(
      token.isMine ? "Stop this iPhone’s token?" : "Stop “\(token.name)”?",
      token.isMine
        ? "This iPhone uses it. It would ask for another one."
        : "Whatever uses it is shut out at once.", verb: "Stop it"
    ) {
      Task {
        going.insert(token.id)
        let done = await desk.withPasscode(
          "To stop a token.", failed: "The token could not be stopped."
        ) { try await desk.journal.asks?.stop(token.id, passcode: $0) }
        guard done else {
          going.remove(token.id)
          return await read()
        }
        try? await Task.sleep(for: .milliseconds(Press.isStill ? 0 : 700))
        desk.lists.tokens.put(desk.lists.tokens.value?.filter { $0.id != token.id })
        going.remove(token.id)
        desk.say("“\(token.name)” is stopped.")
        await read()
      }
    }
  }
}

/// A line in even letters with a key that copies it. A token leaves the clipboard after ten minutes, and never goes to
/// another device.
struct Copies: View {
  let name: String
  let text: String
  let secret: Bool
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper
  init(_ name: String, _ text: String, secret: Bool = false) {
    self.name = name
    self.text = text
    self.secret = secret
  }
  var body: some View {
    HStack(spacing: 12) {
      VStack(alignment: .leading, spacing: 1) {
        Text(name).font(Face.ui(14, .medium)).foregroundStyle(paper.soft.color)
        Text(text).font(.system(size: 14, weight: .medium, design: .monospaced)).lineLimit(2)
          .truncationMode(.middle)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      RoundKey(.copy, "Copy: \(name)") {
        if secret {
          UIPasteboard.general.setItems(
            [["public.utf8-plain-text": text]],
            options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(600)])
        } else {
          UIPasteboard.general.string = text
        }
        desk.say("Copied.")
      }
    }
    .padding(.vertical, 8)
  }
}

// MARK: The web app's passcode

struct WebPasscode: View {
  @Environment(Desk.self) private var desk
  @Environment(\.openURL) private var openURL
  /// Read with the passcode, and gone when the page is left.
  @State private var keys: [Passkey]?
  @State private var going: Set<String> = []

  var body: some View {
    Page(printed: true) {
      Title("Passcode")
      Says("It opens the web app, on every device. This iPhone has its own, under Lock.")
      Plate {
        RowKey("Change it", "6 to 12 digits. It asks for the one you have first") {
          guard desk.journal.takesProof else {
            return desk.say(
              "Your server has to be updated for this.", "The web app can do it now.", seconds: 6)
          }
          desk.go(.settings(.newWebPasscode))
        }
        RowChoice(
          "Ask for it", "When you come back to the web app after", Self.times,
          chosen: desk.journal.preferences.locksAfter
        ) { desk.journal.set(.locksAfter($0)) }
      }
      Heading("Passkeys")
      if let keys {
        if keys.isEmpty {
          Note("None so far.")
        } else {
          Plate {
            ForEach(keys) { key in
              Row(key.name, about(key)) {
                Key("Remove", .small) { remove(key) }.accessibilityLabel("Remove \(key.name)")
              }
              .struck(going.contains(key.id))
            }
          }
        }
      } else {
        Key("Show them") {
          Task {
            var found: [Passkey] = []
            let seen = await desk.withPasscode("To see the passkeys.") {
              found = try await desk.journal.asks?.passkeys(passcode: $0) ?? []
            }
            if seen { keys = found }
          }
        }
      }
      Key("Add one in the web app") {
        if let at = desk.journal.account?.address.origin {
          openURL(at.appending(path: "settings/passcode"))
        }
      }
      .padding(.top, 14)
      .accessibilityHint("Opens the web app in Safari.")
      Note(
        "A passkey belongs to the web address, so it is made there. It is optional: the passcode always works too."
      )
      Note("Forgotten your passcode? Start the container once with `RESET_PASSCODE=1`.")
    }
    .animation(Press.isStill ? nil : .smooth(duration: 0.4), value: keys?.map(\.id))
  }

  static let times: [(Int?, String)] = [
    (0, "At once"), (60, "A minute"), (300, "Five minutes"), (3600, "An hour"), (nil, "Never"),
  ]
  private func about(_ key: Passkey) -> String {
    let added = key.madeAt.map { "Added \(day($0))" } ?? "Added"
    guard let used = key.usedAt else { return added + ", not used yet" }
    return added + ", used \(day(used))"
  }
  private func day(_ moment: Moment) -> String {
    Words.near(.of(moment, in: TimeZone.current.identifier), today: desk.today)
  }
  private func remove(_ key: Passkey) {
    desk.ask(
      "Remove this passkey?", "It no longer opens the web app. Your passcode does.",
      verb: "Remove it"
    ) {
      Task {
        going.insert(key.id)
        let done = await desk.withPasscode("To remove a passkey.") {
          try await desk.journal.asks?.remove(passkey: key.id, passcode: $0)
        }
        guard done else {
          going.remove(key.id)
          return
        }
        try? await Task.sleep(for: .milliseconds(Press.isStill ? 0 : 700))
        keys?.removeAll { $0.id == key.id }
        desk.say("The passkey is removed.")
      }
    }
  }
}

/// The one there is, a new one, once more; and then one request. Nobody is signed out.
struct NewWebPasscode: View {
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper
  private enum Step { case now, new, again }
  @State private var step = Step.now
  @State private var now = ""
  @State private var first = ""
  @State private var code = ""
  @State private var digits = 6
  @State private var said = ""
  @State private var shaken = 0
  @State private var rests: Date?
  @FocusState private var writes: Bool

  var body: some View {
    let server = desk.journal.server
    let waits = desk.presses.shows("web-passcode")
    Page {
      VStack(spacing: 0) {
        Title(
          step == .now ? "The web app’s, now" : step == .new ? "A new one" : "Once more", size: 34
        )
        .padding(.bottom, -6)
        if step == .now, server.passcodeIsWords {
          VStack(spacing: 14) {
            SecureField("", text: $code)
              .autocorrectionDisabled().textInputAutocapitalization(.never)
              .font(.system(size: 17)).focused($writes)
              .padding(.horizontal, 16).frame(minHeight: 50).glassy(in: .capsule)
              .shakes(shaken)
              .onAppear { writes = true }
              .onSubmit { full(code) }
              .accessibilityLabel("The web app’s passcode")
            Text(said).font(Face.ui(15)).foregroundStyle(paper.soft.color).frame(minHeight: 22)
            Key("Go on", .main) { full(code) }.disabled(code.isEmpty || rests != nil)
          }
          .padding(.horizontal, Measure.margin).padding(.top, 20)
        } else {
          CodeEntry(
            code: $code, of: step == .now ? server.passcodeLength : digits,
            said: !said.isEmpty
              ? said
              : step == .now
                ? "" : step == .new ? "Six digits, or more" : "So that it is the one you meant",
            shaken: shaken, rests: rests != nil, waits: waits,
            longer: step == .new && digits < Lock.longest ? { digits += 1 } : nil
          ) { full($0) }
        }
      }
      .frame(maxWidth: .infinity)
      .padding(.horizontal, -Measure.margin)
    }
    .task(id: rests) {
      while let rests, rests > Date(), !Task.isCancelled {
        said = "Too many tries. Again in \(Lock.spoken(rests.timeIntervalSinceNow))."
        try? await Task.sleep(for: .seconds(1))
      }
      if rests != nil, !Task.isCancelled {
        rests = nil
        said = ""
      }
    }
  }

  private func full(_ typed: String) {
    guard !typed.isEmpty, !desk.presses.isBusy("web-passcode") else { return }
    switch step {
    case .now:
      now = typed
      next(.new)
    case .new:
      first = typed
      next(.again)
    case .again:
      guard typed == first else {
        return wrong("That was another one. From the start.", .new)
      }
      desk.presses.press("web-passcode") {
        do {
          try await desk.journal.asks?.change(passcode: now, to: typed)
          now = ""
          first = ""
          code = ""
          Haptics.shared.play(.success)
          desk.back()
          desk.say("The passcode is changed.")
        } catch {
          switch error as? Trouble {
          case .refused(let no) where no.code == "wrong_passcode": wrong("Not that one.", .now)
          case .refused(let no) where !no.message.isEmpty: wrong(no.message, .new)
          case .wait(let seconds, _):
            wrong("", .now)
            rests = Date().addingTimeInterval(seconds)
          default: wrong("Your server cannot be reached.", .again)
          }
        }
      }
    }
  }
  private func next(_ to: Step) {
    said = ""
    code = ""
    step = to
  }
  private func wrong(_ text: String, _ to: Step) {
    Haptics.shared.play(.error)
    Sounds.shared.play(.no)
    shaken += 1
    next(to)
    said = text
  }
}
