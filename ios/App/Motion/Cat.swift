import SwiftUI

/// The cat, and the places it is found in.
struct CatPicture: View {
  enum Kind: String, CaseIterable { case stand, rack, under, clues, hole, ink, way }
  let kind: Kind
  let paper: Paper
  @State private var since = Date()
  @State private var isSeen = true
  init(_ kind: Kind, paper: Paper) {
    self.kind = kind
    self.paper = paper
  }

  var body: some View {
    let drawing = Engraving.all[kind.rawValue]
    let box = drawing?.box.size ?? CGSize(width: 342, height: 206)
    TimelineView(.animation(minimumInterval: 1 / 30, paused: !isSeen || Press.isStill)) { now in
      Canvas { context, size in
        let t = Press.isStill ? 20 : now.date.timeIntervalSince(since)
        drawing?.draw(in: context, size: size, paper: paper) { names, nth, delay in
          kind == .way ? Self.onTheWay(names, nth, t) : Self.moved(names, delay, t)
        }
      }
    }
    .aspectRatio(box.width / box.height, contentMode: .fit)
    .onAppear { isSeen = true }
    .onDisappear { isSeen = false }
    .accessibilityHidden(true)
  }

  /// To and fro: from 0 to 1 in `length`, and back.
  static func swing(_ t: Double, _ length: Double) -> Double {
    0.5 - 0.5 * cos(t / length * .pi)
  }
  static func blink(_ t: Double, about p: CGPoint) -> Pose {
    let at = t.truncatingRemainder(dividingBy: 4.3) / 4.3
    let shut = max(0, 1 - abs(at - 0.97) / 0.03)
    return .turned(0, about: p, size: CGSize(width: 1, height: 1 - 0.92 * shut))
  }
  /// Keys at shares of a round, with soft ways between them.
  static func keys(_ t: Double, _ length: Double, _ keys: [(Double, Double)]) -> Double {
    let at = t.truncatingRemainder(dividingBy: length) / length
    guard let next = keys.firstIndex(where: { $0.0 > at }), next > 0 else {
      return keys.last?.1 ?? 0
    }
    let (a, b) = (keys[next - 1], keys[next])
    return Curve.mix(a.1, b.1, Curve.soft(Curve.part(at, a.0, b.0)))
  }

  private static func moved(_ names: [String], _ delay: Double, _ t: Double) -> Pose? {
    for name in names {
      switch name {
      case "sway": return .turned(Curve.mix(-7, 9, swing(t, 3.4)))
      case "breathe": return .turned(0, size: CGSize(width: 1, height: 1 + 0.045 * swing(t, 1.9)))
      case "flap":
        let k = swing(t, 2.7)
        var pose = Pose.turned(Curve.mix(-5, 5, k), about: CGPoint(x: 0, y: -4))
        pose.at = CGAffineTransform(
          a: 1, b: 0, c: tan(Curve.mix(-3, 4, k) * .pi / 180), d: 1, tx: 0, ty: 0
        ).concatenating(pose.at)
        return pose
      case "paw":
        let k = Curve.past(Curve.part(t, delay, delay + 0.22))
        return t < delay ? .hidden : .turned(0, size: CGSize(width: k, height: k))
      case "blinks": return blink(t, about: CGPoint(x: 0, y: -66))
      case "looks-about":
        return Pose(
          at: CGAffineTransform(
            translationX: keys(
              t, 5.6,
              [
                (0, -2.4), (0.18, -2.4), (0.22, 2.4), (0.46, 2.4), (0.5, 0), (0.78, 0),
                (0.84, -2.4), (1, -2.4),
              ]),
            y: 0.5))
      case "looks-guilty":
        return Pose(
          at: CGAffineTransform(
            translationX: keys(
              t, 6, [(0, -2), (0.46, -2), (0.52, 2), (0.72, 2), (0.8, -2), (1, -2)]), y: 0.8))
      case "peeks":
        let x = keys(
          t, 5.6,
          [(0, -5), (0.18, -5), (0.24, 5), (0.46, 5), (0.52, 0), (0.78, 0), (0.84, -5), (1, -5)])
        var pose = Pose.turned(x * 0.6)
        pose.at = pose.at.concatenating(
          CGAffineTransform(translationX: x, y: 2 - 5 * max(0, 1 - abs(x) / 5)))
        return pose
      case "turns-away":
        return .turned(
          keys(t, 6, [(0, 7), (0.46, 7), (0.52, -4), (0.72, -4), (0.8, 7), (1, 7)]),
          about: CGPoint(x: 0, y: -50))
      case "spills":
        let k = Curve.out(t / 1.5)
        return .turned(
          0, about: CGPoint(x: 96, y: 172),
          size: CGSize(width: 0.12 + 0.88 * k, height: 0.2 + 0.8 * k))
      case "tips": return .turned(-86 * (1 - Curve.past(t / 0.7)), about: CGPoint(x: 22, y: 14))
      case "drips":
        let k = (t - 1.4).truncatingRemainder(dividingBy: 2.8) / 2.8
        guard t > 1.4, k < 0.5 else { return .hidden }
        return Pose(
          at: CGAffineTransform(translationX: 0, y: Curve.fall(k * 2) * 24),
          opacity: 1 - Curve.part(k, 0.4, 0.5))
      default: continue
      }
    }
    return nil
  }

  /// Papers go by on a line, and it bats at two of them.
  private static func onTheWay(_ names: [String], _ nth: Int, _ t: Double) -> Pose? {
    for name in names.reversed() {
      switch name {
      case "line":
        return Pose(
          at: CGAffineTransform(
            translationX: -512 * (t / 9.6).truncatingRemainder(dividingBy: 1), y: 0))
      case "s0", "s2":
        let early = name == "s0" ? 1.74 : 6.54
        return .turned(
          keys(
            t + early, 9.6,
            [
              (0, -2), (0.3, 2), (0.6, -2), (0.63, 17), (0.67, -13), (0.71, 9), (0.76, -6),
              (0.82, 4), (0.9, -3), (1, -2),
            ]))
      case "s1", "s3":
        return .turned(Curve.mix(-2.6, 2.6, swing(t + (name == "s1" ? 1 : 1.9), 2.7)))
      case "paw":
        let at = (t + 1.91).truncatingRemainder(dividingBy: 4.8) / 4.8
        guard at > 0.2, at < 0.39 else { return .hidden }
        let turn = keys(
          t + 1.91, 4.8,
          [
            (0, -68), (0.2, -68), (0.24, -34), (0.27, 24), (0.31, 4), (0.37, 4), (0.39, -68),
            (1, -68),
          ])
        let size = keys(
          t + 1.91, 4.8,
          [
            (0, 0.55), (0.2, 0.55), (0.24, 1), (0.27, 1.2), (0.31, 1.08), (0.37, 1), (0.39, 0.55),
            (1, 0.55),
          ])
        return .turned(
          turn, about: CGPoint(x: -13, y: -10), size: CGSize(width: size, height: size))
      case "follows":
        return Pose(
          at: CGAffineTransform(
            translationX: keys(t, 2.4, [(0, 2.6), (0.84, -2.6), (0.94, 2.6), (1, 2.6)]), y: -1.6))
      case "head":
        return .turned(keys(t, 2.4, [(0, 5), (0.84, -5), (1, 5)]), about: CGPoint(x: 0, y: -52))
      case "tail": return .turned(Curve.mix(-7, 9, swing(t, 1.7)), about: CGPoint(x: 22, y: -3))
      case "blinks": return blink(t, about: CGPoint(x: 0, y: -66))
      default: continue
      }
    }
    return nil
  }
}

/// The stand of the lock: its shutter runs up slat by slat, and the cat hears it.
struct LockPicture: View {
  enum Cat { case asleep, awake, gone }
  /// 0: shut, 1: open. Change it in an animation.
  var open: Double
  var cat: Cat
  let paper: Paper
  @State private var since = Date()
  @State private var left: Date?
  @State private var heard: Date?
  @State private var isSeen = true

  private func drawing(_ now: Date) -> LockDrawing {
    let still = Press.isStill
    var gone = cat == .gone ? 1.0 : 0
    if let left, !still { gone = now.timeIntervalSince(left) }
    var stretched = 1.0
    if let heard { stretched = now.timeIntervalSince(heard) / 0.36 }
    return LockDrawing(
      open: open, cat: cat, paper: paper, t: still ? 0 : now.timeIntervalSince(since), gone: gone,
      stretched: stretched)
  }

  var body: some View {
    let isQuick = left != nil || heard != nil
    let step: Double = isQuick ? 1.0 / 60 : 1.0 / 30
    let rests: Bool = !isSeen || Press.isStill
    TimelineView(.animation(minimumInterval: step, paused: rests)) { now in drawing(now.date) }
      .aspectRatio(402 / 286, contentMode: .fit)
      .onChange(of: cat) { _, now in left = now == .gone ? Date() : nil }
      .onChange(of: open) { was, now in if now > was, now < 1 { heard = Date() } }
      .onAppear { isSeen = true }
      .onDisappear { isSeen = false }
      .accessibilityHidden(true)
  }
}

private struct LockDrawing: View, @MainActor Animatable {
  var open: Double
  let cat: LockPicture.Cat
  let paper: Paper
  let t: Double
  /// Seconds since the cat began to leave, and how far it has stretched.
  let gone: Double
  let stretched: Double
  var animatableData: Double {
    get { open }
    set { open = newValue }
  }
  private static let slats = 14.0

  var body: some View {
    Canvas { context, size in
      Engraving.lock.draw(in: context, size: size, paper: paper) { names, nth, _ in
        for name in names {
          switch name {
          case "shutter": return Pose(at: CGAffineTransform(translationX: 0, y: -open * 258))
          // (They come closer as they go up, one after another, and stack behind the awning.)
          case "slat":
            return Pose(
              at: CGAffineTransform(translationX: 0, y: -(Self.slats - Double(nth)) * open * 2.2))
          case "cat": return leaving
          case "breathes":
            return .turned(0, size: CGSize(width: 1, height: 1 + 0.045 * CatPicture.swing(t, 1.7)))
          case "tail":
            let turn = CatPicture.keys(t, 4.2, [(0, 0), (0.6, 0), (0.7, -13), (0.82, 7), (1, 0)])
            return .turned(turn, about: CGPoint(x: 40, y: -3))
          case "shut": return cat == .asleep ? nil : .hidden
          default: continue
          }
        }
        return nil
      }
      if cat != .asleep { eyes(in: context, size) }
    }
  }

  private var leaving: Pose {
    let k = gone
    if k <= 0 {
      let high = sin(.pi * Curve.clamp(stretched))
      return .turned(0, size: CGSize(width: 1 + 0.03 * high, height: 1 + 0.13 * high))
    }
    // It wakes, stretches, and goes off to the right.
    func way(_ keys: [(Double, Double)]) -> Double { CatPicture.keys(min(k, 0.999), 1, keys) }
    let x = way([(0, 0), (0.55, 0), (0.8, 120), (1, 260)])
    let y = way([(0, 0), (0.2, -3), (0.55, -26), (0.8, -14), (1, 60)])
    let wide = way([(0, 1), (0.2, 1.06), (0.55, 0.96), (1, 1)])
    let high = way([(0, 1), (0.2, 0.9), (0.55, 1.1), (1, 1)])
    guard k < 1 else { return .hidden }
    return Pose(
      at: CGAffineTransform(scaleX: wide, y: high).concatenating(
        CGAffineTransform(translationX: x, y: y)))
  }

  /// Open eyes: they are not in the drawing, where it always sleeps.
  private func eyes(in context: GraphicsContext, _ size: CGSize) {
    guard leaving.opacity > 0 else { return }
    var context = context
    let box = Engraving.lock.box
    let scale = max(size.width / box.width, size.height / box.height)
    context.translateBy(
      x: (size.width - box.width * scale) / 2, y: (size.height - box.height * scale) / 2)
    context.scaleBy(x: scale, y: scale)
    context.translateBy(x: -box.minX + 205, y: -box.minY + 238)
    context.concatenate(leaving.at)
    let blink = CatPicture.keys(t, 3.1, [(0, 1), (0.9, 1), (0.95, 0.1), (1, 1)])
    let x = CatPicture.keys(
      t, 1.5, [(0, -2.2), (0.12, -2.2), (0.38, 2.2), (0.52, 2.2), (0.72, 0), (1, -2.2)])
    for at in [-42.0, -28] {
      let white = CGRect(x: at - 5.4, y: -14 - 5.6 * blink, width: 10.8, height: 11.2 * blink)
      context.fill(Path(ellipseIn: white), with: .color(paper.paper.color))
      let dark = CGRect(x: at + x - 2, y: -14 - 4 * blink, width: 4, height: 8 * blink)
      context.fill(Path(ellipseIn: dark), with: .color(paper.ink.color))
    }
    context.stroke(
      Engraving.path("M-37-6.5l2 1.5 2-1.5"), with: .color(paper.paper.color),
      style: StrokeStyle(lineWidth: 1.6, lineCap: .round))
  }
}
