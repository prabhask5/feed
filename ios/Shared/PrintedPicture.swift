import Core
import SwiftUI

/// A day's picture in dots as it stands, for where no shader runs: the widgets. The same picture as in the paper, drawn
/// once.
struct PrintedPicture: View {
  let scene: Core.Scene
  let paper: Paper
  /// On a Home Screen that is tinted or clear the ink alone is drawn.
  var inkAlone = false

  var body: some View {
    Canvas { at, size in
      Self.draw(
        &at, size, scene, ink: inkAlone ? .white : paper.picture.color,
        paper: inkAlone ? nil : paper.picturePaper.color)
    }
    .accessibilityHidden(true)
  }

  private static let clouds: [(Double, Double, Double)] = [
    (0.2, 0.25, 0.13), (0.31, 0.19, 0.17), (0.42, 0.26, 0.12), (0.62, 0.4, 0.1), (0.7, 0.35, 0.14),
    (0.8, 0.41, 0.1),
  ]
  private static let craters: [(Double, Double, Double)] = [
    (-0.3, -0.25, 0.3), (0.25, 0.1, 0.22), (-0.05, 0.45, 0.2), (0.35, -0.4, 0.13),
  ]

  /// How much ink a point of the sky has, 0 to 1.
  private static func tone(_ x: Double, _ y: Double, _ w: Double, _ h: Double, _ scene: Core.Scene)
    -> Double
  {
    let night = scene.hour < 6.5 || scene.hour >= 18.5
    let along = (scene.hour - 6.5) / 12
    if scene.sky == .rain, (x + y * 0.4).truncatingRemainder(dividingBy: 26) < 6 {
      let drop = (y + (x / 26).rounded(.down) * 17).truncatingRemainder(dividingBy: 44)
      if drop < 26 { return night ? 0 : 0.8 }
    }
    if scene.sky != .clear {
      for cloud in clouds {
        let reach = cloud.2 * h * 1.5
        let below = y - cloud.1 * h
        if hypot(x - cloud.0 * w, below * 1.25) < reach {
          return below > reach * 0.3 ? 0.34 : below > 0 ? 0.1 : 0
        }
      }
    }
    let radius = h * (night ? 0.25 : 0.17)
    let dx = (x - w * (night ? 0.73 : 0.18 + 0.62 * along)) / radius
    let dy = (y - h * (night ? 0.39 : 0.5 - 0.22 * sin(.pi * along))) / radius
    let far = hypot(dx, dy)
    if far < 1 {
      guard night else { return 0 }
      let edge = cos(2 * .pi * scene.moon) * (1 - dy * dy).squareRoot()
      guard scene.moon < 0.5 ? dx > edge : dx < -edge else { return 0.62 }
      return craters.contains { hypot(dx - $0.0, dy - $0.1) < $0.2 } ? 0.2 : 0
    }
    let up = 1 - y / h
    if night {
      let dark = 0.3 + 0.5 * up
      return far < 2.7 ? dark * (0.32 + 0.68 * (far - 1) / 1.7) : dark
    }
    if far < 1.35 { return 0 }
    let ray = Int(((atan2(dy, dx) / .pi + 1) * 9).rounded(.down)) % 2 == 1
    return far < 2.5 && ray ? 0.5 * (2.6 - far) : 0.1 + 0.2 * up
  }

  static func draw(
    _ at: inout GraphicsContext, _ size: CGSize, _ scene: Core.Scene, ink: Color, paper: Color?
  ) {
    let (w, h) = (size.width, size.height)
    if let paper { at.fill(Path(CGRect(origin: .zero, size: size)), with: .color(paper)) }
    var dots = Path()
    var row = 0
    while Double(row) * 3 < h {
      let y = Double(row) * 3
      var x = Double(row % 2) * 3
      while x < w + 6 {
        let tone = tone(x, y, w, h, scene)
        if tone > 0.04 {
          let r = 3 * tone.squareRoot()
          dots.addEllipse(in: CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r))
        }
        x += 6
      }
      row += 1
    }
    at.fill(dots, with: .color(ink))

    var dark = Path()
    var light = Path()
    func shape(_ points: [(Double, Double)]) {
      dark.addLines(points.map { CGPoint(x: $0.0 * w, y: $0.1 * h) })
      dark.closeSubpath()
    }
    func block(_ left: Double, _ top: Double, _ right: Double) {
      shape([(left, top), (right, top), (right, 1), (left, 1)])
    }
    var chance = Dice(scene.seed)
    switch scene.ground {
    case .train:
      shape([(0, 0.7), (0.2, 0.58), (0.45, 0.72), (0.72, 0.56), (1, 0.68), (1, 1), (0, 1)])
      for car in 0..<4 {
        let x = w * (0.08 + Double(car) * 0.2)
        let (y, wide, high) = (h * 0.74, w * 0.19, h * 0.13)
        light.addRect(CGRect(x: x - 2, y: y - 2, width: wide + 1, height: high + 4))
        for window in 0..<4 {
          dark.addRect(
            CGRect(
              x: x + 6 + Double(window) * wide * 0.22, y: y + high * 0.25, width: wide * 0.13,
              height: high * 0.36))
        }
      }
    case .shop:
      block(0, 0.84, 1)
      block(0.3, 0.45, 0.7)
      block(0.05, 0.6, 0.26)
      block(0.76, 0.54, 0.97)
      for pane in 0..<5 {
        light.addRect(
          CGRect(
            x: w * (0.315 + Double(pane) * 0.078), y: h * 0.6, width: w * 0.039, height: h * 0.08))
      }
      light.addRect(CGRect(x: w * 0.34, y: h * 0.72, width: w * 0.14, height: h * 0.2))
      light.addRect(CGRect(x: w * 0.55, y: h * 0.72, width: w * 0.1, height: h * 0.28))
    case .trees:
      shape([(0, 0.8), (0.3, 0.74), (0.7, 0.82), (1, 0.74), (1, 1), (0, 1)])
      for tree in 0..<7 {
        let x = w * (0.06 + Double(tree) * 0.15) + chance.next() * 14
        let r = h * (0.09 + chance.next() * 0.08)
        let y = h * 0.72 - r * 0.4
        dark.addEllipse(in: CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r))
        dark.addRect(CGRect(x: x - 1.5, y: y, width: 3, height: h - y))
      }
    case .roofs, .towers:
      let tall = scene.ground == .towers
      var x = -8.0
      while x < w {
        let wide = 24 + chance.next() * 34
        let top = tall ? h * (0.35 + chance.next() * 0.4) : h * 0.8 - chance.next() * h * 0.2
        let right = x + wide + 1
        let roof: [(Double, Double)] =
          !tall && chance.next() < 0.5
          ? [(x, h), (x, top), (x + wide / 2, top - 13), (right, top), (right, h)]
          : [
            (x, h), (x, top), (x + wide * 0.6, top), (x + wide * 0.6, top - 7),
            (x + wide * 0.8, top - 7), (x + wide * 0.8, top), (right, top), (right, h),
          ]
        dark.addLines(roof.map { CGPoint(x: $0.0, y: $0.1) })
        dark.closeSubpath()
        for _ in 0..<(tall ? 3 : 1) where chance.next() < 0.7 {
          let window = CGPoint(
            x: x + 5 + chance.next() * (wide - 14),
            y: top + 10 + chance.next() * max(0, h - top - 22))
          light.addRect(CGRect(origin: window, size: CGSize(width: 5, height: 7)))
        }
        x += wide
      }
    }
    at.fill(dark, with: .color(ink))
    if let paper {
      at.fill(light, with: .color(paper))
    } else {
      at.blendMode = .destinationOut
      at.fill(light, with: .color(.black))
      at.blendMode = .normal
    }
    if scene.sky == .snow {
      var flakes = Path()
      for _ in 0..<46 {
        let (x, y, r) = (chance.next() * w, chance.next() * h, 1.6 + chance.next() * 2)
        flakes.addEllipse(in: CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r))
      }
      if let paper {
        at.fill(flakes, with: .color(paper))
      } else {
        at.blendMode = .destinationOut
        at.fill(flakes, with: .color(.black))
        at.blendMode = .normal
      }
    }
  }
}

/// The web's own generator, so that a day has the same houses everywhere.
private nonisolated struct Dice {
  private var state: Int32 = 7
  init(_ seed: String) { for unit in seed.utf16 { state = state &* 31 &+ Int32(unit) } }
  mutating func next() -> Double {
    let product = (Double(state) * 1_103_515_245 + 12345)
      .truncatingRemainder(dividingBy: 4_294_967_296)
    state = Int32(truncatingIfNeeded: Int64(product)) & 0x7FFF_FFFF
    return Double(state) / Double(0x7FFF_FFFF)
  }
}
