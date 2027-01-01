import Foundation

final class Sounds {
  enum Sound: CaseIterable {
    case key, tick, roller, slot, thud, bell, printed, paper, leaf, tear, strike, letters, shutter, press,
      whoosh, bloom, stamp, no, glass, arrive, away
  }
  static let shared = Sounds()
  var isOn = true
  func play(_ sound: Sound) {}
}

final class Haptics {
  enum Feel: CaseIterable { case tick, tap, thud, rise, success, warning, error }
  static let shared = Haptics()
  var isOn = true
  func play(_ feel: Feel) {}
}
