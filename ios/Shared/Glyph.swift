import SwiftUI

/// Feed's own signs: lines of 1.8 in a box of 24.
nonisolated enum Sign: String, CaseIterable, Sendable {
  case paper, stack, grid, pen, back, more, settings, find, close, bin, copy, lead, clock, check,
    right, mic, face, wire, globe, down

  var lines: String {
    switch self {
    case .paper:
      "M5 5h11v14H7a2 2 0 0 1-2-2zM16 9h3v8a2 2 0 0 1-2 2M8 9h5M8 12.500h5M8 16h3"
    case .stack:
      "M8 4h11v13H8zM5 7v13h11M11 8h5M11 11.500h5"
    case .grid:
      "M4.500 4.500h15v15h-15zM9.500 4.500v15M14.500 4.500v15M4.500 9.500h15M4.500 14.500h15"
    case .pen:
      "M4 20l1-4L16.500 4.500l3 3L8 19zM14 7l3 3"
    case .back:
      "M14.500 5l-7 7 7 7"
    case .more:
      "M6 12h.01M12 12h.01M18 12h.01"
    case .settings:
      "M4 8h9M17 8h3M4 16h3M11 16h9M15 5.800a2.200 2.200 0 1 0 .01 0M9 13.800a2.200 2.200 0 1 0 .01 0"
    case .find:
      "M10.500 4.500a6 6 0 1 0 .01 0M15 15l5 5"
    case .close:
      "M6 6l12 12M18 6L6 18"
    case .bin:
      "M5 7h14M9 7V4.500h6V7M7 7l1 12.500h8L17 7"
    case .copy:
      "M10.500 8h9.500v12h-9.500zM16 5V4H4v12h3"
    case .lead:
      "M12 19V6M6 11.500L12 5.500l6 6M5 3h14"
    case .clock:
      "M12 4a8 8 0 1 0 .01 0M12 8v4.500l3 2"
    case .check:
      "M5 13l4.500 4.500L19 7"
    case .right:
      "M9 5l7 7-7 7"
    case .mic:
      "M12 3.500a2.500 2.500 0 0 1 2.500 2.500v5a2.500 2.500 0 0 1-5 0V6A2.500 2.500 0 0 1 12 3.500M6 11a6 6 0 0 0 12 0M12 17v3.500"
    case .face:
      "M4 8V5.500A1.500 1.500 0 0 1 5.500 4H8M16 4h2.500A1.500 1.500 0 0 1 20 5.500V8M20 16v2.500a1.500 1.500 0 0 1-1.500 1.500H16M8 20H5.500A1.500 1.500 0 0 1 4 18.500V16M9 9v1.500M15 9v1.500M12 9v4h-1M9 15.500q3 2 6 0"
    case .wire:
      "M3 9h18M3 13h18"
    case .globe:
      "M12 4a8 8 0 1 0 .01 0M4 12h16M12 4q5 8 0 16q-5-8 0-16"
    case .down:
      "M5 9l7 7 7-7"
    }
  }

  static let paths: [Sign: Path] = Dictionary(
    uniqueKeysWithValues: allCases.map { ($0, Path(drawn: $0.lines)) })
}

struct Glyph: View {
  let sign: Sign
  @ScaledMetric(relativeTo: .body) private var side: CGFloat

  init(_ sign: Sign, _ size: CGFloat = 22) {
    self.sign = sign
    _side = ScaledMetric(wrappedValue: size, relativeTo: .body)
  }

  var body: some View {
    GlyphShape(sign: sign)
      .frame(width: min(side, 44), height: min(side, 44))
      .accessibilityHidden(true)
  }
}

nonisolated struct GlyphShape: Shape {
  let sign: Sign

  func path(in rect: CGRect) -> Path {
    let scale = min(rect.width, rect.height) / 24
    let path = (Sign.paths[sign] ?? Path()).applying(
      CGAffineTransform(translationX: rect.minX, y: rect.minY).scaledBy(x: scale, y: scale))
    return path.strokedPath(
      StrokeStyle(
        lineWidth: (sign == .more ? 3 : 1.8) * scale, lineCap: .round, lineJoin: .round))
  }
}

nonisolated extension Path {
  /// The lines of an SVG path: what Feed's signs use of it (M L H V C S Q A Z, both cases).
  init(drawn text: String) {
    self.init()
    var read = PathWords(text)
    var at = CGPoint.zero
    var start = CGPoint.zero
    var bend: CGPoint?
    var word: Character = "M"
    while let next = read.word(after: word) {
      word = next
      let own = word.isLowercase
      let from = own ? at : .zero
      func point() -> CGPoint {
        let x = read.number()
        return CGPoint(x: from.x + x, y: from.y + read.number())
      }
      var nextBend: CGPoint?
      switch word.lowercased() {
      case "m":
        at = point()
        start = at
        move(to: at)
        word = own ? "l" : "L"
      case "l":
        at = point()
        addLine(to: at)
      case "h":
        at.x = from.x + read.number()
        addLine(to: at)
      case "v":
        at.y = from.y + read.number()
        addLine(to: at)
      case "c", "s":
        let first =
          word.lowercased() == "c"
          ? point() : CGPoint(x: 2 * at.x - (bend ?? at).x, y: 2 * at.y - (bend ?? at).y)
        let second = point()
        at = point()
        addCurve(to: at, control1: first, control2: second)
        nextBend = second
      case "q":
        let first = point()
        at = point()
        addQuadCurve(to: at, control: first)
      case "a":
        let radii = CGSize(width: read.number(), height: read.number())
        let turn = read.number()
        let large = read.flag()
        let sweep = read.flag()
        let to = point()
        arc(from: at, to: to, radii: radii, turn: turn * .pi / 180, large: large, sweep: sweep)
        at = to
      default:
        closeSubpath()
        at = start
      }
      bend = nextBend
    }
  }

  private mutating func arc(
    from: CGPoint, to: CGPoint, radii: CGSize, turn: CGFloat, large: Bool, sweep: Bool
  ) {
    guard from != to, radii.width > 0, radii.height > 0 else { return addLine(to: to) }
    let (c, s) = (cos(turn), sin(turn))
    let half = CGPoint(x: (from.x - to.x) / 2, y: (from.y - to.y) / 2)
    let p = CGPoint(x: c * half.x + s * half.y, y: -s * half.x + c * half.y)
    let grow = max(
      1,
      (p.x * p.x / (radii.width * radii.width) + p.y * p.y / (radii.height * radii.height))
        .squareRoot())
    let (rx, ry) = (radii.width * grow, radii.height * grow)
    let under = rx * rx * p.y * p.y + ry * ry * p.x * p.x
    let root = max(0, (rx * rx * ry * ry - under) / under).squareRoot() * (large == sweep ? -1 : 1)
    let m = CGPoint(x: root * rx * p.y / ry, y: -root * ry * p.x / rx)
    let middle = CGPoint(
      x: c * m.x - s * m.y + (from.x + to.x) / 2, y: s * m.x + c * m.y + (from.y + to.y) / 2)
    let begin = atan2((p.y - m.y) / ry, (p.x - m.x) / rx)
    var span = atan2((-p.y - m.y) / ry, (-p.x - m.x) / rx) - begin
    if sweep, span <= 0 { span += 2 * .pi }
    if !sweep, span >= 0 { span -= 2 * .pi }
    let parts = max(1, Int((abs(span) / (.pi / 2)).rounded(.up)))
    let step = span / CGFloat(parts)
    let pull = 4 / 3 * tan(step / 4)
    func on(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
      CGPoint(x: middle.x + c * rx * x - s * ry * y, y: middle.y + s * rx * x + c * ry * y)
    }
    for part in 0..<parts {
      let a = begin + step * CGFloat(part)
      let b = a + step
      addCurve(
        to: on(cos(b), sin(b)),
        control1: on(cos(a) - pull * sin(a), sin(a) + pull * cos(a)),
        control2: on(cos(b) + pull * sin(b), sin(b) - pull * cos(b)))
    }
  }
}

nonisolated private struct PathWords {
  private let all: [UInt8]
  private var at = 0

  init(_ text: String) { all = Array(text.utf8) }

  private mutating func skip() {
    while at < all.count, all[at] == 0x20 || all[at] == 0x2C || all[at] == 0x0A { at += 1 }
  }

  /// The next command, or the same once more when numbers follow it.
  mutating func word(after last: Character) -> Character? {
    skip()
    guard at < all.count else { return nil }
    let sign = Character(UnicodeScalar(all[at]))
    guard sign.isLetter else { return last.lowercased() == "z" ? nil : last }
    at += 1
    return sign
  }

  mutating func flag() -> Bool {
    skip()
    guard at < all.count else { return false }
    at += 1
    return all[at - 1] == 0x31
  }

  mutating func number() -> CGFloat {
    skip()
    let from = at
    var dot = false
    while at < all.count {
      let sign = all[at]
      if sign == 0x2D, at > from { break }
      if sign == 0x2E {
        if dot { break }
        dot = true
      } else if sign != 0x2D, !(0x30...0x39).contains(sign) {
        break
      }
      at += 1
    }
    guard at > from else {
      at += 1
      return 0
    }
    return CGFloat(Double(String(decoding: all[from..<at], as: UTF8.self)) ?? 0)
  }
}
