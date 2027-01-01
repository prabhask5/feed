import Core
import Standards
import SwiftUI
import Wire

/// Where is your Feed? Two fields, and the press that threads itself as they are right: paper with the address, ink
/// with the token.
struct ConnectPage: View {
  let desk: Desk
  @State private var model: ConnectModel
  @FocusState private var writes: ConnectModel.Field?
  @Environment(\.paper) private var paper

  init(desk: Desk, model: ConnectModel? = nil) {
    self.desk = desk
    _model = State(initialValue: model ?? desk.connect)
  }

  var body: some View {
    GeometryReader { room in
      ZStack(alignment: .bottom) {
        PressPicture(
          thread: model.thread, runs: model.token == .right, share: nil, paper: paper
        )
        .frame(height: 560)
        .mask(
          LinearGradient(
            stops: [.init(color: .black, location: 0.78), .init(color: .clear, location: 1)],
            startPoint: .top, endPoint: .bottom)
        )
        .frame(maxHeight: .infinity, alignment: .top)
        .accessibilityHidden(true)
        .onTapGesture { writes = nil }
        ScrollView {
          card
            .padding(12)
            .frame(minHeight: room.size.height - desk.keyboard, alignment: .bottom)
        }
        .scrollIndicators(.hidden)
        .scrollBounceBehavior(.basedOnSize)
        .scrollDismissesKeyboard(.interactively)
        .padding(.bottom, desk.keyboard)
        if desk.journal.account != nil {
          // (a token that was stopped: what is on the phone can go on being read)
          RoundKey(.back, "Back") { desk.readsOn() }
            .padding(.leading, Measure.glass).padding(.top, Measure.keys)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
      }
    }
    .background(paper.paper.color)
    .foregroundStyle(paper.ink.color)
    .ignoresSafeArea()
    .fullScreenCover(isPresented: $model.setsUp) {
      SetUpPage(
        desk: desk, model: model.setUp { made($0) }
      )
      .environment(desk).environment(\.paper, paper)
    }
  }

  private var card: some View {
    VStack(alignment: .leading, spacing: 12) {
      Title("Where is your Feed?", size: 34).padding(.leading, 6).padding(.bottom, -8)
      EntryField(
        "Address", "feed.example.com", text: $model.addressText, state: model.address,
        said: model.addressSaid
      ) { model.look() }
      .focused($writes, equals: .address)
      .textContentType(.URL).keyboardType(.URL)
      .submitLabel(.next)
      .onSubmit { model.look() }
      if model.isNew {
        Key("Set it up here", .main) {
          writes = nil
          model.setsUp = true
        }
      } else {
        EntryField(
          "Token", "From its Settings, API tokens", text: $model.tokenText, state: model.token,
          said: model.tokenSaid, secret: true
        ) { model.connect(desk) }
        .focused($writes, equals: .token)
        .submitLabel(.go)
        .onSubmit { model.connect(desk) }
        .opacity(model.address == .right ? 1 : 0.6)
        if model.leaves != nil {
          Key("Let them go, and connect", .red) { model.connect(desk, leaving: true) }
        }
      }
    }
    .padding(EdgeInsets(top: 26, leading: 20, bottom: 22, trailing: 20))
    .glassEffect(.regular, in: .rect(cornerRadius: 48))
    .onChange(of: writes) { was, now in
      // (also where the address was there already, as after a token was stopped)
      if was == .address && now != .address || now == .token { model.look() }
      if was == .token, now == nil, model.token == .open { model.connect(desk) }
    }
    .onChange(of: model.address) { _, state in
      if state == .right {
        Sounds.shared.play(.roller)
        Haptics.shared.play(.success)
        if writes != nil { writes = .token }
      }
    }
  }

  /// A new Feed is set up, and this iPhone has its token.
  private func made(_ account: Account) {
    model.setsUp = false
    model.tokenText = account.token
    model.addressText = account.address.name
    model.connect(desk, at: account.address)
  }
}

@MainActor @Observable final class ConnectModel {
  enum Field: Hashable { case address, token }
  enum State: Equatable { case open, asks, right, wrong }

  var addressText = "" { didSet { if addressText != oldValue, !isTidying { changed() } } }
  var tokenText = "" {
    didSet {
      if tokenText != oldValue, token != .asks {
        token = .open
        tokenSaid = ""
        leaves = nil
      }
    }
  }
  private(set) var address = State.open
  private(set) var token = State.open
  private(set) var addressSaid = ""
  private(set) var tokenSaid = ""
  /// It answers, and nobody has set it up yet.
  private(set) var isNew = false
  var setsUp = false
  private(set) var found: (address: Address, facts: ServerFacts)?
  /// What was typed is written as the address it is: nobody has to look at it again.
  @ObservationIgnored private var isTidying = false
  @ObservationIgnored private var asking: Task<Void, Never>?
  /// What is on the phone is of another journal: so many changes wait for that one.
  private(set) var leaves: Int?
  /// The token was given before the address had its answer: it is tried as soon as that is right.
  @ObservationIgnored private var goesOn: Desk?
  @ObservationIgnored private let journal: Journal

  init(_ journal: Journal) {
    self.journal = journal
    if let address = journal.account?.address { addressText = address.name }
  }

  /// .08 empty, .46 the paper is in, 1 inked.
  var thread: Double { token == .right ? 1 : address == .right ? 0.46 : 0.08 }

  private func changed() {
    asking?.cancel()
    goesOn = nil
    leaves = nil
    address = .open
    addressSaid = ""
    isNew = false
    found = nil
  }

  /// Is a Feed there? Asked as the field is left, and again each time one goes on from it. With no signal it is asked
  /// again by itself.
  func look() {
    guard address == .open || address == .wrong,
      !addressText.trimmingCharacters(in: .whitespaces).isEmpty
    else {
      return
    }
    let at: Address
    do throws(Address.Wrong) { at = try Address(typed: addressText) } catch {
      return wrong(
        error == .notSafe
          ? "It has to begin with https." : "Nothing answers there. Look at the address once more.")
    }
    asking?.cancel()
    address = .asks
    asking = Task {
      while !Task.isCancelled {
        do throws(NotThisOne) {
          let facts = try await journal.look(at: at)
          guard !Task.isCancelled else { return }
          found = (at, facts)
          isTidying = true
          addressText = at.name
          isTidying = false
          address = .right
          addressSaid = ""
          if let desk = goesOn {
            goesOn = nil
            connect(desk)
          }
          return
        } catch {
          guard !Task.isCancelled else { return }
          switch error {
          case .trouble(.noSignal):
            addressSaid = "No signal. It is tried again as soon as there is."
            address = .wrong
            try? await Task.sleep(for: .seconds(2))
            continue
          case .gate: wrong("A sign-in page stands before it. /api has to be open.")
          case .another: wrong("Something answers, and it is not a Feed.")
          case .notSetUp:
            found = (at, ServerFacts())
            isNew = true
            wrong("This Feed is new, and has not been set up yet.")
          case .tooNew: wrong("It is newer than this app. Get the app’s new edition first.")
          case .nothing: wrong("Something answers, and it is not a Feed.")
          case .trouble: wrong("Nothing answers there. Look at the address once more.")
          }
          return
        }
      }
    }
  }
  private func wrong(_ text: String) {
    goesOn = nil
    address = .wrong
    addressSaid = text
    Haptics.shared.play(.error)
    Sounds.shared.play(.no)
    AccessibilityNotification.Announcement(text).post()
  }

  /// The first page of thoughts is the answer to whether the token is right.
  /// `leaving`: what waits for another journal may go. Nothing but its own key says so.
  func connect(_ desk: Desk, at known: Address? = nil, leaving: Bool = false) {
    guard token == .open || token == .wrong, !tokenText.isEmpty else { return }
    guard let address = known ?? found?.address else {
      goesOn = desk
      return look()
    }
    guard let typed = Account.token(typed: tokenText, begins: "fd_") else {
      return refuse("This is not a token of Feed’s. It begins with fd_.")
    }
    token = .asks
    Task {
      do throws(Journal.NotConnected) {
        try await journal.connect(Account(address: address, token: typed), leaving: leaving)
        leaves = nil
        token = .right
        self.address = .right
        addressSaid = ""
        Haptics.shared.play(.success)
        Sounds.shared.play(.press)
        // (the press has its ink, and runs)
        if !Press.isStill { try? await Task.sleep(for: .milliseconds(1100)) }
        desk.connected()
      } catch {
        switch error {
        case .trouble(.signedOut):
          refuse("This token is not known. It may have been stopped.")
        case .trouble(.noSignal): refuse("No signal. Try it again when there is.")
        case .trouble: refuse("Your server isn’t answering. Try it again.")
        case .another(let waiting):
          leaves = waiting
          refuse(
            waiting == 1
              ? "This is another Feed than before. One thing has not been sent to the old one."
              : "This is another Feed than before. \(Words.number(waiting)) things have not been sent to the old one."
          )
        case .notKept: refuse("This iPhone has no room left to keep it.")
        }
      }
    }
  }
  /// Nothing that was typed stays.
  func forget() {
    asking?.cancel()
    tokenText = ""
    token = .open
    tokenSaid = ""
    leaves = nil
    addressText = journal.account?.address.name ?? ""
    changed()
  }
  private func refuse(_ text: String) {
    token = .wrong
    tokenSaid = text
    Haptics.shared.play(.error)
    Sounds.shared.play(.no)
    AccessibilityNotification.Announcement(text).post()
  }

  func setUp(_ done: @escaping @MainActor (Account) -> Void) -> SetUpModel {
    let it = SetUpModel(address: found?.address, done: done)
    #if STEPS
      if let beginsAt { it.pretend(step: beginsAt) }
    #endif
    return it
  }

  #if STEPS
    var beginsAt: Int?
    /// A moment of it, for its pictures.
    func pretend(
      _ address: State, _ said: String = "", isNew: Bool = false, token: State = .open,
      _ tokenSaid: String = ""
    ) {
      self.address = address
      addressSaid = said
      self.isNew = isNew
      self.token = token
      self.tokenSaid = tokenSaid
    }
  #endif
}

/// A label, a field with what pastes into it or a tick, and what is wrong under it.
struct EntryField: View {
  let label: String
  let hint: String
  @Binding var text: String
  let state: ConnectModel.State
  let said: String
  let secret: Bool
  let fixed: Bool
  let pasted: @MainActor () -> Void
  @FocusState private var writes: Bool
  @Environment(\.paper) private var paper
  init(
    _ label: String, _ hint: String, text: Binding<String>, state: ConnectModel.State = .open,
    said: String = "", secret: Bool = false, fixed: Bool = false,
    pasted: @escaping @MainActor () -> Void = {}
  ) {
    self.label = label
    self.hint = hint
    _text = text
    self.state = state
    self.said = said
    self.secret = secret
    self.fixed = fixed
    self.pasted = pasted
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(label).font(Face.ui(15, .bold)).padding(.leading, 6).accessibilityHidden(true)
      HStack(spacing: 6) {
        Group {
          if fixed {
            Text("Set by the server").foregroundStyle(paper.soft.color)
              .frame(maxWidth: .infinity, alignment: .leading)
          } else if secret {
            // (Feed's letters have no dot to hide behind)
            SecureField(label, text: $text, prompt: prompt).font(.system(size: 16.5))
          } else {
            TextField(label, text: $text, prompt: prompt)
          }
        }
        .font(Face.ui(16.5, .medium)).tint(paper.spot.color)
        .autocorrectionDisabled().textInputAutocapitalization(.never)
        .focused($writes)
        .accessibilityLabel(label)
        .accessibilityHint(said)
        if state == .right || fixed {
          Glyph(.check).foregroundStyle(paper.spot.color).padding(.trailing, 12)
            .transition(.scale(scale: 0.3).combined(with: .opacity))
        } else if text.isEmpty {
          PasteButton(payloadType: String.self) { all in
            Task { @MainActor in
              guard let first = all.first else { return }
              text = first.trimmingCharacters(in: .whitespacesAndNewlines)
              pasted()
            }
          }
          .labelStyle(.titleOnly)
          .buttonBorderShape(.capsule)
          // (iOS writes on it in white: by night the ink of the day's paper, which is dark enough)
          .tint(Paper(weekday: paper.weekday, night: false).spot.color)
        }
      }
      .padding(.leading, 18).padding(.trailing, 6)
      .frame(minHeight: 54)
      .background(paper.paper.color.opacity(0.72), in: .capsule)
      .waits(state == .asks)
      .overlay {
        Capsule().strokeBorder(
          writes ? paper.spot.color : paper.ink.color.opacity(0.26), lineWidth: writes ? 2.5 : 1.5)
      }
      if !said.isEmpty {
        Text(said).font(Face.ui(14)).foregroundStyle(paper.alarm.color)
          .fixedSize(horizontal: false, vertical: true)
          .padding(.leading, 18)
          .accessibilityIdentifier("\(label.lowercased())-said")
      }
    }
    .animation(Press.isStill ? nil : .spring(response: 0.3, dampingFraction: 0.75), value: state)
  }
  private var prompt: Text { Text(hint).foregroundStyle(paper.soft.color) }
}

/// The first papers come in: the press runs, and they fall onto the pile. One can write at once.
struct FirstPapers: View {
  let desk: Desk
  @State private var knob = CGRect(x: 292, y: 318, width: 92, height: 40)
  @Environment(\.paper) private var paper

  var body: some View {
    let bringing = desk.journal.bringing
    let here = bringing?.here ?? desk.journal.book.count
    let share = bringing?.of.map { $0 > 0 ? min(1, Double(here) / Double($0)) : 1 }
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        PressPicture(thread: 1, runs: true, share: share ?? 0, paper: paper)
          .frame(height: 480)
          .mask(
            LinearGradient(
              stops: [.init(color: .black, location: 0.84), .init(color: .clear, location: 1)],
              startPoint: .top, endPoint: .bottom)
          )
          .accessibilityHidden(true)
        VStack(alignment: .leading, spacing: 0) {
          Group {
            if let of = bringing?.of {
              Text("\(Words.figures(here)) of \(Words.figures(max(of, here)))")
            } else {
              Text(Words.figures(here))
            }
          }
          .font(Face.head(46)).contentTransition(.numericText(value: Double(here)))
          .lineLimit(1).minimumScaleFactor(0.5)
          .animation(Press.isStill ? nil : .smooth(duration: 0.3), value: here)
          .accessibilityIdentifier("brought")
          GeometryReader { room in
            paper.dent.color
            paper.spot.color.frame(width: room.size.width * (share ?? 0))
              .animation(Press.isStill ? nil : .smooth(duration: 0.3), value: share)
          }
          .frame(height: 4).padding(.vertical, 12)
          .accessibilityHidden(true)
          Text(
            bringing?.month.map { "Printing \(Words.months[$0.month - 1]) \(String($0.year))" }
              ?? "Printing"
          )
          .font(Face.ui(15, .medium)).foregroundStyle(paper.soft.color)
          Says("You can write already. The rest comes in behind you.").padding(.top, 22)
          Key("Write", .main, sign: .pen) { desk.writesAlready() }
            .accessibilityIdentifier("write-already")
        }
        .padding(.horizontal, Measure.margin)
        .padding(.bottom, 40)
      }
    }
    .scrollIndicators(.hidden)
    .scrollBounceBehavior(.basedOnSize)
    .foregroundStyle(paper.ink.color)
    .background(paper.paper.color)
    .ignoresSafeArea()
    .onChange(of: desk.journal.isWhole, initial: true) { _, done in if done { desk.cameIn() } }
  }
}
