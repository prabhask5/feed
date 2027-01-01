import SwiftUI

/// What lies on a page of Feed: its signs, its lines of text, rows on plates of glass, and keys.

// MARK: Signs

/// The signs of the board, drawn in a box of 24 with a line of 1.8 and round ends.
nonisolated enum Sign: String, CaseIterable, Sendable {
  case paper, stack, grid, pen, back, more, set, find, cross, bin, copy, lead, clock, ok, on, mic, face, wire
  case globe

  fileprivate var lines: String {
    switch self {
    case .paper: "M5 5h11v14H7a2 2 0 0 1-2-2zM16 9h3v8a2 2 0 0 1-2 2M8 9h5M8 12.5h5M8 16h3"
    case .stack: "M8 4h11v13H8zM5 7v13h11M11 8h5M11 11.5h5"
    case .grid: "M4.5 4.5h15v15h-15zM9.5 4.5v15M14.5 4.5v15M4.5 9.5h15M4.5 14.5h15"
    case .pen: "M4 20l1-4L16.5 4.5l3 3L8 19zM14 7l3 3"
    case .back: "M14.5 5l-7 7 7 7"
    case .more: "M6 12h.01M12 12h.01M18 12h.01"
    case .set:
      "M4 8h9M17 8h3M4 16h3M11 16h9M15 5.8a2.2 2.2 0 1 0 .01 0M9 13.8a2.2 2.2 0 1 0 .01 0"
    case .find: "M10.5 4.5a6 6 0 1 0 .01 0M15 15l5 5"
    case .cross: "M6 6l12 12M18 6L6 18"
    case .bin: "M5 7h14M9 7V4.5h6V7M7 7l1 12.5h8L17 7"
    case .copy: "M10.5 8h9.5v12h-9.5zM16 5V4H4v12h3"
    case .lead: "M12 19V6M6 11.5L12 5.5l6 6M5 3h14"
    case .clock: "M12 4a8 8 0 1 0 .01 0M12 8v4.5l3 2"
    case .ok: "M5 13l4.5 4.5L19 7"
    case .on: "M9 5l7 7-7 7"
    case .mic:
      "M12 3.5a2.5 2.5 0 0 1 2.5 2.5v5a2.5 2.5 0 0 1-5 0V6A2.5 2.5 0 0 1 12 3.5M6 11a6 6 0 0 0 12 0M12 17v3.5"
    case .face:
      "M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M9 9v1.5M15 9v1.5M12 9v4h-1M9 15.5q3 2 6 0"
    case .wire: "M3 9h18M3 13h18"
    case .globe: "M12 4a8 8 0 1 0 .01 0M4 12h16M12 4q5 8 0 16q-5-8 0-16"
    }
  }

  private static let paths: [Sign: Path] = Dictionary(
    uniqueKeysWithValues: allCases.map { ($0, Path(lines: $0.lines)) })
  var path: Path { Self.paths[self] ?? Path() }
}

/// A sign at its size. It is for the eye: what it stands on has the name.
struct SignView: View {
  let sign: Sign
  var size: CGFloat = 22
  init(_ sign: Sign, size: CGFloat = 22) {
    self.sign = sign
    self.size = size
  }
  @ScaledMetric(relativeTo: .body) private var grown: CGFloat = 1

  var body: some View {
    let side = size * min(grown, 1.6)
    SignShape(sign: sign)
      .stroke(style: StrokeStyle(lineWidth: 1.8 * side / 24, lineCap: .round, lineJoin: .round))
      .frame(width: side, height: side)
      .accessibilityHidden(true)
  }
}

private struct SignShape: Shape {
  let sign: Sign
  nonisolated func path(in box: CGRect) -> Path {
    sign.path.applying(CGAffineTransform(scaleX: box.width / 24, y: box.height / 24))
  }
}

extension Path {
  /// A path as SVG writes it: M, L, H, V, Q, A and Z, large or small.
  nonisolated init(lines text: String) {
    self.init()
    var reader = PathReader(text)
    var at = CGPoint.zero
    var start = CGPoint.zero
    var command: Character = "M"
    while true {
      if let new = reader.command() { command = new } else if !reader.hasNumber { break }
      let near = command.isLowercase
      func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
        near ? CGPoint(x: at.x + x, y: at.y + y) : CGPoint(x: x, y: y)
      }
      switch command.uppercased() {
      case "M":
        at = point(reader.number(), reader.number())
        start = at
        move(to: at)
        command = near ? "l" : "L"
      case "L":
        at = point(reader.number(), reader.number())
        addLine(to: at)
      case "H":
        let x = reader.number()
        at.x = near ? at.x + x : x
        addLine(to: at)
      case "V":
        let y = reader.number()
        at.y = near ? at.y + y : y
        addLine(to: at)
      case "Q":
        let control = point(reader.number(), reader.number())
        let end = point(reader.number(), reader.number())
        addQuadCurve(to: end, control: control)
        at = end
      case "A":
        let radius = reader.number()
        _ = reader.number()
        _ = reader.number()
        let large = reader.flag()
        let clockwise = reader.flag()
        let end = point(reader.number(), reader.number())
        addRound(from: at, to: end, radius: radius, large: large, clockwise: clockwise)
        at = end
      case "Z":
        closeSubpath()
        at = start
      default: return
      }
    }
  }

  /// A piece of a circle between two points.
  private nonisolated mutating func addRound(
    from: CGPoint, to: CGPoint, radius: CGFloat, large: Bool, clockwise: Bool
  ) {
    let half = CGPoint(x: (to.x - from.x) / 2, y: (to.y - from.y) / 2)
    let way = hypot(half.x, half.y)
    guard way > 0 else { return }
    let r = max(radius, way)
    let off = sqrt(max(0, r * r - way * way)) / way * (large == clockwise ? 1 : -1)
    let middle = CGPoint(x: from.x + half.x + half.y * off, y: from.y + half.y - half.x * off)
    addArc(
      center: middle, radius: r,
      startAngle: .radians(atan2(from.y - middle.y, from.x - middle.x)),
      endAngle: .radians(atan2(to.y - middle.y, to.x - middle.x)),
      // (SwiftUI counts in a picture whose y goes up.)
      clockwise: !clockwise)
  }
}

private nonisolated struct PathReader {
  private let letters: [Character]
  private var at = 0
  init(_ text: String) { letters = Array(text) }

  private mutating func skip() {
    while at < letters.count, letters[at] == " " || letters[at] == "," { at += 1 }
  }
  mutating func command() -> Character? {
    skip()
    guard at < letters.count, letters[at].isLetter else { return nil }
    defer { at += 1 }
    return letters[at]
  }
  var hasNumber: Bool { at < letters.count }
  mutating func flag() -> Bool {
    skip()
    guard at < letters.count else { return false }
    defer { at += 1 }
    return letters[at] == "1"
  }
  mutating func number() -> CGFloat {
    skip()
    var text = ""
    var dot = false
    while at < letters.count {
      let letter = letters[at]
      if letter == "-", !text.isEmpty { break }
      if letter == "." {
        if dot { break }
        dot = true
      } else if letter != "-", !letter.isNumber {
        break
      }
      text.append(letter)
      at += 1
    }
    return CGFloat(Double(text) ?? 0)
  }
}

// MARK: Lines of text

/// The title of a page.
struct PageTitle: View {
  let text: String
  var size: CGFloat = 40
  init(_ text: String, size: CGFloat = 40) {
    self.text = text
    self.size = size
  }
  var body: some View {
    Text(text).font(Face.head(size)).tracking(-size / 100)
      .fixedSize(horizontal: false, vertical: true)
      .accessibilityAddTraits(.isHeader)
      .padding(.bottom, 10)
  }
}

/// A part of a page.
struct Heading: View {
  let text: String
  init(_ text: String) { self.text = text }
  var body: some View {
    Text(text).font(Face.head(26)).tracking(-0.26).accessibilityAddTraits(.isHeader)
      .fixedSize(horizontal: false, vertical: true)
      .padding(.top, 28).padding(.bottom, 8)
  }
}

/// A sentence of Feed's own, in the face of a story.
struct Saying: View {
  let text: String
  init(_ text: String) { self.text = text }
  var body: some View {
    Text(text).font(Face.text(18)).lineSpacing(3)
      .fixedSize(horizontal: false, vertical: true)
      .padding(.bottom, 14)
  }
}

/// Small print under something.
struct Note: View {
  @Environment(\.paper) private var paper
  let text: AttributedString
  init(_ text: String) { self.text = AttributedString(text) }
  /// What stands between two backquotes is set as code.
  init(code text: String) {
    self.text =
      (try? AttributedString(
        markdown: text, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)))
      ?? AttributedString(text)
  }
  var body: some View {
    Text(text).font(Face.ui(15, .medium)).lineSpacing(3).foregroundStyle(paper.soft.color)
      .fixedSize(horizontal: false, vertical: true)
      .padding(.vertical, 12)
  }
}

// MARK: The page itself

/// A page of Settings and of whatever else is rows on paper: faint print under it, so that the glass has something to
/// bend, and everything from 128 to 150 before the foot.
struct RowsPage<Content: View>: View {
  @Environment(\.paper) private var paper
  @ViewBuilder let content: () -> Content
  init(@ViewBuilder content: @escaping () -> Content) { self.content = content }

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 0) { content() }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Measure.margin)
        .padding(.top, Measure.top)
        .padding(.bottom, Measure.foot)
        .background(alignment: .top) { FaintPrint().padding(.top, Measure.top - 20) }
    }
    .scrollIndicators(.hidden)
    .scrollDismissesKeyboard(.interactively)
    .foregroundStyle(paper.ink.color)
    .background(paper.paper.color)
    .ignoresSafeArea(edges: .vertical)
  }
}

/// The print of some other page, as it shines through paper: lines in two columns. It is there for the glass alone.
struct FaintPrint: View {
  @Environment(\.paper) private var paper
  @Environment(\.accessibilityReduceTransparency) private var solid
  var body: some View {
    Canvas { canvas, size in
      guard !solid else { return }
      var chance = Chance("print")
      let ink = GraphicsContext.Shading.color(paper.ink.color.opacity(0.045))
      let wide = (size.width - 2 * Measure.margin - 28) / 2
      for column in 0..<2 {
        let left = Measure.margin + CGFloat(column) * (wide + 28)
        var y: CGFloat = 0
        var line = 0
        while y < size.height {
          // (a new story begins with two lines of a headline)
          let head = line % 17 < 2
          var x = left
          let high: CGFloat = head ? 15 : 7
          let end = left + wide * (line % 17 == 16 ? 0.5 : 1)
          while x < end {
            let word = min(end - x, CGFloat(14 + chance.next() * 38) * (head ? 1.7 : 1))
            canvas.fill(
              Path(roundedRect: CGRect(x: x, y: y, width: word, height: high), cornerRadius: 2),
              with: ink)
            x += word + (head ? 9 : 5)
          }
          y += head ? 26 : 15
          if line % 17 == 16 { y += 16 }
          line += 1
        }
      }
    }
    .drawingGroup()
    .accessibilityHidden(true)
    .allowsHitTesting(false)
  }
}

/// Rows that belong together lie under one plate of glass.
struct Plate<Content: View>: View {
  @Environment(\.paper) private var paper
  @Environment(\.accessibilityReduceTransparency) private var solid
  @Environment(\.colorSchemeContrast) private var contrast
  @ViewBuilder let content: () -> Content
  init(@ViewBuilder content: @escaping () -> Content) { self.content = content }

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 28, style: .continuous)
    let rows = _VariadicView.Tree(Ruled(line: paper.line.color)) { content() }
      .padding(.horizontal, 14)
      .frame(maxWidth: .infinity, alignment: .leading)
      .contentShape(shape)
    Group {
      if solid || contrast == .increased {
        rows.background(paper.dent.color, in: shape)
          .overlay { shape.strokeBorder(paper.ink.color, lineWidth: 2) }
      } else {
        rows.glassEffect(.clear, in: shape)
      }
    }
    .padding(.horizontal, 12 - Measure.margin)
    .padding(.vertical, 6)
  }

  /// A line between two rows, and none under the last.
  struct Ruled: _VariadicView_UnaryViewRoot {
    let line: Color
    @ViewBuilder func body(children: _VariadicView.Children) -> some View {
      let last = children.last?.id
      VStack(spacing: 0) {
        ForEach(children) { child in
          child
          if child.id != last { line.frame(height: 1).accessibilityHidden(true) }
        }
      }
    }
  }
}

// MARK: Rows

/// A row: what it is, a second line under it, and something at its right. At the largest text sizes that goes under it.
struct Row<Right: View>: View {
  @Environment(\.paper) private var paper
  @Environment(\.dynamicTypeSize) private var size
  let title: String
  var about: String?
  var alarm = false
  @ViewBuilder let right: () -> Right

  init(
    _ title: String, _ about: String? = nil, alarm: Bool = false,
    @ViewBuilder right: @escaping () -> Right
  ) {
    self.title = title
    self.about = about
    self.alarm = alarm
    self.right = right
  }

  var body: some View {
    let set =
      size.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10))
      : AnyLayout(HStackLayout(alignment: .center, spacing: 14))
    set {
      VStack(alignment: .leading, spacing: 2) {
        Text(title).font(Face.ui(17)).foregroundStyle(alarm ? paper.alarm.color : paper.ink.color)
        if let about {
          Text(about).font(Face.ui(14, .medium)).foregroundStyle(paper.soft.color)
            .contentTransition(.opacity)
        }
      }
      .multilineTextAlignment(.leading)
      .fixedSize(horizontal: false, vertical: true)
      .frame(maxWidth: .infinity, alignment: .leading)
      right()
    }
    .padding(.vertical, 10)
    .frame(minHeight: 64)
    .contentShape(Rectangle())
  }
}

extension Row where Right == EmptyView {
  init(_ title: String, _ about: String? = nil, alarm: Bool = false) {
    self.init(title, about, alarm: alarm) { EmptyView() }
  }
}

/// A row that leads somewhere.
struct LeadingRow: View {
  @Environment(\.paper) private var paper
  let title: String
  var about: String?
  var sign: Sign = .on
  var alarm = false
  let go: () -> Void
  init(
    _ title: String, _ about: String? = nil, sign: Sign = .on, alarm: Bool = false,
    go: @escaping () -> Void
  ) {
    self.title = title
    self.about = about
    self.sign = sign
    self.alarm = alarm
    self.go = go
  }
  var body: some View {
    Button(action: go) {
      Row(title, about, alarm: alarm) {
        SignView(sign, size: 18).foregroundStyle(paper.soft.color)
      }
    }
    .buttonStyle(RowPress())
  }
}

/// A row that is a switch. A press anywhere on it turns it.
struct SwitchRow: View {
  let title: String
  var about: String?
  let isOn: Bool
  let turn: (Bool) -> Void
  init(_ title: String, _ about: String? = nil, isOn: Bool, turn: @escaping (Bool) -> Void) {
    self.title = title
    self.about = about
    self.isOn = isOn
    self.turn = turn
  }
  var body: some View {
    Button {
      turn(!isOn)
    } label: {
      Row(title, about) { FeedSwitch(isOn: isOn) }
    }
    .buttonStyle(RowPress())
    .accessibilityRepresentation {
      Toggle(isOn: Binding(get: { isOn }, set: { turn($0) })) {
        Text(title)
        if let about { Text(about) }
      }
    }
  }
}

/// The switch of the system, in the ink of the day. Its row is what is pressed.
struct FeedSwitch: View {
  @Environment(\.paper) private var paper
  let isOn: Bool
  var body: some View {
    Toggle("", isOn: .constant(isOn)).labelsHidden().tint(paper.spot.color)
      .allowsHitTesting(false)
      .animation(Springs.snap, value: isOn)
      .fixedSize()
  }
}

/// What lies under a pressed row darkens a little.
struct RowPress: ButtonStyle {
  @Environment(\.paper) private var paper
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .background(
        paper.ink.color.opacity(configuration.isPressed ? 0.07 : 0)
          .padding(.horizontal, -14))
      .onChange(of: configuration.isPressed) { _, pressed in
        if pressed { Haptics.shared.play(.tap) }
      }
  }
}

/// A list of what is so: the name at the left, the fact at the right.
struct Facts: View {
  @Environment(\.paper) private var paper
  @Environment(\.dynamicTypeSize) private var size
  let facts: [(String, String)]
  init(_ facts: [(String, String)]) { self.facts = facts }
  var body: some View {
    Plate {
      ForEach(facts, id: \.0) { fact in
        let set =
          size.isAccessibilitySize
          ? AnyLayout(VStackLayout(alignment: .leading, spacing: 2))
          : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 14))
        set {
          Text(fact.0).font(Face.ui(16, .medium)).foregroundStyle(paper.soft.color)
            .frame(maxWidth: .infinity, alignment: .leading)
          Text(fact.1).font(Face.ui(16)).contentTransition(.numericText())
            .multilineTextAlignment(size.isAccessibilitySize ? .leading : .trailing)
            .textSelection(.enabled)
        }
        .fixedSize(horizontal: false, vertical: true)
        .padding(.vertical, 11)
        .accessibilityElement(children: .combine)
      }
    }
  }
}

// MARK: Keys

/// The springs of the board.
nonisolated enum Springs {
  static let snap = Animation.spring(response: 0.32, dampingFraction: 0.62)
  static let give = Animation.spring(response: 0.30, dampingFraction: 0.5)
  static let glide = Animation.spring(response: 0.42, dampingFraction: 0.75)
  static let cover = Animation.spring(response: 0.46, dampingFraction: 0.93)
  static let quick = Animation.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.3)
}

/// What is pressed gives way: flat keys a little, glass more.
struct Gives: ButtonStyle {
  @Environment(\.accessibilityReduceMotion) private var still
  var by: CGFloat = 1.05
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .scaleEffect(configuration.isPressed && !still ? by : 1)
      .animation(Springs.give, value: configuration.isPressed)
      .onChange(of: configuration.isPressed) { _, pressed in
        if pressed { Haptics.shared.play(.tap) }
      }
  }
}

/// A small flat key beside something.
struct SmallKey: View {
  @Environment(\.paper) private var paper
  @Environment(\.isEnabled) private var enabled
  let title: String
  var name: String?
  var waiting = false
  let press: () -> Void
  init(_ title: String, name: String? = nil, waits: Bool = false, press: @escaping () -> Void) {
    self.title = title
    self.name = name
    waiting = waits
    self.press = press
  }
  var body: some View {
    Button {
      if !waiting { press() }
    } label: {
      Text(title).font(Face.ui(15)).padding(.horizontal, 16).padding(.vertical, 8)
        .frame(minHeight: 44)
        .background(paper.ink.color.opacity(0.12), in: Capsule())
        .contentShape(Capsule())
        .waits(waiting)
        .clipShape(Capsule())
    }
    .buttonStyle(Gives())
    .opacity(enabled ? 1 : 0.5)
    .accessibilityLabel(name ?? title)
  }
}

/// A key as wide as the page.
struct BigKey: View {
  enum Kind { case flat, main, red }
  @Environment(\.paper) private var paper
  @Environment(\.isEnabled) private var enabled
  let title: String
  var kind: Kind
  var waiting: Bool
  let press: () -> Void
  init(
    _ title: String, _ kind: Kind = .flat, waits: Bool = false, press: @escaping () -> Void
  ) {
    self.title = title
    self.kind = kind
    waiting = waits
    self.press = press
  }
  var body: some View {
    Button {
      if !waiting { press() }
    } label: {
      Text(title).font(Face.ui(17, .bold)).multilineTextAlignment(.center)
        .padding(.horizontal, 18).padding(.vertical, 12)
        .frame(maxWidth: .infinity, minHeight: 54)
        .foregroundStyle(front)
        .contentShape(Capsule())
        .waits(waiting)
        .clipShape(Capsule())
        .glassEffect(glass, in: Capsule())
    }
    .buttonStyle(Gives())
    .opacity(enabled ? 1 : 0.5)
  }
  private var front: Color {
    switch kind {
    case .flat: paper.ink.color
    case .main: paper.on.color
    case .red: .white
    }
  }
  private var glass: Glass {
    switch kind {
    case .flat: .regular.interactive()
    case .main: .regular.tint(paper.spot.color).interactive()
    case .red: .regular.tint(Hue(0xA02B2B).color).interactive()
    }
  }
}

/// Two keys side by side, and under each other when their words need the room.
struct TwoKeys<First: View, Second: View>: View {
  @ViewBuilder let first: () -> First
  @ViewBuilder let second: () -> Second
  init(@ViewBuilder first: @escaping () -> First, @ViewBuilder second: @escaping () -> Second) {
    self.first = first
    self.second = second
  }
  var body: some View {
    GlassEffectContainer(spacing: 4) {
      ViewThatFits(in: .horizontal) {
        HStack(spacing: 10) {
          first().frame(minWidth: 150)
          second().frame(minWidth: 150)
        }
        VStack(spacing: 10) {
          first()
          second()
        }
      }
    }
    .padding(.top, 14)
  }
}

/// A field on glass.
struct GlassField<Before: View, After: View>: View {
  @Environment(\.paper) private var paper
  let holder: String
  @Binding var text: String
  var focus: FocusState<Bool>.Binding
  var go: () -> Void
  @ViewBuilder let before: () -> Before
  @ViewBuilder let after: () -> After
  init(
    _ holder: String, text: Binding<String>, focus: FocusState<Bool>.Binding,
    go: @escaping () -> Void = {}, @ViewBuilder before: @escaping () -> Before,
    @ViewBuilder after: @escaping () -> After
  ) {
    self.holder = holder
    _text = text
    self.focus = focus
    self.go = go
    self.before = before
    self.after = after
  }
  var body: some View {
    HStack(spacing: 10) {
      before()
      TextField(
        text: $text, prompt: Text(holder).foregroundStyle(paper.soft.color)
      ) { Text(holder) }
      .font(Face.ui(17, .medium))
      .tint(paper.spot.color)
      .focused(focus)
      .onSubmit(go)
      .frame(minHeight: 50)
      after()
    }
    .padding(.horizontal, 16)
    .contentShape(Capsule())
    .onTapGesture { focus.wrappedValue = true }
    .glassEffect(.regular.interactive(), in: Capsule())
    .overlay {
      Capsule().strokeBorder(paper.spot.color, lineWidth: 2.5)
        .opacity(focus.wrappedValue ? 1 : 0)
        .animation(.easeOut(duration: 0.16), value: focus.wrappedValue)
        .allowsHitTesting(false)
    }
  }
}

extension GlassField where Before == EmptyView, After == EmptyView {
  init(
    _ holder: String, text: Binding<String>, focus: FocusState<Bool>.Binding,
    go: @escaping () -> Void = {}
  ) {
    self.init(holder, text: text, focus: focus, go: go) { EmptyView() } after: { EmptyView() }
  }
}

// MARK: Where there is nothing

/// A page that has nothing to show: a picture over the whole width, a headline, a line.
struct NothingHere: View {
  @Environment(\.paper) private var paper
  let picture: CatPicture.Kind
  let title: String
  var about: String?
  init(_ picture: CatPicture.Kind, _ title: String, _ about: String? = nil) {
    self.picture = picture
    self.title = title
    self.about = about
  }
  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      CatPicture(picture, paper: paper)
        .padding(.horizontal, -Measure.margin)
        .accessibilityHidden(true)
      Text(title).font(Face.head(40)).tracking(-0.4).padding(.top, 20)
        .accessibilityAddTraits(.isHeader)
      if let about { Text(about).font(Face.text(18)).lineSpacing(3).padding(.top, 18) }
    }
    .fixedSize(horizontal: false, vertical: true)
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

/// What a page is made of while it is being read: its own shape, pressed into the paper.
struct Blind: View {
  @Environment(\.paper) private var paper
  var width: CGFloat?
  let height: CGFloat
  var body: some View {
    RoundedRectangle(cornerRadius: 3).fill(paper.dent.color)
      .frame(maxWidth: width ?? .infinity).frame(height: height)
      .frame(maxWidth: .infinity, alignment: .leading)
      .accessibilityHidden(true)
  }
}

/// A few rows of a list that is being read.
struct BlindRows: View {
  var count = 3
  var body: some View {
    Plate {
      ForEach(0..<count, id: \.self) { row in
        VStack(alignment: .leading, spacing: 8) {
          Blind(width: [150, 190, 120][row % 3], height: 15)
          Blind(width: [210, 170, 200][row % 3], height: 11)
        }
        .frame(minHeight: 64)
      }
    }
    .accessibilityElement().accessibilityLabel("Being read")
  }
}
