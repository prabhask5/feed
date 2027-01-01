import SwiftUI

/// The curves of the board as SwiftUI's.
enum Pace {
  static let snap = Animation.timingCurve(0.3, 1.5, 0.5, 1, duration: 0.42)
  static let quick = Animation.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.34)
}

// MARK: - While something is read

/// Nothing for 120 ms, then blind type under a dry roller. When the page is there, the same roller is at the top,
/// takes ink, and prints it: a line can be read as soon as the roller has left it.
struct Printed<Page: View, Shape: View>: View {
  let ready: Bool
  /// The shape is seen from the first frame on: it is in the picture of a page that turns over.
  let atOnce: Bool
  @ViewBuilder let page: () -> Page
  @ViewBuilder let shape: () -> Shape
  private enum Step { case unseen, dry, inks, prints, there }
  @State private var step = Step.unseen
  /// Where the roller is, from 0 (over the top) to 1 (under the foot).
  @State private var roller = 0.0
  @State private var wet = 0.0
  @State private var depth = 0.45
  @Environment(\.paper) private var paper

  init(
    ready: Bool, atOnce: Bool = false, @ViewBuilder page: @escaping () -> Page,
    @ViewBuilder shape: @escaping () -> Shape
  ) {
    self.atOnce = atOnce
    self.ready = ready
    self.page = page
    self.shape = shape
    _step = State(initialValue: ready ? .there : atOnce ? .dry : .unseen)
  }

  var body: some View {
    ZStack(alignment: .top) {
      if step == .dry || step == .inks || step == .prints {
        shape().opacity(depth).accessibilityHidden(true)
      }
      if ready {
        page()
          // (One clip all the time, or the page would be another when the roller has gone.)
          .clipShape(Above(share: step == .there ? 2 : step == .prints ? roller : 0))
          .allowsHitTesting(step == .there)
      }
      if step == .dry || step == .inks || step == .prints {
        RollerBar(share: roller, wet: wet, paper: paper)
      }
    }
    .task(id: ready) { await (ready ? print() : wait()) }
    // Nobody has to wait for the roller.
    .simultaneousGesture(
      TapGesture().onEnded { if ready { step = .there } },
      including: step == .there ? .subviews : .all)
  }

  private func wait() async {
    (step, roller, wet, depth) = (atOnce ? .dry : .unseen, 0, 0, 0.45)
    try? await Task.sleep(for: .milliseconds(120))
    guard !Task.isCancelled else { return }
    step = .dry
    guard !Press.isStill else { return }
    var isDown = true
    // Each pass presses the type in a little deeper.
    while !Task.isCancelled {
      withAnimation(.timingCurve(0.33, 0, 0.67, 1, duration: 0.85)) {
        roller = isDown ? 1 : 0
        depth = min(1, depth + 0.18)
      }
      isDown.toggle()
      try? await Task.sleep(for: .milliseconds(850))
    }
  }
  private func print() async {
    guard step != .there else { return }
    // (It came before anybody saw that it was waited for.)
    guard step != .unseen, !Press.isStill else {
      step = .there
      return
    }
    step = .inks
    Haptics.shared.play(.tick)
    withAnimation(.easeOut(duration: 0.17)) {
      roller = 0
      wet = 1
    }
    try? await Task.sleep(for: .milliseconds(170))
    guard !Task.isCancelled, step != .there else {
      step = .there
      return
    }
    Cue(0, .roller, .tick).play()
    step = .prints
    withAnimation(.linear(duration: 0.48)) { roller = 1 }
    try? await Task.sleep(for: .milliseconds(490))
    step = .there
  }
}

/// What lies over the roller.
private nonisolated struct Above: SwiftUI.Shape {
  var share: Double
  var animatableData: Double {
    get { share }
    set { share = newValue }
  }
  func path(in rect: CGRect) -> Path {
    // (Whole, it cuts nothing off: what reaches out of the page is seen.)
    if share > 1 { return Path(rect.insetBy(dx: -2000, dy: -20000)) }
    return Path(
      CGRect(
        x: rect.minX - 60, y: rect.minY - 60, width: rect.width + 120,
        height: 60 + RollerBar.middle(share, rect.height)))
  }
}

/// The roller, where it is. It turns as far as it goes.
struct RollerBar: View, @MainActor Animatable {
  var share: Double
  /// 0: dry. 1: inked.
  var wet: Double
  let paper: Paper
  nonisolated static let high = 34.0
  var animatableData: AnimatablePair<Double, Double> {
    get { .init(share, wet) }
    set { (share, wet) = (newValue.first, newValue.second) }
  }
  nonisolated static func middle(_ share: Double, _ height: Double) -> Double {
    -high + share * (height + 2 * high)
  }

  var body: some View {
    GeometryReader { room in
      let y = Self.middle(share, room.size.height)
      let dry = paper.ink.mixed(paper.paper, 0.52)
      Rectangle()
        .fill(.white)
        .colorEffect(
          ShaderLibrary.rollerLook(
            .float2(room.size.width + 28, Self.high), .color(dry.mixed(paper.spot, wet).color),
            .color(paper.paper.mixed(paper.on, wet).color), .float(y / (Self.high / 2)))
        )
        .frame(width: room.size.width + 28, height: Self.high)
        .shadow(color: .black.opacity(0.3), radius: 6, y: 6)
        .offset(x: -14, y: y - Self.high / 2)
    }
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}

// MARK: - The year

/// The year as a crossword, 21 across: as wide as it is given, and as high as its squares are.
struct Crossword: View {
  enum Square: Sendable { case written, quiet, today }
  let squares: [Square]
  let paper: Paper
  /// It is inked from its first corner on, from 0 to 1. Change it in an animation.
  var inked: Double = 1
  static let across = 21

  var body: some View {
    let rows = max(1, (squares.count + Self.across - 1) / Self.across)
    Grid(squares: squares, rows: rows, paper: paper, inked: inked)
      .aspectRatio(CGFloat(Self.across) / CGFloat(rows), contentMode: .fit)
  }

  private struct Grid: View, @MainActor Animatable {
    let squares: [Square]
    let rows: Int
    let paper: Paper
    var inked: Double
    var animatableData: Double {
      get { inked }
      set { inked = newValue }
    }
    var body: some View {
      Canvas { context, size in
        let c = size.width / CGFloat(Crossword.across)
        var paths = (written: Path(), quiet: Path(), today: Path())
        for (i, square) in squares.enumerated() {
          let (x, y) = (i % Crossword.across, i / Crossword.across)
          let k = (inked * 1.5 - Double(x + y) / Double(Crossword.across + rows)) * 2.4
          let wide = c * Curve.out(k) + 0.2
          guard wide > 0.3 else { continue }
          let box = CGRect(
            x: (CGFloat(x) + 0.5) * c - wide / 2, y: (CGFloat(y) + 0.5) * c - wide / 2, width: wide,
            height: wide)
          switch square {
          case .written: paths.written.addRect(box)
          case .quiet: paths.quiet.addRect(box)
          case .today: paths.today.addRect(box)
          }
        }
        context.fill(paths.written, with: .color(paper.square.color))
        context.fill(paths.quiet, with: .color(paper.quiet.color))
        context.fill(paths.today, with: .color(paper.spot.color))
        var lines = Path()
        for i in 0...Crossword.across {
          lines.move(to: CGPoint(x: CGFloat(i) * c, y: 0))
          lines.addLine(to: CGPoint(x: CGFloat(i) * c, y: CGFloat(rows) * c))
        }
        for i in 0...rows {
          lines.move(to: CGPoint(x: 0, y: CGFloat(i) * c))
          lines.addLine(to: CGPoint(x: size.width, y: CGFloat(i) * c))
        }
        context.stroke(
          lines, with: .color((paper.night ? paper.line : paper.ink).color), lineWidth: 0.8)
      }
    }
  }
}

/// The squares near a place, 2.7 times as large and bent at the rim, as they are seen through the glass.
struct CrosswordLens: View {
  let squares: [Crossword.Square]
  let paper: Paper
  /// The place under the finger, and how wide the whole year is, in the year's own measure.
  let at: CGPoint
  let width: CGFloat
  private static let near: CGFloat = 2.7
  private static let bend: CGFloat = 0.36
  /// How far from the middle something is seen, for each 64th of the way that is under the glass: both as parts of
  /// half the glass.
  private static let places: [CGFloat] = (0...64).map { step in
    let under = CGFloat(step) / 64 * edge
    var low: CGFloat = 0
    var high: CGFloat = 1
    for _ in 0..<24 {
      let r = (low + high) / 2
      let lies = r / (near * (1 - bend * pow(r, 5)))
      if lies < under { low = r } else { high = r }
    }
    return low
  }
  private static let edge: CGFloat = 1 / (near * (1 - bend))

  var body: some View {
    Canvas { context, size in
      let half = size.width / 2
      let c = width / CGFloat(Crossword.across)
      guard c > 0 else { return }
      context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(paper.paper.color))
      let reach = half * Self.edge
      func bent(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
        let dx = (x - at.x) / half
        let dy = (y - at.y) / half
        let way = max(0.000_001, hypot(dx, dy))
        let out = Self.seen(way) * half / way
        return CGPoint(x: half + dx * out, y: half + dy * out)
      }
      let ink = paper.night ? paper.line : paper.ink
      let rows = (squares.count + Crossword.across - 1) / Crossword.across
      let first = (x: max(0, Int((at.x - reach) / c)), y: max(0, Int((at.y - reach) / c)))
      let last = (
        x: min(Crossword.across - 1, Int((at.x + reach) / c)),
        y: min(rows - 1, Int((at.y + reach) / c))
      )
      guard first.x <= last.x, first.y <= last.y else { return }
      for y in first.y...last.y {
        for x in first.x...last.x {
          let left = CGFloat(x) * c
          let top = CGFloat(y) * c
          // (Each side in five pieces: at the rim they are round.)
          let piece = c / 5
          var corners: [CGPoint] = []
          for i in 0..<5 { corners.append(bent(left + CGFloat(i) * piece, top)) }
          for i in 0..<5 { corners.append(bent(left + c, top + CGFloat(i) * piece)) }
          for i in 0..<5 { corners.append(bent(left + c - CGFloat(i) * piece, top + c)) }
          for i in 0..<5 { corners.append(bent(left, top + c - CGFloat(i) * piece)) }
          var box = Path()
          box.addLines(corners)
          box.closeSubpath()
          let square = y * Crossword.across + x
          if square < squares.count {
            context.fill(box, with: .color(colour(squares[square])))
          }
          context.stroke(box, with: .color(ink.color), lineWidth: 1.6)
        }
      }
    }
  }
  private func colour(_ square: Crossword.Square) -> Color {
    switch square {
    case .written: paper.square.color
    case .quiet: paper.quiet.color
    case .today: paper.spot.color
    }
  }
  /// What lies beyond the rim goes straight on: it is cut off there.
  private static func seen(_ under: CGFloat) -> CGFloat {
    let part = under / edge * 64
    guard part < 64 else { return under / edge }
    let step = Int(part)
    return places[step] + (places[step + 1] - places[step]) * (part - CGFloat(step))
  }
}

private struct LoupeGlass<Lens: View>: ViewModifier {
  let at: CGPoint?
  let name: String
  /// What is seen in it, for a place and the size of the whole.
  let lens: (CGPoint, CGSize) -> Lens
  @State private var last = CGPoint.zero
  @Environment(\.paper) private var paper
  private var wide: CGFloat { 172 }

  func body(content: Content) -> some View {
    content
      .overlay {
        GeometryReader { room in
          if at != nil {
            glass(room.size)
              .position(place(room.size, room.frame(in: .global)))
              .transition(
                Press.isStill
                  ? AnyTransition.opacity : AnyTransition.scale(scale: 0.2).combined(with: .opacity)
              )
          }
        }
        .animation(at == nil ? .easeIn(duration: 0.18) : Pace.snap, value: at == nil)
      }
      .onChange(of: at, initial: true) { was, now in
        if let now { last = now }
        if was == nil, now != nil { Sounds.shared.play(.glass) }
      }
      .onChange(of: name) { if at != nil { Cue(0, .tick, .tick).play() } }
  }
  /// Over the finger; near the top of the screen under it.
  private func place(_ size: CGSize, _ frame: CGRect) -> CGPoint {
    let p = at ?? last
    let isLow = frame.minY + p.y - 196 < 100
    return CGPoint(
      x: min(max(p.x, wide / 2 - 20), size.width - wide / 2 + 20),
      y: p.y + (isLow ? 120 : -104))
  }
  private func glass(_ size: CGSize) -> some View {
    let p = at ?? last
    return lens(p, size)
      .frame(width: wide, height: wide)
      .clipShape(Circle())
      .overlay {
        Circle().fill(
          RadialGradient(
            colors: [.white.opacity(0.34), .clear], center: UnitPoint(x: 0.32, y: 0.2),
            startRadius: 0, endRadius: 62))
      }
      .glassEffect(.clear, in: .circle)
      .overlay { Circle().strokeBorder(.white.opacity(0.5), lineWidth: 2) }
      .shadow(color: .black.opacity(0.4), radius: 16, y: 14)
      .overlay(alignment: .top) {
        if !name.isEmpty {
          Text(name)
            .font(Face.ui(14.5))
            .foregroundStyle(paper.ink.color)
            .fixedSize()
            .padding(.horizontal, 15)
            .frame(minHeight: 38)
            .glassEffect(.regular, in: .capsule)
            .offset(y: -46)
        }
      }
      .allowsHitTesting(false)
      .accessibilityHidden(true)
  }
}

// MARK: - Lines, numbers and words

/// The double rule: it is the wire. Dots without signal; ink runs along it for each thought that has gone.
struct InkRule: View {
  var off: Bool
  /// How many have been sent: ink runs along it for each more.
  var sent: Int
  /// How many runs are to come, and how far the one that runs is.
  @State private var goes = 0
  @State private var along = 0.0
  @State private var run: Task<Void, Never>?
  @Environment(\.paper) private var paper

  var body: some View {
    Canvas { context, size in
      if off {
        var dots = Path()
        for x in stride(from: 2.0, to: size.width, by: 8) {
          dots.addEllipse(in: CGRect(x: x, y: 0.1, width: 3.8, height: 3.8))
        }
        context.fill(dots, with: .color(paper.ink.color))
      } else {
        context.fill(
          Path(CGRect(x: 0, y: 0, width: size.width, height: 4)), with: .color(paper.ink.color))
      }
      context.fill(
        Path(CGRect(x: 0, y: 8, width: size.width, height: 1)), with: .color(paper.ink.color))
    }
    .frame(height: 9)
    .overlay(alignment: .topLeading) {
      GeometryReader { room in
        // (There all the time, out of sight: one that is only now made would not run.)
        stroke.offset(x: along * (room.size.width + 120) - 110)
      }
      .frame(height: 4)
      .clipped()
    }
    .onChange(of: sent) { was, now in
      guard now > was, !Press.isStill else { return }
      goes = min(5, goes + now - was)
      guard run == nil else { return }
      run = Task {
        while goes > 0 {
          along = 0
          withAnimation(.timingCurve(0.65, 0, 0.35, 1, duration: 0.52)) { along = 1 }
          try? await Task.sleep(for: .milliseconds(530))
          goes -= 1
        }
        run = nil
      }
    }
    .accessibilityHidden(true)
  }
  private var stroke: some View {
    LinearGradient(
      colors: [.clear, paper.spot.color, paper.spot.color], startPoint: .leading,
      endPoint: .trailing
    )
    .frame(width: 110, height: 4)
  }
}

/// A number that rolls over to the next.
struct RollingNumber: View {
  let value: Int
  var body: some View {
    Text(value, format: .number)
      .monospacedDigit()
      .contentTransition(Press.isStill ? .identity : .numericText(value: Double(value)))
      .animation(Pace.snap, value: value)
  }
}

/// A line that is set letter by letter when it changes.
struct SetLine: View {
  let text: String
  @State private var shown = Int.max

  var body: some View {
    let here = text.prefix(shown)
    // (What is still to come has its room already: nothing moves.)
    Text("\(Text(String(here)))\(Text(String(text.dropFirst(here.count))).foregroundStyle(.clear))")
      .task(id: text) { await set() }
      .accessibilityLabel(text)
  }
  @State private var was: String?
  private func set() async {
    defer { was = text }
    guard was != nil, was != text, !Press.isStill else {
      shown = .max
      return
    }
    shown = 0
    while shown < text.count {
      try? await Task.sleep(for: .milliseconds(14))
      if Task.isCancelled { return }
      shown += 1
    }
    shown = .max
  }
}

/// The answer to a clue: each letter drops into its box, gives, and stands.
struct ClueAnswer: View {
  let letters: String
  var solved: Bool
  /// Which clue it is: each begins a little after the one before.
  var nth = 0
  @Environment(\.paper) private var paper

  var body: some View {
    let wide: CGFloat = letters.count > 9 ? 21 : 25
    HStack(spacing: 0) {
      ForEach(Array(letters.enumerated()), id: \.offset) { i, letter in
        if letter == " " {
          Color.clear.frame(width: 10, height: 1)
        } else {
          Text(String(letter))
            .font(.custom(Face.bold, fixedSize: 17))
            .foregroundStyle(paper.spot.color)
            .modifier(
              Drops(solved: solved, after: max(0.01, Double(nth) * 0.19 + Double(i) * 0.048))
            )
            .frame(width: wide, height: 27)
            .clipped()
            .overlay {
              Rectangle().strokeBorder(paper.ink.color, lineWidth: 1.5).padding(.trailing, -1.5)
            }
        }
      }
    }
    .padding(.trailing, 1.5)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(solved ? letters.capitalized : "Not solved yet")
  }

  private struct Drops: ViewModifier {
    let solved: Bool
    let after: Double
    /// An animator runs when this changes: what is solved as it comes has to begin by itself.
    @State private var falls = 0
    struct Way {
      var y = 0.0
      var high = 1.0
      var opacity = 1.0
    }
    func body(content: Content) -> some View {
      content
        .keyframeAnimator(initialValue: Way(), trigger: falls) { view, now in
          view.scaleEffect(x: 1, y: now.high, anchor: .bottom).offset(y: now.y).opacity(
            falls > 0 ? now.opacity : 0)
        } keyframes: { _ in
          KeyframeTrack(\.y) {
            MoveKeyframe(-26)
            LinearKeyframe(-26, duration: after)
            CubicKeyframe(2, duration: 0.23)
            SpringKeyframe(0, duration: 0.2)
          }
          KeyframeTrack(\.high) {
            MoveKeyframe(1)
            LinearKeyframe(1, duration: after + 0.17)
            CubicKeyframe(0.86, duration: 0.06)
            SpringKeyframe(1, duration: 0.2)
          }
          KeyframeTrack(\.opacity) {
            MoveKeyframe(0)
            LinearKeyframe(0, duration: after)
            LinearKeyframe(1, duration: 0.06)
            LinearKeyframe(1, duration: 0.4)
          }
        }
        .opacity(solved ? 1 : 0)
        .onChange(of: solved, initial: true) { if solved { falls += 1 } }
        .transaction { if Press.isStill { $0.disablesAnimations = true } }
    }
  }
}

/// What was found, under a marker: one stroke for each, over all its words.
struct Marked: View {
  let text: String
  let spans: [Range<String.Index>]
  @State private var drawn = 0.0
  @Environment(\.paper) private var paper

  var body: some View {
    words
      .textRenderer(
        Marker(drawn: drawn, colour: paper.spot.color.opacity(0.36), count: spans.count)
      )
      .onAppear {
        guard !Press.isStill else {
          drawn = 1
          return
        }
        withAnimation(
          .timingCurve(0.2, 0.8, 0.2, 1, duration: 0.34 + 0.07 * Double(max(0, spans.count - 1)))
        ) { drawn = 1 }
      }
      .accessibilityLabel(text)
  }
  private var words: Text {
    var all = Text("")
    var from = text.startIndex
    for (i, span) in spans.sorted(by: { $0.lowerBound < $1.lowerBound }).enumerated()
    where span.lowerBound >= from {
      all = Text(
        "\(all)\(Text(text[from..<span.lowerBound]))\(Text(text[span]).customAttribute(Mark(nth: i)))"
      )
      from = span.upperBound
    }
    return Text("\(all)\(Text(text[from...]))")
  }

  nonisolated private struct Mark: TextAttribute { let nth: Int }
  nonisolated private struct Marker: TextRenderer, Animatable {
    var drawn: Double
    let colour: Color
    let count: Int
    var animatableData: Double {
      get { drawn }
      set { drawn = newValue }
    }
    func draw(layout: Text.Layout, in context: inout GraphicsContext) {
      let whole = 0.34 + 0.07 * Double(max(0, count - 1))
      for line in layout {
        var strokes: [Int: CGRect] = [:]
        for run in line {
          guard let mark = run[Mark.self] else { continue }
          let box = run.typographicBounds.rect
          strokes[mark.nth] = strokes[mark.nth]?.union(box) ?? box
        }
        for (nth, box) in strokes {
          let k = Curve.out((drawn * whole - Double(nth) * 0.07) / 0.34)
          guard k > 0 else { continue }
          let room = box.insetBy(dx: -3, dy: box.height * 0.05)
          // (A marker leans as it is drawn, and its ends are never alike.)
          let lean = (1 - k) * room.height * 0.25
          var path = Path()
          path.move(to: CGPoint(x: room.minX + 3, y: room.minY))
          path.addLine(to: CGPoint(x: room.minX + room.width * k - 6 + lean, y: room.minY + 0.5))
          path.addQuadCurve(
            to: CGPoint(x: room.minX + room.width * k - lean, y: room.maxY - 4),
            control: CGPoint(x: room.minX + room.width * k + lean, y: room.minY + 2))
          path.addQuadCurve(
            to: CGPoint(x: room.minX + room.width * k - 5 - lean, y: room.maxY),
            control: CGPoint(x: room.minX + room.width * k - 1, y: room.maxY))
          path.addLine(to: CGPoint(x: room.minX + 7, y: room.maxY - 0.5))
          path.addQuadCurve(
            to: CGPoint(x: room.minX + 3, y: room.minY),
            control: CGPoint(x: room.minX - 1, y: room.maxY - 2))
          context.fill(path, with: .color(colour))
        }
        context.draw(line)
      }
    }
  }
}

// MARK: - What happens to what was pressed

private struct Waits: ViewModifier {
  let waits: Bool
  @State private var shows = false
  func body(content: Content) -> some View {
    content
      .overlay(alignment: .bottom) {
        if shows {
          GeometryReader { room in
            TimelineView(.animation(paused: Press.isStill)) { now in
              let t =
                Press.isStill
                ? 0.5 : now.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 1)
              LinearGradient(
                stops: [
                  .init(color: .clear, location: 0), .init(color: .primary, location: 0.6),
                  .init(color: .primary, location: 1),
                ], startPoint: .leading, endPoint: .trailing
              )
              .frame(width: 110, height: 3)
              .offset(x: -110 + (room.size.width + 110) * t)
            }
          }
          .frame(height: 3)
          // (Within its own view: the ends of a capsule are round.)
          .padding(.horizontal, 12)
          .clipped()
          .allowsHitTesting(false)
          .transition(.opacity)
        }
      }
      .allowsHitTesting(!waits)
      .task(id: waits) {
        guard waits else {
          shows = false
          return
        }
        try? await Task.sleep(for: .milliseconds(120))
        if !Task.isCancelled { shows = true }
      }
      .accessibilityValue(shows ? "Waiting" : "")
  }
}

private struct Struck: ViewModifier {
  let struck: Bool
  @Environment(\.paper) private var paper
  func body(content: Content) -> some View {
    content
      .opacity(struck ? 0.55 : 1)
      .overlay {
        Rectangle()
          .fill(paper.ink.color)
          .frame(height: 2)
          .scaleEffect(x: struck ? 1 : 0, anchor: .leading)
          .allowsHitTesting(false)
      }
      .animation(Press.isStill ? nil : .timingCurve(0.2, 0.8, 0.2, 1, duration: 0.3), value: struck)
  }
}

private struct Shakes: ViewModifier {
  let times: Int
  func body(content: Content) -> some View {
    content
      .keyframeAnimator(initialValue: 0.0, trigger: times) { view, x in
        view.offset(x: Press.isStill ? 0 : x).rotationEffect(.degrees(Press.isStill ? 0 : x * 0.12))
      } keyframes: { _ in
        KeyframeTrack {
          CubicKeyframe(-9, duration: 0.068)
          CubicKeyframe(8, duration: 0.068)
          CubicKeyframe(-5, duration: 0.068)
          CubicKeyframe(3, duration: 0.068)
          CubicKeyframe(0, duration: 0.068)
        }
      }
      .onChange(of: times) { was, now in if now > was { Cue(0, .no, .error).play() } }
  }
}

private struct Glows: ViewModifier {
  let times: Int
  @Environment(\.paper) private var paper
  struct Light {
    var opacity = 0.0
    var size = 1.06
  }
  func body(content: Content) -> some View {
    content.overlay {
      RoundedRectangle(cornerRadius: 14)
        .strokeBorder(paper.spot.color, lineWidth: 2)
        .background {
          RoundedRectangle(cornerRadius: 18).stroke(paper.spot.color.opacity(0.24), lineWidth: 6)
            .padding(-3)
        }
        .shadow(color: paper.spot.color, radius: 14)
        .padding(-6)
        .keyframeAnimator(initialValue: Light(), trigger: times) { view, light in
          view.opacity(light.opacity).scaleEffect(Press.isStill ? 1 : light.size)
        } keyframes: { _ in
          KeyframeTrack(\.opacity) {
            CubicKeyframe(1, duration: 0.34)
            LinearKeyframe(1, duration: 0.8)
            CubicKeyframe(0, duration: 0.76)
          }
          KeyframeTrack(\.size) {
            CubicKeyframe(1, duration: 0.34)
            LinearKeyframe(1, duration: 1.56)
          }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
  }
}

extension View {
  /// Ink along the foot of what was pressed, from 120 ms on. It takes no second press.
  func waits(_ waits: Bool) -> some View { modifier(Waits(waits: waits)) }
  /// A line that is being taken away.
  func struck(_ struck: Bool) -> some View { modifier(Struck(struck: struck)) }
  /// It shakes its head, each time the number grows.
  func shakes(_ times: Int) -> some View { modifier(Shakes(times: times)) }
  /// A light around what changed, each time the number changes.
  func glows(_ times: Int) -> some View { modifier(Glows(times: times)) }
  /// The glass over what is under the finger. `at` is in the view's own coordinates; nil takes it away.
  /// `lens` draws what is seen in it, for that place and the size of the whole view.
  func loupe<Lens: View>(
    at: CGPoint?, name: String, @ViewBuilder lens: @escaping (CGPoint, CGSize) -> Lens
  ) -> some View { modifier(LoupeGlass(at: at, name: name, lens: lens)) }
}
