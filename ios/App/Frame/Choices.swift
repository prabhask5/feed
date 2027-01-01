import Foundation
import Observation

/// What is this iPhone's alone, and not the server's.
@MainActor @Observable final class Choices {
  var sounds: Bool {
    didSet {
      keep(sounds, "sounds")
      Sounds.shared.isOn = sounds
    }
  }
  var haptics: Bool {
    didSet {
      keep(haptics, "haptics")
      Haptics.shared.isOn = haptics
    }
  }
  /// A tick of type for each letter.
  var typing: Bool { didSet { keep(typing, Typing.key) } }

  @ObservationIgnored private let kept: UserDefaults?
  init(in kept: UserDefaults? = .standard) {
    self.kept = kept
    sounds = kept?.object(forKey: "sounds") as? Bool ?? true
    haptics = kept?.object(forKey: "haptics") as? Bool ?? true
    typing = kept?.object(forKey: Typing.key) as? Bool ?? false
    Sounds.shared.isOn = sounds
    Haptics.shared.isOn = haptics
  }
  private func keep(_ value: Bool, _ key: String) { kept?.set(value, forKey: key) }
}
