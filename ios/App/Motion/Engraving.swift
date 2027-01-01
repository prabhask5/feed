import SwiftUI
import UIKit

/// Which colour of the page a part of a drawing has.
nonisolated enum Ink: Hashable, Sendable {
  case picture, picturePaper, paper, ink, spot
  case fixed(Hue)
  /// Dots of the picture's ink, or on the lock of the spot: three sizes.
  case dots(Int)
}

/// Feed's line drawings, as they are drawn for the web. They are read once, and each part that moves has a name.
nonisolated final class Engraving: Sendable {
  nonisolated struct Look: Sendable {
    var fill: Ink? = .ink
    var stroke: Ink?
    var width: CGFloat = 1
    var isRound = false
    var isJoinedRound = false
    /// Its outline lies under it.
    var outlineFirst = false
    var opacity = 1.0
  }
  nonisolated indirect enum Part: Sendable {
    case shape(Path, CGRect, Look, names: [String], at: CGAffineTransform, delay: Double)
    case group([Part], names: [String], at: CGAffineTransform, clip: Path?, delay: Double)
  }

  let box: CGRect
  let parts: [Part]
  let isLock: Bool

  static let lock = Engraving("art-lock", isLock: true)
  static let all: [String: Engraving] = Dictionary(
    uniqueKeysWithValues: ["stand", "rack", "under", "clues", "hole", "ink", "way"].map {
      ($0, Engraving("art-" + $0))
    })

  init(_ file: String, isLock: Bool = false) {
    let reader = Reader()
    if let url = Bundle.main.url(forResource: file, withExtension: "svg"),
      let parser = XMLParser(contentsOf: url)
    {
      parser.delegate = reader
      parser.parse()
    }
    let root = reader.svg ?? Node("svg", [:])
    let view = (root.values["viewBox"] ?? "0 0 1 1").split(separator: " ").compactMap { Double($0) }
    box =
      view.count == 4
      ? CGRect(x: view[0], y: view[1], width: view[2], height: view[3])
      : .init(x: 0, y: 0, width: 1, height: 1)
    self.isLock = isLock
    var named: [String: Node] = [:]
    func name(_ node: Node) {
      if let id = node.values["id"] { named[id] = node }
      node.children.forEach(name)
    }
    name(root)
    parts = root.children.compactMap { Self.part($0, Look(), named, isLock) }
  }

  // MARK: - Reading

  nonisolated private final class Node {
    let name: String
    let values: [String: String]
    var children: [Node] = []
    init(_ name: String, _ values: [String: String]) {
      self.name = name
      self.values = values
    }
    var names: [String] { (values["class"] ?? "").split(separator: " ").map(String.init) }
    func number(_ key: String) -> CGFloat { CGFloat(Double(values[key] ?? "") ?? 0) }
  }
  nonisolated private final class Reader: NSObject, XMLParserDelegate {
    private(set) var svg: Node?
    private var open: [Node] = []
    func parser(
      _ parser: XMLParser, didStartElement name: String, namespaceURI: String?,
      qualifiedName: String?,
      attributes: [String: String]
    ) {
      let node = Node(name, attributes)
      open.last?.children.append(node)
      if svg == nil { svg = node }
      open.append(node)
    }
    func parser(
      _ parser: XMLParser, didEndElement name: String, namespaceURI: String?, qualifiedName: String?
    ) {
      open.removeLast()
    }
  }

  private static func ink(_ text: String, _ named: [String: Node]) -> Ink? {
    switch text {
    case "none": return nil
    case "var(--picture)": return .picture
    case "var(--picture-paper)": return .picturePaper
    case "var(--paper)": return .paper
    case "var(--spot)": return .spot
    case "var(--ink)", "currentColor": return .ink
    default: break
    }
    if text.hasPrefix("#"), let hex = UInt32(text.dropFirst(), radix: 16) {
      return .fixed(Hue(hex))
    }
    if text.hasPrefix("url(#"),
      let dots = named[String(text.dropFirst(5).dropLast())]?.children.first
    {
      let r = dots.number("r")
      return .dots(r < 1 ? 0 : r < 1.5 ? 1 : 2)
    }
    return .ink
  }

  private static func look(_ node: Node, _ was: Look, _ named: [String: Node], _ isLock: Bool)
    -> Look
  {
    var look = was
    if let fill = node.values["fill"] { look.fill = ink(fill, named) }
    if let stroke = node.values["stroke"] { look.stroke = ink(stroke, named) }
    if node.values["stroke-width"] != nil { look.width = node.number("stroke-width") }
    if let cap = node.values["stroke-linecap"] { look.isRound = cap == "round" }
    if let join = node.values["stroke-linejoin"] { look.isJoinedRound = join == "round" }
    if let solid = Double(node.values["opacity"] ?? "") { look.opacity = solid }
    if node.values["paint-order"] != nil { look.outlineFirst = true }
    for name in node.names {
      switch (isLock, name) {
      case (false, "inked-shape"): look.fill = .picture
      case (false, "paper-shape"): look.fill = .picturePaper
      case (false, "ink-line"): (look.fill, look.stroke, look.isRound) = (nil, .picture, true)
      case (false, "paper-line"):
        (look.fill, look.stroke, look.isRound) = (nil, .picturePaper, true)
      case (false, "flat"): look.isRound = false
      case (false, "edged"): look.stroke = .picture
      case (false, "outlined"): (look.stroke, look.outlineFirst) = (.picturePaper, true)
      case (true, "slat"): (look.fill, look.stroke, look.width) = (.spot, .spot, 2)
      case (true, "twine"): (look.fill, look.stroke, look.width) = (nil, .spot, 4)
      case (true, "sheet-fill"): look.fill = .paper
      case (true, "ink-fill"): look.fill = .ink
      case (true, "ink"): (look.fill, look.stroke) = (nil, .ink)
      case (true, "hangs"), (true, "bundle"), (true, "scallop"):
        (look.fill, look.stroke, look.width) = (
          node.values["data-dark"] == nil ? .paper : .ink, .ink, 2
        )
      case (true, "edged"): (look.fill, look.stroke, look.width) = (.ink, .paper, 2)
      case (true, "edge"): (look.fill, look.stroke) = (nil, .paper)
      case (true, "tail"): (look.fill, look.stroke, look.width, look.isRound) = (nil, .ink, 8, true)
      default: break
      }
    }
    return look
  }

  private static func part(_ node: Node, _ was: Look, _ named: [String: Node], _ isLock: Bool)
    -> Part?
  {
    let look = Self.look(node, was, named, isLock)
    var at = transform(node.values["transform"] ?? "")
    let style = node.values["style"] ?? ""
    let delay =
      style.hasPrefix("animation-delay:")
      ? (Double(style.dropFirst(16).dropLast(2)) ?? 0) / 1000 : 0
    var names = node.names
    // (The cat's shut eyes: they have no name of their own.)
    if isLock, names == ["edge"], node.values["stroke-width"] == "1.8" { names.append("shut") }
    var path = Path()
    switch node.name {
    case "path": path = Self.path(node.values["d"] ?? "")
    case "rect":
      let r = node.number("rx")
      let box = CGRect(
        x: node.number("x"), y: node.number("y"), width: node.number("width"),
        height: node.number("height"))
      path = r > 0 ? Path(roundedRect: box, cornerRadius: min(r, box.height / 2)) : Path(box)
    case "circle":
      let r = node.number("r")
      path = Path(
        ellipseIn: CGRect(
          x: node.number("cx") - r, y: node.number("cy") - r, width: r * 2, height: r * 2))
    case "ellipse":
      let (x, y) = (node.number("rx"), node.number("ry"))
      path = Path(
        ellipseIn: CGRect(
          x: node.number("cx") - x, y: node.number("cy") - y, width: x * 2, height: y * 2))
    case "g", "svg", "use":
      var children = node.children
      if node.name == "use" {
        let id = (node.values["href"] ?? node.values["xlink:href"] ?? "").dropFirst()
        children = named[String(id)]?.children ?? []
        at = CGAffineTransform(translationX: node.number("x"), y: node.number("y")).concatenating(
          at)
      }
      var clip: Path?
      if let text = node.values["clip-path"],
        let shape = named[String(text.dropFirst(5).dropLast())]?.children.first
      {
        clip = Self.path(shape.values["d"] ?? "")
      }
      let inside = children.compactMap { part($0, look, named, isLock) }
      return .group(inside, names: names, at: at, clip: clip, delay: delay)
    default: return nil
    }
    let bounds = path.boundingRect.insetBy(dx: -look.width, dy: -look.width)
    return .shape(path, bounds, look, names: names, at: at, delay: delay)
  }

  private static func numbers(_ text: Substring) -> [CGFloat] {
    var all: [CGFloat] = []
    var now = ""
    func end() {
      if let number = Double(now) { all.append(CGFloat(number)) }
      now = ""
    }
    for letter in text {
      switch letter {
      case "0"..."9": now.append(letter)
      case ".":
        if now.contains(".") { end() }
        now.append(letter)
      case "-":
        end()
        now = "-"
      default: end()
      }
    }
    end()
    return all
  }

  private static func transform(_ text: String) -> CGAffineTransform {
    var all = CGAffineTransform.identity
    for one in text.split(separator: ")") {
      let halves = one.split(separator: "(")
      guard halves.count == 2 else { continue }
      let n = numbers(halves[1])
      guard let first = n.first else { continue }
      let next: CGAffineTransform
      switch halves[0].trimmingCharacters(in: .whitespaces.union(.init(charactersIn: ","))) {
      case "translate": next = .init(translationX: first, y: n.count > 1 ? n[1] : 0)
      case "scale": next = .init(scaleX: first, y: n.count > 1 ? n[1] : first)
      case "rotate":
        let (x, y) = n.count > 2 ? (n[1], n[2]) : (0, 0)
        next = CGAffineTransform(translationX: x, y: y).rotated(by: first * .pi / 180).translatedBy(
          x: -x, y: -y)
      default: continue
      }
      all = next.concatenating(all)
    }
    return all
  }

  static func path(_ text: String) -> Path {
    var path = Path()
    var (at, start, handle) = (CGPoint.zero, CGPoint.zero, CGPoint?.none)
    var pieces: [(Character, Substring)] = []
    var from = text.startIndex
    for i in text.indices where text[i].isLetter {
      if let last = pieces.indices.last { pieces[last].1 = text[text.index(after: from)..<i] }
      pieces.append((text[i], ""))
      from = i
    }
    if let last = pieces.indices.last { pieces[last].1 = text[text.index(after: from)...] }
    for (letter, rest) in pieces {
      let isNear = letter.isLowercase
      let n = numbers(rest)
      var i = 0
      func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
        isNear ? CGPoint(x: at.x + x, y: at.y + y) : CGPoint(x: x, y: y)
      }
      switch letter.lowercased() {
      case "m", "l":
        while i + 1 < n.count {
          at = point(n[i], n[i + 1])
          if letter.lowercased() == "m", i == 0 {
            path.move(to: at)
            start = at
          } else {
            path.addLine(to: at)
          }
          i += 2
        }
      case "h":
        for x in n {
          at.x = isNear ? at.x + x : x
          path.addLine(to: at)
        }
      case "v":
        for y in n {
          at.y = isNear ? at.y + y : y
          path.addLine(to: at)
        }
      case "c":
        while i + 5 < n.count {
          let (a, b, c) = (
            point(n[i], n[i + 1]), point(n[i + 2], n[i + 3]), point(n[i + 4], n[i + 5])
          )
          path.addCurve(to: c, control1: a, control2: b)
          (at, handle) = (c, b)
          i += 6
        }
      case "s":
        while i + 3 < n.count {
          let a = handle.map { CGPoint(x: 2 * at.x - $0.x, y: 2 * at.y - $0.y) } ?? at
          let (b, c) = (point(n[i], n[i + 1]), point(n[i + 2], n[i + 3]))
          path.addCurve(to: c, control1: a, control2: b)
          (at, handle) = (c, b)
          i += 4
        }
      case "q":
        while i + 3 < n.count {
          let (a, b) = (point(n[i], n[i + 1]), point(n[i + 2], n[i + 3]))
          path.addQuadCurve(to: b, control: a)
          (at, handle) = (b, a)
          i += 4
        }
      case "t":
        while i + 1 < n.count {
          let a = handle.map { CGPoint(x: 2 * at.x - $0.x, y: 2 * at.y - $0.y) } ?? at
          let b = point(n[i], n[i + 1])
          path.addQuadCurve(to: b, control: a)
          (at, handle) = (b, a)
          i += 2
        }
      case "a":
        while i + 6 < n.count {
          let to = point(n[i + 5], n[i + 6])
          arc(
            &path, from: at, to: to, rx: n[i], ry: n[i + 1], isLarge: n[i + 3] != 0,
            isRight: n[i + 4] != 0)
          at = to
          i += 7
        }
      case "z":
        path.closeSubpath()
        at = start
      default: break
      }
      if !["c", "s", "q", "t"].contains(letter.lowercased()) { handle = nil }
    }
    return path
  }

  /// A piece of an upright ellipse between two points.
  private static func arc(
    _ path: inout Path, from: CGPoint, to: CGPoint, rx: CGFloat, ry: CGFloat, isLarge: Bool,
    isRight: Bool
  ) {
    guard rx > 0, ry > 0, from != to else { return path.addLine(to: to) }
    // (As a circle of 1: there its middle is easy to find.)
    let (p, q) = (CGPoint(x: from.x / rx, y: from.y / ry), CGPoint(x: to.x / rx, y: to.y / ry))
    let (dx, dy) = (q.x - p.x, q.y - p.y)
    let apart = (dx * dx + dy * dy).squareRoot()
    let r = max(1, apart / 2)
    let high = max(0, r * r - apart * apart / 4).squareRoot() * (isLarge == isRight ? -1 : 1)
    let c = CGPoint(x: (p.x + q.x) / 2 - dy / apart * high, y: (p.y + q.y) / 2 + dx / apart * high)
    let a = atan2(p.y - c.y, p.x - c.x)
    var turn = atan2(q.y - c.y, q.x - c.x) - a
    if isRight, turn < 0 { turn += 2 * .pi }
    if !isRight, turn > 0 { turn -= 2 * .pi }
    let steps = max(1, Int((abs(turn) / (.pi / 2)).rounded(.up)))
    let step = turn / CGFloat(steps)
    let k = 4 / 3 * tan(step / 4)
    for i in 0..<steps {
      let (u, v) = (a + step * CGFloat(i), a + step * CGFloat(i + 1))
      func at(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
        CGPoint(x: (c.x + r * x) * rx, y: (c.y + r * y) * ry)
      }
      path.addCurve(
        to: at(cos(v), sin(v)), control1: at(cos(u) - k * sin(u), sin(u) + k * cos(u)),
        control2: at(cos(v) + k * sin(v), sin(v) - k * cos(v)))
    }
  }
}

// MARK: - Drawing it

/// Dots as a pattern: made once for each colour and size.
final class Dots {
  static let shared = Dots()
  private struct Key: Hashable {
    let size: Int
    let hue: Hue
  }
  private var made: [Key: Image] = [:]
  func image(_ size: Int, _ hue: Hue) -> Image {
    let key = Key(size: size, hue: hue)
    if let was = made[key] { return was }
    if made.count > 24 { made = [:] }
    let r: CGFloat = [0.75, 1.25, 1.75][min(2, max(0, size))]
    let format = UIGraphicsImageRendererFormat()
    format.scale = 4
    let tile = UIGraphicsImageRenderer(size: CGSize(width: 6, height: 6), format: format).image {
      _ in
      UIColor(hue.color).setFill()
      for at in [1.5, 4.5] {
        UIBezierPath(ovalIn: CGRect(x: at - r, y: at - r, width: r * 2, height: r * 2)).fill()
      }
    }
    let image = Image(uiImage: tile)
    made[key] = image
    return image
  }
}

/// Where a part that has a name is at a moment.
struct Pose {
  var at = CGAffineTransform.identity
  var opacity = 1.0
  static let hidden = Pose(opacity: 0)
  static func turned(
    _ degrees: Double, about p: CGPoint = .zero, size: CGSize = CGSize(width: 1, height: 1)
  ) -> Pose {
    Pose(
      at: CGAffineTransform(translationX: p.x, y: p.y).rotated(by: degrees * .pi / 180).scaledBy(
        x: size.width, y: size.height
      )
      .translatedBy(x: -p.x, y: -p.y))
  }
}

extension Engraving {
  /// Draws it as wide as `size`. `pose`: where the parts with these names are now; nil, where they were drawn.
  func draw(
    in context: GraphicsContext, size: CGSize, paper: Paper,
    pose: (_ names: [String], _ nth: Int, _ delay: Double) -> Pose?
  ) {
    let scale = max(size.width / box.width, size.height / box.height)
    var context = context
    context.clip(to: Path(CGRect(origin: .zero, size: size)))
    context.translateBy(
      x: (size.width - box.width * scale) / 2, y: (size.height - box.height * scale) / 2)
    context.scaleBy(x: scale, y: scale)
    context.translateBy(x: -box.minX, y: -box.minY)
    let seen = box.insetBy(dx: -8, dy: -8)
    var counts: [String: Int] = [:]

    func shading(_ ink: Ink) -> GraphicsContext.Shading {
      switch ink {
      case .picture: .color(paper.picture.color)
      case .picturePaper: .color(paper.picturePaper.color)
      case .paper: .color(paper.paper.color)
      case .ink: .color(paper.ink.color)
      case .spot: .color(paper.spot.color)
      case .fixed(let hue): .color(hue.color)
      case .dots(let size):
        .tiledImage(Dots.shared.image(size, isLock ? paper.spot : paper.picture))
      }
    }
    func draw(_ parts: [Part], _ context: GraphicsContext, _ place: CGAffineTransform) {
      for part in parts {
        switch part {
        case .shape(let path, let bounds, let look, let names, let at, let delay):
          var context = context
          var place = at.concatenating(place)
          context.concatenate(at)
          if !names.isEmpty {
            let key = names[names.count - 1]
            let nth = counts[key, default: 0]
            counts[key] = nth + 1
            if let now = pose(names, nth, delay) {
              guard now.opacity > 0 else { continue }
              context.opacity = now.opacity
              context.concatenate(now.at)
              place = now.at.concatenating(place)
            }
          }
          guard bounds.applying(place).intersects(seen) else { continue }
          if look.opacity < 1 { context.opacity *= look.opacity }
          let line = StrokeStyle(
            lineWidth: look.width, lineCap: look.isRound ? .round : .butt,
            lineJoin: look.isJoinedRound ? .round : .miter)
          if look.outlineFirst, let stroke = look.stroke {
            context.stroke(path, with: shading(stroke), style: line)
          }
          if let fill = look.fill { context.fill(path, with: shading(fill)) }
          if !look.outlineFirst, let stroke = look.stroke {
            context.stroke(path, with: shading(stroke), style: line)
          }
        case .group(let parts, let names, let at, let clip, let delay):
          var context = context
          var place = at.concatenating(place)
          context.concatenate(at)
          if let clip { context.clip(to: clip) }
          if !names.isEmpty, let now = pose(names, 0, delay) {
            guard now.opacity > 0 else { continue }
            context.opacity = now.opacity
            context.concatenate(now.at)
            place = now.at.concatenating(place)
          }
          draw(parts, context, place)
        }
      }
    }
    draw(parts, context, .identity)
  }
}
