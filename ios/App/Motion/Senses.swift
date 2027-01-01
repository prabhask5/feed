import AVFoundation
import CoreHaptics
import Standards
import UIKit

/// Short effects only. The silent switch keeps them quiet, and what somebody listens to goes on.
final class Sounds {
  static let shared = Sounds()
  /// The switch in Settings.
  var isOn = true

  private let engine = AVAudioEngine()
  private var players: [AVAudioPlayerNode] = []
  private var made: [Sound: AVAudioPCMBuffer] = [:]
  private var last: [Sound: Date] = [:]
  private var next = 0
  private var isReady = false
  private var rests: Task<Void, Never>?

  /// Makes all of them, away from the main thread. Called once, when the app has shown its first page.
  func prepare() async {
    guard !isReady, !Standards.still else { return }
    isReady = true
    guard let format = AVAudioFormat(standardFormatWithSampleRate: Recipe.rate, channels: 1) else {
      return
    }
    let all = await Self.recipes()
    for (sound, samples) in all {
      let count = AVAudioFrameCount(samples.count)
      guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: count),
        let room = buffer.floatChannelData?[0]
      else { continue }
      buffer.frameLength = count
      for (i, sample) in samples.enumerated() { room[i] = sample }
      made[sound] = buffer
    }
    for _ in 0..<5 {
      let player = AVAudioPlayerNode()
      engine.attach(player)
      guard (try? engine.connectNode(player, to: engine.mainMixerNode, format: format)) != nil
      else { continue }
      players.append(player)
    }
  }
  @concurrent private nonisolated static func recipes() async -> [Sound: [Float]] {
    var all: [Sound: [Float]] = [:]
    for sound in Sound.allCases {
      var recipe = Recipe()
      recipe.make(sound)
      all[sound] = recipe.samples
    }
    return all
  }

  func play(_ sound: Sound) {
    guard isOn, let buffer = made[sound], !players.isEmpty else { return }
    let now = Date()
    if let was = last[sound], now.timeIntervalSince(was) < 0.06 { return }
    last[sound] = now
    if !engine.isRunning {
      try? AVAudioSession.sharedInstance().setCategory(.ambient, options: .mixWithOthers)
      guard (try? engine.start()) != nil else { return }
    }
    let player = players[next]
    next = (next + 1) % players.count
    player.scheduleBuffer(buffer, at: nil, options: .interrupts)
    guard (try? player.playAudio()) != nil else { return }
    rests?.cancel()
    rests = Task {
      try? await Task.sleep(for: .seconds(2))
      if !Task.isCancelled { engine.pause() }
    }
  }
}

final class Haptics {
  enum Feel: CaseIterable { case tick, tap, thud, rise, success, warning, error }
  static let shared = Haptics()
  /// The switch in Settings.
  var isOn = true

  private var engine: CHHapticEngine?
  private var players: [Feel: any CHHapticPatternPlayer] = [:]

  /// The moments of each in milliseconds, with how strong and how sharp.
  private static func events(_ feel: Feel) -> [(Double, Float, Float)] {
    switch feel {
    case .tick: [(0, 0.25, 0.8)]
    case .tap: [(0, 0.55, 0.5)]
    case .thud: [(0, 1, 0.3), (45, 0.4, 0.2)]
    case .rise:
      [(0, 0.15, 0.4), (45, 0.28, 0.5), (90, 0.42, 0.55), (135, 0.58, 0.6), (180, 0.78, 0.7)]
    case .success: [(0, 0.5, 0.5), (90, 0.9, 0.6)]
    case .warning: [(0, 0.8, 0.5), (90, 0.5, 0.4)]
    case .error: [(0, 0.8, 0.7), (63, 0.8, 0.7), (126, 0.5, 0.5)]
    }
  }

  private func start() -> Bool {
    if engine != nil { return true }
    guard CHHapticEngine.capabilitiesForHardware().supportsHaptics, let made = try? CHHapticEngine()
    else { return false }
    made.playsHapticsOnly = true
    made.isAutoShutdownEnabled = true
    // (iOS may end it at any time: the next touch makes another.)
    made.resetHandler = { @Sendable in Task { @MainActor in Haptics.shared.forget() } }
    engine = made
    return true
  }
  private func forget() {
    engine = nil
    players = [:]
  }

  func play(_ feel: Feel) {
    guard isOn, !Standards.still, start(), let engine else { return }
    do {
      try engine.start()
      let player: any CHHapticPatternPlayer
      if let was = players[feel] {
        player = was
      } else {
        let events = Self.events(feel).map { at, strong, sharp in
          CHHapticEvent(
            eventType: .hapticTransient,
            parameters: [
              CHHapticEventParameter(parameterID: .hapticIntensity, value: strong),
              CHHapticEventParameter(parameterID: .hapticSharpness, value: sharp),
            ], relativeTime: at / 1000)
        }
        player = try engine.makePlayer(with: CHHapticPattern(events: events, parameters: []))
        players[feel] = player
      }
      try player.start(atTime: CHHapticTimeImmediate)
    } catch { forget() }
  }
}
