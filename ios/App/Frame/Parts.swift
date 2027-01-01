import SwiftUI

// What pages are made of. Every colour comes from the paper in the environment.

// MARK: Keys

/// What is pressed gives way: round keys to 1.13, flat ones to 1.05.
struct Gives: ButtonStyle {
  var to: CGFloat = 1.05
  @Environment(\.accessibilityReduceMotion) private var still
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .contentShape(.rect)
      .scaleEffect(configuration.isPressed && !still ? to : 1)
      .animation(.spring(response: 0.30, dampingFraction: 0.5), value: configuration.isPressed)
      .onChange(of: configuration.isPressed) { if $1 { Haptics.shared.play(.tap) } }
  }
}

/// A key in words. Waiting, it keeps its size and takes no second press.
struct Key: View {
  enum Kind {
    /// The one that is meant to be pressed: glass in the day's spot colour.
    case main
    case plain
    /// As wide as its words, 44 high.
    case small
    /// Cannot be undone.
    case red
  }
  let title: String
  var kind: Kind = .plain
  var sign: Sign?
  var waits = false
  let action: @MainActor () -> Void
  @Environment(\.paper) private var paper
  @Environment(\.isEnabled) private var enabled

  init(
    _ title: String, _ kind: Kind = .plain, sign: Sign? = nil, waits: Bool = false,
    action: @escaping @MainActor () -> Void
  ) {
    self.title = title
    self.kind = kind
    self.sign = sign
    self.waits = waits
    self.action = action
  }

  var body: some View {
    Button {
      if !waits { action() }
    } label: {
      HStack(spacing: 10) {
        if let sign { Glyph(sign) }
        Text(title).multilineTextAlignment(.center)
      }
      .font(Face.ui(kind == .small ? 15 : 17, .bold))
      .foregroundStyle(ink)
      .padding(.horizontal, 16)
      .padding(.vertical, kind == .small ? 8 : 12)
      .frame(maxWidth: kind == .small ? nil : .infinity, minHeight: kind == .small ? 44 : 54)
      .waits(waits)
      .glassy(glass, in: .rect(cornerRadius: kind == .small ? 22 : 27))
    }
    .buttonStyle(Gives())
    .opacity(enabled ? 1 : 0.45)
    .accessibilityValue(waits ? "Waits" : "")
  }

  private var ink: Color {
    switch kind {
    case .main: paper.on.color
    case .red: .white
    case .plain, .small: paper.ink.color
    }
  }
  private var glass: Color? {
    switch kind {
    case .main: paper.spot.color
    case .red: Hue(0xA02B2B).color
    case .plain, .small: nil
    }
  }
}

/// A round key of glass with a sign, 44 wide; 62 is Write beside the bar.
struct RoundKey: View {
  let sign: Sign
  let name: String
  var size: CGFloat
  var tinted: Bool
  let action: @MainActor () -> Void
  @Environment(\.paper) private var paper

  init(
    _ sign: Sign, _ name: String, size: CGFloat = 44, tinted: Bool = false,
    action: @escaping @MainActor () -> Void
  ) {
    self.sign = sign
    self.name = name
    self.size = size
    self.tinted = tinted
    self.action = action
  }

  var body: some View {
    Button(action: action) {
      Glyph(sign, size > 50 ? 26 : 22)
        .foregroundStyle((tinted ? paper.on : paper.ink).color)
        .frame(width: size, height: size)
        .glassy(tinted ? paper.spot.color : nil, in: .circle)
    }
    .buttonStyle(Gives(to: 1.13))
    .accessibilityLabel(name)
  }
}

extension View {
  /// The glass of what lies over words that run on under it, the bar and the capsule: so much paper in it that its own
  /// words can be read.
  func readable(_ paper: Paper, in shape: some Shape) -> some View {
    glassEffect(
      .regular.tint(paper.paper.color.opacity(paper.night ? 0.78 : 0.74)).interactive(), in: shape)
  }
  /// Liquid Glass that gives under the finger. Whoever wants less transparency or more contrast gets solid paper.
  func glassy(_ tint: Color? = nil, in shape: some Shape = .capsule) -> some View {
    modifier(Glassy(tint: tint, shape: AnyShape(shape)))
  }
}

private struct Glassy: ViewModifier {
  let tint: Color?
  let shape: AnyShape
  @Environment(\.accessibilityReduceTransparency) private var solid
  @Environment(\.colorSchemeContrast) private var contrast
  @Environment(\.paper) private var paper

  func body(content: Content) -> some View {
    if solid || contrast == .increased {
      content.background(tint ?? paper.dent.color, in: shape)
        .overlay(shape.stroke(paper.ink.color, lineWidth: 2))
        .contentShape(shape)
    } else {
      content.glassEffect(.regular.tint(tint).interactive(), in: shape).contentShape(shape)
    }
  }
}

// MARK: Words

/// The title of a page, 40.
struct Title: View {
  let text: String
  var size: CGFloat
  init(_ text: String, size: CGFloat = 40) {
    self.text = text
    self.size = size
  }
  var body: some View {
    Text(text).font(Face.head(size)).tracking(size * Headline.tracking)
      .accessibilityAddTraits(.isHeader)
      .fixedSize(horizontal: false, vertical: true)
      .padding(.bottom, 10)
  }
}

/// A part of a page, 26.
struct Heading: View {
  let text: String
  init(_ text: String) { self.text = text }
  var body: some View {
    Text(text).font(Face.head(26)).padding(.top, 28).padding(.bottom, 8)
      .frame(maxWidth: .infinity, alignment: .leading)
      .accessibilityAddTraits(.isHeader)
  }
}

/// A sentence in the letters of a story.
struct Says: View {
  let text: String
  init(_ text: String) { self.text = text }
  var body: some View {
    Text(text).font(Face.text(18)).lineSpacing(3)
      .frame(maxWidth: .infinity, alignment: .leading)
      .fixedSize(horizontal: false, vertical: true)
      .padding(.bottom, 14)
  }
}

/// Small print under something. What stands between backquotes is set in even letters.
struct Note: View {
  let text: String
  var alarm: Bool
  @Environment(\.paper) private var paper
  init(_ text: String, alarm: Bool = false) {
    self.text = text
    self.alarm = alarm
  }
  var body: some View {
    Text(.init(text)).font(Face.ui(15, .medium))
      .foregroundStyle((alarm ? paper.alarm : paper.soft).color)
      .frame(maxWidth: .infinity, alignment: .leading)
      .fixedSize(horizontal: false, vertical: true)
      .padding(.vertical, 8)
  }
}

// MARK: Rows

/// Rows that belong together, under one plate of glass over the print of the paper.
struct Plate<Rows: View>: View {
  @ViewBuilder let rows: () -> Rows
  @Environment(\.paper) private var paper
  @Environment(\.accessibilityReduceTransparency) private var solid
  init(@ViewBuilder rows: @escaping () -> Rows) { self.rows = rows }

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 28)
    VStack(spacing: 0) {
      Group(subviews: rows()) { all in
        ForEach(all) { row in
          row
          if row.id != all.last?.id {
            paper.line.color.frame(height: 1).accessibilityHidden(true)
          }
        }
      }
    }
    .padding(.horizontal, 14).padding(.vertical, 2)
    .modifier(PlateGlass(shape: shape, solid: solid))
    .padding(.horizontal, -12)
    .padding(.vertical, 6)
  }
}

private struct PlateGlass: ViewModifier {
  let shape: RoundedRectangle
  let solid: Bool
  @Environment(\.paper) private var paper
  func body(content: Content) -> some View {
    if solid {
      content.background(paper.dent.color, in: shape)
    } else {
      content.glassEffect(.clear, in: shape)
    }
  }
}

/// A row: a name, a line under it, and what stands at its right. At the largest text that goes under the words.
struct Row<End: View>: View {
  let name: String
  let about: String?
  let alarm: Bool
  @ViewBuilder let end: () -> End
  @Environment(\.paper) private var paper
  @Environment(\.dynamicTypeSize) private var size

  init(
    _ name: String, _ about: String? = nil, alarm: Bool = false,
    @ViewBuilder end: @escaping () -> End
  ) {
    self.name = name
    self.about = about
    self.alarm = alarm
    self.end = end
  }

  var body: some View {
    let layout =
      size.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
      : AnyLayout(HStackLayout(spacing: 14))
    layout {
      VStack(alignment: .leading, spacing: 1) {
        Text(name).font(Face.ui(17)).foregroundStyle((alarm ? paper.alarm : paper.ink).color)
        if let about {
          Text(about).font(Face.ui(14, .medium)).foregroundStyle(paper.soft.color)
        }
      }
      .multilineTextAlignment(.leading)
      .fixedSize(horizontal: false, vertical: true)
      .frame(maxWidth: .infinity, alignment: .leading)
      end()
    }
    .padding(.vertical, 10)
    .frame(minHeight: 64)
    .contentShape(.rect)
  }
}

extension Row where End == EmptyView {
  init(_ name: String, _ about: String? = nil, alarm: Bool = false) {
    self.init(name, about, alarm: alarm) { EmptyView() }
  }
}

/// A row that leads on, or does something.
struct RowKey: View {
  let name: String
  let about: String?
  let alarm: Bool
  let sign: Sign?
  let waits: Bool
  let action: @MainActor () -> Void
  init(
    _ name: String, _ about: String? = nil, alarm: Bool = false, sign: Sign? = .right,
    waits: Bool = false, action: @escaping @MainActor () -> Void
  ) {
    self.name = name
    self.about = about
    self.alarm = alarm
    self.sign = sign
    self.waits = waits
    self.action = action
  }
  var body: some View {
    Button {
      if !waits { action() }
    } label: {
      Row(name, about, alarm: alarm) { if let sign { Glyph(sign, 18) } }.waits(waits)
    }
    .buttonStyle(Darkens())
  }
}

/// A row with a switch. It changes at once.
struct RowSwitch: View {
  let name: String
  let about: String?
  let isOn: Bool
  let set: @MainActor (Bool) -> Void
  @Environment(\.paper) private var paper
  init(
    _ name: String, _ about: String? = nil, isOn: Bool, set: @escaping @MainActor (Bool) -> Void
  ) {
    self.name = name
    self.about = about
    self.isOn = isOn
    self.set = set
  }
  var body: some View {
    Toggle(
      isOn: Binding(
        get: { isOn },
        set: { new in
          Haptics.shared.play(.tick)
          set(new)
        })
    ) { Row(name, about) }
    .tint(paper.spot.color)
  }
}

/// A row that says one of a few things, chosen in a menu.
struct RowChoice<Value: Hashable>: View {
  let name: String
  let about: String?
  let choices: [(Value, String)]
  let chosen: Value
  let set: @MainActor (Value) -> Void
  init(
    _ name: String, _ about: String? = nil, _ choices: [(Value, String)], chosen: Value,
    set: @escaping @MainActor (Value) -> Void
  ) {
    self.name = name
    self.about = about
    self.choices = choices
    self.chosen = chosen
    self.set = set
  }
  private var word: String { choices.first { $0.0 == chosen }?.1 ?? "" }
  var body: some View {
    Menu {
      Picker(name, selection: Binding(get: { chosen }, set: { set($0) })) {
        ForEach(choices, id: \.0) { Text($0.1).tag($0.0) }
      }
    } label: {
      Row(name, about) {
        HStack(spacing: 6) {
          Text(word).font(Face.ui(17))
          Glyph(.down, 15)
        }
      }
    }
    .accessibilityLabel(name)
    .accessibilityValue(word)
  }
}

struct Darkens: ButtonStyle {
  @Environment(\.paper) private var paper
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .background(
        paper.ink.color.opacity(configuration.isPressed ? 0.09 : 0), in: .rect(cornerRadius: 12))
  }
}

/// What something is, and how it is.
struct Fact: View {
  let name: String
  let value: String
  @Environment(\.paper) private var paper
  init(_ name: String, _ value: String) {
    self.name = name
    self.value = value
  }
  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: 14) {
        what.lineLimit(1)
        Spacer(minLength: 0)
        how.lineLimit(1)
      }
      VStack(alignment: .leading, spacing: 2) {
        what
        how
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .padding(.vertical, 11)
    .accessibilityElement(children: .combine)
  }
  private var what: some View {
    Text(name).font(Face.ui(16, .medium)).foregroundStyle(paper.soft.color)
  }
  private var how: some View {
    Text(value).font(Face.ui(16)).contentTransition(.numericText())
  }
}

/// A field on glass, 50 high, with an edge in the spot colour while it is in use. Whoever uses it gives it its focus.
struct GlassField<Before: View, After: View>: View {
  let hint: String
  @Binding var text: String
  let inUse: Bool
  @ViewBuilder let before: () -> Before
  @ViewBuilder let after: () -> After
  @Environment(\.paper) private var paper
  init(
    _ hint: String, text: Binding<String>, inUse: Bool,
    @ViewBuilder before: @escaping () -> Before = { EmptyView() },
    @ViewBuilder after: @escaping () -> After = { EmptyView() }
  ) {
    self.hint = hint
    _text = text
    self.inUse = inUse
    self.before = before
    self.after = after
  }
  var body: some View {
    HStack(spacing: 10) {
      before()
      TextField(hint, text: $text, prompt: Text(hint).foregroundStyle(paper.soft.color))
        .font(Face.ui(17, .medium)).tint(paper.spot.color)
        .accessibilityLabel(hint)
      after()
    }
    .padding(.horizontal, 16)
    .frame(minHeight: 50)
    .glassy(in: .capsule)
    .overlay { if inUse { Capsule().stroke(paper.spot.color, lineWidth: 2.5) } }
  }
}

// MARK: Pages

/// A page that scrolls on its paper: words from 128 on, to 150 over the foot, and they dissolve before the clock.
/// `printed`: faint columns of print lie under it, for plates of glass to bend.
struct Page<Content: View>: View {
  let printed: Bool
  @ViewBuilder let content: () -> Content
  @Environment(\.paper) private var paper
  init(printed: Bool = false, @ViewBuilder content: @escaping () -> Content) {
    self.printed = printed
    self.content = content
  }
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 0) { content() }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Measure.margin)
        .padding(.top, Measure.top)
        .padding(.bottom, Measure.foot)
        .background { if printed { FaintPrint() } }
    }
    .scrollIndicators(.hidden)
    .scrollDismissesKeyboard(.interactively)
    .ignoresSafeArea(.container)
    .dissolves()
    .foregroundStyle(paper.ink.color)
    .background(paper.paper.color, ignoresSafeAreaEdges: .all)
  }
}

/// Two columns of lines, as of a paper that is too far away to be read.
struct FaintPrint: View {
  @Environment(\.paper) private var paper
  var body: some View {
    let ink = paper.paper.mixed(paper.ink, 0.045).color
    Canvas { at, size in
      let wide = (size.width - 2 * Measure.margin - 18) / 2
      var lines = Path()
      for y in stride(from: CGFloat(9), to: size.height, by: 15) {
        lines.addRect(CGRect(x: Measure.margin, y: y, width: wide, height: 5))
        lines.addRect(CGRect(x: Measure.margin + wide + 18, y: y, width: wide, height: 5))
      }
      at.fill(lines, with: .color(ink))
    }
    .accessibilityHidden(true)
  }
}

extension View {
  /// On a ScrollView: words dissolve into the paper before the clock and the round keys, once something has gone up
  /// under them. 150 high, 104 on a paper. The bar hears of it, too: it draws together when one scrolls down.
  func dissolves(height: CGFloat = 150) -> some View { modifier(Dissolves(height: height)) }
}

private struct Dissolves: ViewModifier {
  let height: CGFloat
  @State private var scrolled = false
  @Environment(\.paper) private var paper
  @Environment(Desk.self) private var desk: Desk?
  func body(content: Content) -> some View {
    let c = paper.paper.color
    content
      .onScrollGeometryChange(for: CGFloat.self) {
        ($0.contentOffset.y + $0.contentInsets.top).rounded()
      } action: { _, y in
        if (y > 4) != scrolled { scrolled = y > 4 }
        desk?.bar.scrolled(to: y)
      }
      .overlay(alignment: .top) {
        LinearGradient(
          stops: [
            .init(color: c, location: 0), .init(color: c, location: 0.5),
            .init(color: c.opacity(0.94), location: 0.62),
            .init(color: c.opacity(0.72), location: 0.73),
            .init(color: c.opacity(0.38), location: 0.85),
            .init(color: c.opacity(0.10), location: 0.95), .init(color: c.opacity(0), location: 1),
          ], startPoint: .top, endPoint: .bottom
        )
        .frame(height: height)
        .ignoresSafeArea()
        .allowsHitTesting(false)
        .opacity(scrolled ? 1 : 0)
        .animation(.easeOut(duration: 0.2), value: scrolled)
      }
  }
}
