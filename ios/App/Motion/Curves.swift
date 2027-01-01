import Foundation

/// The curves of the press. All of them take and give 0 to 1.
nonisolated enum Curve {
  static func clamp(_ x: Double) -> Double { min(1, max(0, x)) }
  static func mix(_ a: Double, _ b: Double, _ t: Double) -> Double { a + (b - a) * t }
  /// How far `t` is on its way from `a` to `b`.
  static func part(_ t: Double, _ a: Double, _ b: Double) -> Double { clamp((t - a) / (b - a)) }
  static func out(_ t: Double) -> Double { 1 - pow(1 - clamp(t), 3) }
  static func fall(_ t: Double) -> Double { pow(clamp(t), 3) }
  static func inOut(_ t: Double) -> Double {
    let x = clamp(t)
    return x < 0.5 ? 4 * x * x * x : 1 - pow(2 - 2 * x, 3) / 2
  }
  static func soft(_ t: Double) -> Double {
    let x = clamp(t)
    return x * x * (3 - 2 * x)
  }
  /// A little past, and back.
  static func past(_ t: Double) -> Double {
    let x = clamp(t) - 1
    return 1 + 2.2 * x * x * x + 1.2 * x * x
  }
}

/// Numbers from 0 to 1 that follow from a word: the same as on the web, so that a thought has the same picture.
nonisolated struct Chance {
  private var state: Int32 = 7
  init(_ seed: String) {
    for unit in seed.utf16 { state = state &* 31 &+ Int32(unit) }
  }
  mutating func next() -> Double {
    // (The web counts in doubles and then cuts to 31 bits: a product this large loses its last bits there.)
    let product = Double(state) * 1_103_515_245 + 12345
    let wrapped = product.truncatingRemainder(dividingBy: 4_294_967_296)
    state = Int32(truncatingIfNeeded: Int64(wrapped)) & 0x7FFF_FFFF
    return Double(state) / Double(0x7FFF_FFFF)
  }
}
