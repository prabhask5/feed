import Foundation

/// How each sound is made: noise through a filter and a few tones. The same recipes as on the design board.
nonisolated struct Recipe {
  static let rate = 44_100.0
  enum Filter { case band, low, high }
  enum Wave { case sine, triangle, square }

  private(set) var samples: [Float] = []
  private var chance = SystemRandomNumberGenerator()

  /// White noise through a filter at `pitch`, which slides to `to`. `width`: the filter's Q.
  mutating func noise(
    _ at: Double, _ length: Double, _ pitch: Double, _ width: Double, _ loud: Double,
    _ filter: Filter = .band,
    to: Double? = nil
  ) {
    let (first, count) = room(at, length)
    let rise = min(0.012, length * 0.2)
    var (x1, x2, y1, y2) = (0.0, 0.0, 0.0, 0.0)
    var (b0, b1, b2, a1, a2) = (0.0, 0.0, 0.0, 0.0, 0.0)
    for i in 0..<count {
      if i % 32 == 0 {
        let share = Double(i) / Double(count)
        let now = pitch * pow((to ?? pitch) / pitch, share)
        let turn = 2 * Double.pi * min(now, Self.rate * 0.45) / Self.rate
        let (c, alpha) = (
          cos(turn), sin(turn) / (2 * (filter == .band ? width : pow(10, width / 20)))
        )
        let whole = 1 + alpha
        switch filter {
        case .band: (b0, b1, b2) = (alpha / whole, 0, -alpha / whole)
        case .low: (b0, b1, b2) = ((1 - c) / 2 / whole, (1 - c) / whole, (1 - c) / 2 / whole)
        case .high: (b0, b1, b2) = ((1 + c) / 2 / whole, -(1 + c) / whole, (1 + c) / 2 / whole)
        }
        (a1, a2) = (-2 * c / whole, (1 - alpha) / whole)
      }
      let x = Double.random(in: -1...1, using: &chance)
      let y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
      (x2, x1, y2, y1) = (x1, x, y1, y)
      samples[first + i] += Float(y * Self.swell(Double(i) / Self.rate, rise, length, loud))
    }
  }

  /// A tone that slides to `to`.
  mutating func tone(
    _ at: Double, _ length: Double, _ pitch: Double, _ loud: Double, _ wave: Wave = .sine,
    to: Double? = nil
  ) {
    let (first, count) = room(at, length)
    var turn = 0.0
    for i in 0..<count {
      let time = Double(i) / Self.rate
      turn += pitch * pow((to ?? pitch) / pitch, time / length) / Self.rate
      let part = turn - turn.rounded(.down)
      let y: Double =
        switch wave {
        case .sine: sin(2 * .pi * part)
        case .triangle: 1 - 4 * abs((part + 0.25).truncatingRemainder(dividingBy: 1) - 0.5)
        case .square: part < 0.5 ? 1 : -1
        }
      samples[first + i] += Float(y * Self.swell(time, 0.004, length, loud))
    }
  }

  /// Up to its loudness, and away: both as an ear hears it, by the same share in the same time.
  private static func swell(_ time: Double, _ rise: Double, _ length: Double, _ loud: Double)
    -> Double
  {
    let least = 0.0001
    return time < rise
      ? least * pow(loud / least, time / rise)
      : loud * pow(least / loud, min(1, (time - rise) / (length - rise)))
  }
  private mutating func room(_ at: Double, _ length: Double) -> (Int, Int) {
    let (first, count) = (Int(at * Self.rate), Int(length * Self.rate))
    if samples.count < first + count {
      samples.append(contentsOf: [Float](repeating: 0, count: first + count - samples.count))
    }
    return (first, count)
  }

  mutating func make(_ sound: Sound, at t: Double = 0) {
    switch sound {
    case .key: noise(t, 0.03, 3200, 2, 0.05)
    case .tick:
      noise(t, 0.018, 4200, 4, 0.09)
      tone(t, 0.02, 1900, 0.03)
    case .roller:
      noise(t, 0.24, 420, 1.2, 0.2, to: 900)
      for i in 0..<6 { noise(t + Double(i) * 0.036, 0.02, 1500, 3, 0.05) }
    case .slot:
      noise(t, 0.3, 2600, 0.8, 0.1, to: 700)
      for i in 0..<7 { tone(t + Double(i) * 0.042, 0.03, 170, 0.12, .triangle, to: 110) }
    case .thud:
      tone(t, 0.16, 140, 0.42, to: 52)
      noise(t, 0.07, 300, 1, 0.25, .low)
    case .bell:
      for (pitch, loud) in [(2093.0, 0.05), (5274.0, 0.018), (3322.0, 0.02)] {
        tone(t, 0.55, pitch, loud)
      }
    case .printed:
      make(.roller, at: t)
      make(.slot, at: t + 0.3)
      make(.thud, at: t + 0.86)
      make(.bell, at: t + 0.92)
    case .paper:
      noise(t, 0.32, 1800, 0.7, 0.12, to: 4200)
      noise(t + 0.12, 0.22, 3800, 0.9, 0.09, .high, to: 2400)
      noise(t + 0.34, 0.05, 900, 1, 0.12)
    case .leaf: noise(t, 0.22, 2400, 0.8, 0.1, to: 5200)
    case .tear:
      for i in 0..<26 {
        let at = t + Double(i) * 0.017 + .random(in: 0...0.008, using: &chance)
        let pitch = 2200 + Double.random(in: 0...3200, using: &chance)
        noise(at, 0.02, pitch, 1.4, 0.1 + .random(in: 0...0.1, using: &chance))
      }
      noise(t + 0.5, 0.18, 900, 0.8, 0.08)
    case .strike:
      tone(t, 0.2, 110, 0.5, to: 40)
      noise(t, 0.05, 2400, 1.4, 0.3)
      tone(t, 0.09, 880, 0.06, .square, to: 420)
    case .press:
      tone(t, 0.09, 96, 0.2, .triangle, to: 58)
      noise(t + 0.03, 0.05, 700, 1.6, 0.1)
    case .whoosh: noise(t, 0.34, 500, 0.7, 0.16, to: 2600)
    case .bloom:
      noise(t, 0.4, 300, 0.6, 0.08, .low, to: 1400)
      tone(t + 0.24, 0.5, 1046, 0.03)
    case .stamp:
      make(.thud, at: t)
      noise(t, 0.03, 1800, 2, 0.12)
    case .no:
      tone(t, 0.09, 190, 0.16, .triangle, to: 150)
      tone(t + 0.11, 0.12, 160, 0.16, .triangle, to: 120)
    case .letters: for i in 0..<7 { make(.tick, at: t + Double(i) * 0.045) }
    case .shutter:
      for i in 0..<14 { noise(t + Double(i) * 0.045, 0.03, 900 + Double(i) * 60, 2, 0.1) }
    case .glass:
      tone(t, 0.16, 2637, 0.03)
      tone(t + 0.01, 0.1, 3951, 0.015)
    case .arrive:
      tone(t, 0.18, 784, 0.05, .triangle)
      tone(t + 0.09, 0.3, 1174, 0.045, .triangle)
    case .away:
      tone(t, 0.18, 587, 0.05, .triangle)
      tone(t + 0.1, 0.3, 440, 0.05, .triangle)
    }
  }
}

nonisolated enum Sound: CaseIterable, Sendable {
  case key, tick, roller, slot, thud, bell, printed, paper, leaf, tear, strike, letters, shutter,
    press, whoosh,
    bloom, stamp, no, glass, arrive, away
}
