import SwiftUI

/// What a day's picture is of.
nonisolated struct PictureScene: Hashable, Sendable {
  enum Sky: String, Hashable, Sendable { case clear, cloud, rain, snow }
  enum Ground: String, Hashable, Sendable { case roofs, towers, train, shop, trees }
  /// The hour with its minutes, 0 to 24.
  var hour: Double
  /// 0 new, 0.5 full.
  var moon: Double
  var sky: Sky
  var ground: Ground
  var seed: String
}

/// The picture of a day, in dots. It lives while it is seen, slowly, and stands still when the phone saves power.
struct DayPicture: View {
  let scene: PictureScene
  let paper: Paper
  /// How far the roller has come over it.
  var inked: Double = 1
  @State private var isSeen = false
  @State private var savesPower = ProcessInfo.processInfo.isLowPowerModeEnabled
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.scenePhase) private var phase

  var body: some View {
    TimelineView(.animation(minimumInterval: 1 / 20, paused: isStill)) { now in
      let t = isStill && !isSeen ? 0 : Self.time(now.date)
      picture(at: Press.isStill ? 0 : t)
    }
    .onScrollVisibilityChange(threshold: 0.02) { isSeen = $0 }
    .onAppear { isSeen = true }
    .onDisappear { isSeen = false }
    .onReceive(
      NotificationCenter.default.publisher(for: .NSProcessInfoPowerStateDidChange).receive(
        on: DispatchQueue.main)
    ) { _ in
      savesPower = ProcessInfo.processInfo.isLowPowerModeEnabled
    }
    .accessibilityHidden(true)
  }
  private var isStill: Bool {
    !isSeen || savesPower || reduceMotion || phase != .active || Press.isStill
  }
  private static let start = Date()
  private static func time(_ date: Date) -> Double {
    date.timeIntervalSince(start).truncatingRemainder(dividingBy: 3600)
  }

  /// The picture at a moment, in seconds.
  func picture(at t: Double) -> some View {
    GeometryReader { room in
      let size = room.size
      let sky: Double =
        switch scene.sky {
        case .clear: 0
        case .cloud: 1
        case .rain: 2
        case .snow: 3
        }
      Rectangle()
        .fill(.white)
        .colorEffect(
          ShaderLibrary.daySky(
            .float2(size), .float4(scene.hour, scene.moon, sky, t), .float(inked),
            .color(paper.picture.color),
            .color(paper.picturePaper.color)))
      Canvas(opaque: false) { context, size in
        context.clip(
          to: Path(
            CGRect(
              x: 0, y: 0, width: size.width,
              height: max(0, inked * size.height * 1.35 - size.height * 0.1))))
        ground(in: context, size, t)
      }
    }
    .clipped()
  }

  // MARK: - What stands at its foot

  private func ground(in context: GraphicsContext, _ size: CGSize, _ t: Double) {
    let (W, H) = (size.width, size.height)
    let (ink, white) = (
      GraphicsContext.Shading.color(paper.picture.color),
      GraphicsContext.Shading.color(paper.picturePaper.color)
    )
    var chance = Chance(scene.seed)
    func shape(_ points: [(Double, Double)]) {
      var path = Path()
      path.addLines(points.map { CGPoint(x: $0.0 * W, y: $0.1 * H) })
      path.closeSubpath()
      context.fill(path, with: ink)
    }
    func box(_ x: Double, _ y: Double, _ w: Double, _ h: Double, _ with: GraphicsContext.Shading) {
      context.fill(Path(CGRect(x: x, y: y, width: w, height: h)), with: with)
    }
    func round(_ x: Double, _ y: Double, _ r: Double, _ with: GraphicsContext.Shading) {
      context.fill(
        Path(ellipseIn: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2)), with: with)
    }
    switch scene.ground {
    case .train:
      shape([(0, 0.7), (0.2, 0.58), (0.45, 0.72), (0.72, 0.56), (1, 0.68), (1, 1), (0, 1)])
      let off = (t * 0.055 + 0.1).truncatingRemainder(dividingBy: 1.9) - 0.55
      for i in 0..<4 {
        let (x, y, w) = (W * (off + Double(i) * 0.2), H * 0.74, W * 0.19)
        let h = H * 0.13 + sin(t * 9 + Double(i)) * 0.4
        box(x - 2, y - 2, w + 1, h + 4, white)
        box(x, y, w - 3, h, ink)
        for k in 0..<4 {
          box(x + 6 + Double(k) * w * 0.22, y + h * 0.25, w * 0.13, h * 0.36, white)
        }
      }
    case .shop:
      for (l, top, r) in [(0, 0.84, 1), (0.3, 0.45, 0.7), (0.05, 0.6, 0.26), (0.76, 0.54, 0.97)]
        as [(Double, Double, Double)]
      {
        shape([(l, top), (r, top), (r, 1), (l, 1)])
      }
      for i in 0..<5 { box(W * (0.315 + Double(i) * 0.078), H * 0.6, W * 0.039, H * 0.08, white) }
      box(W * 0.34, H * 0.72, W * 0.14, H * 0.2, white)
      box(W * 0.55, H * 0.72, W * 0.1, H * 0.28, white)
      let x = W * (0.16 + 0.3 * (0.5 + 0.5 * sin(t * 0.25)))
      round(x, H * 0.8, 4, ink)
      box(x - 3.5, H * 0.82, 7, H * 0.12, ink)
    case .trees:
      shape([(0, 0.8), (0.3, 0.74), (0.7, 0.82), (1, 0.74), (1, 1), (0, 1)])
      for i in 0..<7 {
        let x = W * (0.06 + Double(i) * 0.15) + chance.next() * 14
        let r = H * (0.09 + chance.next() * 0.08)
        round(x + sin(t * 1.1 + Double(i)) * 1.6, H * 0.72 - r * 0.4, r, ink)
        box(x - 1.5, H * 0.72 - r * 0.4, 3, H, ink)
      }
    case .roofs, .towers:
      let isTall = scene.ground == .towers
      var x = -8.0
      var n = 0
      while x < W {
        let w = 24 + chance.next() * 34
        let top = isTall ? H * (0.35 + chance.next() * 0.4) : H * 0.8 - chance.next() * H * 0.2
        let r = x + w + 1
        func wall(_ points: [(Double, Double)]) { shape(points.map { ($0.0 / W, $0.1 / H) }) }
        if !isTall, chance.next() < 0.5 {
          wall([(x, H), (x, top), (x + w / 2, top - 13), (r, top), (r, H)])
        } else {
          let (from, to) = (x + w * 0.6, x + w * 0.8)
          wall([
            (x, H), (x, top), (from, top), (from, top - 7), (to, top - 7), (to, top), (r, top),
            (r, H),
          ])
          if !isTall, n % 3 == 1 {
            for k in 0..<4 {
              let q = (t * 0.35 + Double(k) / 4).truncatingRemainder(dividingBy: 1)
              var smoke = context
              smoke.opacity = 0.55 * (1 - q)
              let (sx, sy, sr) = (
                x + w * 0.7 + sin(q * 5 + Double(k)) * 4 + q * 9, top - 8 - q * 30, 1.6 + q * 4
              )
              smoke.fill(
                Path(ellipseIn: CGRect(x: sx - sr, y: sy - sr, width: sr * 2, height: sr * 2)),
                with: ink)
            }
          }
        }
        for i in 0..<(isTall ? 3 : 1) where chance.next() < 0.7 {
          let lx = x + 5 + chance.next() * (w - 14)
          let ly = top + 10 + chance.next() * (H - top - 22)
          if sin(t * 0.13 + x + Double(i)) > -0.85 { box(lx, ly, 5, 7, white) }
        }
        x += w
        n += 1
      }
    }
    if scene.sky == .snow {
      for i in 0..<46 {
        let x = chance.next() * W + sin(t + Double(i)) * 6
        let y = (chance.next() * H + t * 14 * (1 + Double(i % 3) * 0.4)).truncatingRemainder(
          dividingBy: H)
        round(x, y, 1.6 + chance.next() * 2, white)
      }
    }
  }
}
