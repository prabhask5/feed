import SwiftUI

/// What arrives comes out of the Dynamic Island, and what has to be answered goes back into it after eight seconds.
/// While a thought is printed it is the slot of the press. An iPhone without one lets it come from under its edge.
@MainActor @Observable final class Island {
  struct Word: Identifiable {
    let key: String
    let text: String
    let about: String?
    let verb: String?
    /// False: it came to nothing. The word stays, and shakes its head.
    let run: (@MainActor () async -> Bool)?
    var id: String { key }
  }
  enum Face { case none, looks, knew }

  private(set) var word: Word?
  /// Open, or a small sign that can be pressed.
  private(set) var isOpen = false
  private(set) var waits = false
  private(set) var shaken = 0
  /// How many thoughts are kept while there is no way to the server. Nil when there is one.
  var kept: Int?
  /// Face ID looks, or knew whoever it was.
  var face = Face.none

  @ObservationIgnored private var line: [Word] = []
  @ObservationIgnored private var timer: Task<Void, Never>?
  @ObservationIgnored private var asks = false

  /// What wants an answer comes before how things are. The same thing again takes the place of the one before.
  func say(
    _ key: String, _ text: String, _ about: String? = nil, _ verb: String? = nil,
    run: (@MainActor () async -> Bool)? = nil
  ) {
    let new = Word(key: key, text: text, about: about, verb: verb, run: run)
    line.removeAll { $0.key == key }
    guard let word, word.key != key else { return show(new) }
    if asks || (word.run != nil && new.run == nil && isOpen) { return line.append(new) }
    if word.run != nil { line.insert(word, at: 0) }
    show(new)
  }
  /// It is over by itself.
  func take(back key: String) {
    line.removeAll { $0.key == key }
    if word?.key == key { next() }
  }

  /// Its key. It waits where it was pressed, and takes no second press.
  func press() {
    guard let word, let run = word.run, !asks else { return }
    asks = true
    timer?.cancel()
    Task {
      let sign = Task {
        try? await Task.sleep(for: .milliseconds(120))
        if !Task.isCancelled { waits = true }
      }
      let fine = await run()
      sign.cancel()
      waits = false
      asks = false
      if fine {
        if self.word?.key == word.key { next() }
      } else {
        shaken += 1
        Haptics.shared.play(.error)
        rest()
      }
    }
  }
  /// The small sign, pressed. With nothing to say but that there is no signal it says that again.
  func open() {
    if word == nil { return say("signal", "No signal.", "Your thoughts are kept here.") }
    isOpen = true
    rest()
  }
  /// Pushed back up.
  func putAway() {
    guard !asks else { return }
    timer?.cancel()
    if word?.run == nil { next() } else { isOpen = false }
  }

  private func show(_ word: Word) {
    self.word = word
    isOpen = true
    rest()
  }
  private func rest() {
    timer?.cancel()
    let wantsAnswer = word?.run != nil
    timer = Task {
      try? await Task.sleep(for: .seconds(wantsAnswer ? 8 : 4))
      guard !Task.isCancelled else { return }
      if wantsAnswer { isOpen = false } else { next() }
    }
  }
  private func next() {
    timer?.cancel()
    isOpen = false
    word = nil
    guard !line.isEmpty else { return }
    timer = Task {
      // (it shuts before it opens with the next)
      try? await Task.sleep(for: .milliseconds(460))
      if !Task.isCancelled, word == nil, !line.isEmpty { show(line.removeFirst()) }
    }
  }
}

struct IslandView: View {
  let island: Island
  /// A printed sheet passes.
  let slot: Bool
  /// The top of the safe area: under 55 the iPhone has no island.
  let top: CGFloat
  @State private var squash = CGSize(width: 1, height: 1)
  private let light = Paper(weekday: 4, night: true).spot

  private enum Form: Equatable { case shut, slot, small, open, face }
  private var form: Form {
    if island.face != .none { return .face }
    if slot { return .slot }
    if island.isOpen, island.word != nil { return .open }
    if island.word != nil || island.kept != nil { return .small }
    return .shut
  }
  private var has: Bool { top >= 55 }
  private var size: CGSize {
    switch form {
    case .shut: CGSize(width: 126, height: has ? 37 : 1)
    case .slot: CGSize(width: 262, height: 40)
    case .small: CGSize(width: 210, height: 37)
    case .open: CGSize(width: 374, height: 104)
    case .face: CGSize(width: 132, height: has ? 122 : 88)
    }
  }
  private var radius: CGFloat {
    switch form {
    case .open: 40
    case .face: 42
    default: 20
    }
  }

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: radius)
    ZStack(alignment: .bottom) {
      switch form {
      case .open:
        if let word = island.word {
          opened(word).transition(.opacity.combined(with: .offset(y: -8)))
        }
      case .small: small.transition(.opacity)
      case .face:
        Glyph(island.face == .knew ? .check : .face, 44).foregroundStyle(Hue(0x7EE0A8).color)
          .padding(.bottom, 22).transition(.opacity)
      case .slot, .shut: EmptyView()
      }
    }
    .frame(minWidth: 0, maxWidth: size.width, minHeight: size.height)
    .frame(height: form == .open ? nil : size.height)
    .foregroundStyle(.white)
    .background {
      // (black where the camera is, and glass below it)
      if form == .open {
        Color.clear.glassEffect(.regular.tint(.black.opacity(0.62)), in: shape)
        LinearGradient(
          stops: [
            .init(color: .black, location: 0), .init(color: .black, location: has ? 0.37 : 0),
            .init(color: .black.opacity(has ? 0 : 0.4), location: 0.8),
          ], startPoint: .top, endPoint: .bottom
        ).clipShape(shape)
      } else {
        shape.fill(.black)
      }
    }
    .clipShape(shape)
    .background(alignment: .bottom) {
      if form == .slot {
        Capsule().fill(light.color).frame(height: 8).padding(.horizontal, 10).offset(y: 3.5)
      }
    }
    .scaleEffect(squash)
    .contentShape(shape)
    .onTapGesture { if form == .small { island.open() } }
    .gesture(
      DragGesture(minimumDistance: 8).onEnded {
        if $0.translation.height < -10 { island.putAway() }
      }
    )
    .allowsHitTesting(form == .open || form == .small)
    .accessibilityHidden(form != .open && form != .small)
    .padding(.horizontal, 14)
    .padding(.top, has ? 14 : form == .shut ? -2 : top + 4)
    .opacity(has || form != .shut ? 1 : 0)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    .animation(Press.isStill ? nil : .spring(response: 0.46, dampingFraction: 0.68), value: form)
    .ignoresSafeArea()
    .onChange(of: slot) { was, open in if was, !open, !Press.isStill { shuts() } }
    .onChange(of: island.word?.key) {
      guard let word = island.word else { return }
      AccessibilityNotification.Announcement([word.text, word.about ?? ""].joined(separator: " "))
        .post()
    }
  }

  /// The slot snaps shut on what it took.
  private func shuts() {
    withAnimation(.easeOut(duration: 0.14)) {
      squash = CGSize(width: 1.09, height: 0.9)
    } completion: {
      withAnimation(.spring(response: 0.28, dampingFraction: 0.5)) {
        squash = CGSize(width: 1, height: 1)
      }
    }
  }

  private func opened(_ word: Island.Word) -> some View {
    HStack(spacing: 12) {
      CatHead().frame(width: 34, height: 34)
      VStack(alignment: .leading, spacing: 0) {
        Text(word.text).font(Face.ui(15, .bold)).accessibilityIdentifier("arrived")
        if let about = word.about { Text(about).font(Face.ui(13.5, .medium)).opacity(0.8) }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .fixedSize(horizontal: false, vertical: true)
      if let verb = word.verb {
        Button {
          island.press()
        } label: {
          Text(verb).font(Face.ui(15, .bold)).lineLimit(1).fixedSize()
            .padding(.horizontal, 17).frame(minHeight: 44)
            .background(.white.opacity(0.18), in: .capsule)
            .waits(island.waits)
        }
        .buttonStyle(Gives(to: 1.08))
        .shakes(island.shaken)
      }
    }
    .padding(EdgeInsets(top: has ? 44 : 14, leading: 18, bottom: 12, trailing: 12))
    .dynamicTypeSize(...DynamicTypeSize.accessibility1)
  }

  private var small: some View {
    HStack {
      if let kept = island.kept {
        ThreeDots().fill(light.color).frame(width: 20, height: 10)
        Spacer(minLength: 0)
        Text(kept > 0 ? "\(kept) kept" : "No signal").font(Face.ui(13, .bold))
      } else {
        CatHead().frame(width: 24, height: 24)
        Spacer(minLength: 0)
        Circle().fill(light.color).frame(width: 9, height: 9)
      }
    }
    .dynamicTypeSize(...DynamicTypeSize.large)
    .padding(.horizontal, 14)
    .frame(height: 37)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(
      island.word?.text ?? ((island.kept ?? 0) > 0 ? "\(island.kept ?? 0) kept" : "No signal")
    )
    .accessibilityAddTraits(.isButton)
    .accessibilityIdentifier("kept")
  }
}

/// The wire without signal: dots over a line.
nonisolated struct ThreeDots: Shape {
  func path(in rect: CGRect) -> Path {
    let u = rect.width / 20
    var path = Path()
    for x in [2.0, 10, 18] {
      path.addEllipse(
        in: CGRect(
          x: rect.minX + (x - 1.8) * u, y: rect.minY + 1.2 * u, width: 3.6 * u, height: 3.6 * u))
    }
    path.addRect(CGRect(x: rect.minX, y: rect.minY + 8 * u, width: rect.width, height: u))
    return path
  }
}

/// The cat's head: a sign of who speaks.
struct CatHead: View {
  private static let head = Path(
    drawn: "M-19-62L-21-88L-8-79C-4-81 4-81 8-79L21-88L19-62C16-46-16-46-19-62Z")
  var body: some View {
    Canvas { at, size in
      let k = size.width / 56
      at.translateBy(x: size.width / 2, y: 92 * k)
      at.scaleBy(x: k, y: k)
      at.fill(Self.head, with: .color(.white))
      for x in [-8.0, 8] {
        at.fill(
          Path(ellipseIn: CGRect(x: x - 3, y: -70, width: 6, height: 8)), with: .color(.black))
      }
    }
    .accessibilityHidden(true)
  }
}
