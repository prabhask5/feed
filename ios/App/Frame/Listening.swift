import AVFoundation
import Speech
import SwiftUI

/// "Say a thought": the phone listens, sets what it hears, and prints it once it is quiet for a moment.
@MainActor @Observable final class Listener {
  enum State: Equatable { case begins, listens, refused, cannot }
  private(set) var state = State.begins
  private(set) var words = ""

  @ObservationIgnored private let engine = AVAudioEngine()
  @ObservationIgnored private var task: SFSpeechRecognitionTask?
  @ObservationIgnored private var request: SFSpeechAudioBufferRecognitionRequest?
  @ObservationIgnored private var quiet: Task<Void, Never>?
  @ObservationIgnored private var done: (@MainActor (String) -> Void)?

  /// `done` has what was said, once.
  func begin(_ done: @escaping @MainActor (String) -> Void) async {
    self.done = done
    let may = await Self.mayHear()
    // (closed meanwhile: it does not begin to listen then)
    guard !Task.isCancelled, self.done != nil else { return }
    guard may else {
      state = .refused
      return
    }
    guard let recogniser = SFSpeechRecognizer(), recogniser.isAvailable else {
      state = .cannot
      return
    }
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.shouldReportPartialResults = true
    request.addsPunctuation = true
    // (what is said stays on the phone wherever it can be understood there)
    request.requiresOnDeviceRecognition = recogniser.supportsOnDeviceRecognition
    self.request = request
    do {
      let session = AVAudioSession.sharedInstance()
      try session.setCategory(.playAndRecord, mode: .measurement, options: .duckOthers)
      try session.setActive(true, options: .notifyOthersOnDeactivation)
      try Self.tap(engine, into: request)
      engine.prepare()
      try engine.start()
    } catch {
      stop()
      state = .cannot
      return
    }
    task = Self.hear(recogniser, request) { [weak self] text, isOver in self?.heard(text, isOver) }
    state = .listens
    wait(6)
  }
  func finish() {
    let (said, done) = (words, done)
    stop()
    done?(said)
  }
  /// Nothing is printed of what was said.
  func stop() {
    done = nil
    quiet?.cancel()
    task?.cancel()
    task = nil
    request?.endAudio()
    request = nil
    if engine.isRunning {
      engine.stop()
      engine.inputNode.removeTap(onBus: 0)
    }
    let session = AVAudioSession.sharedInstance()
    try? session.setActive(false, options: .notifyOthersOnDeactivation)
    try? session.setCategory(.ambient, options: .mixWithOthers)
  }

  private func heard(_ text: String?, _ isOver: Bool) {
    guard done != nil else { return }
    if let text, text != words {
      words = text
      wait(1.8)
    }
    if isOver { finish() }
  }
  private func wait(_ seconds: Double) {
    quiet?.cancel()
    quiet = Task {
      try? await Task.sleep(for: .seconds(seconds))
      if !Task.isCancelled { finish() }
    }
  }

  // (iOS calls these from threads of its own)
  nonisolated private static func tap(
    _ engine: AVAudioEngine, into request: SFSpeechAudioBufferRecognitionRequest
  ) throws {
    let input = engine.inputNode
    nonisolated(unsafe) let request = request
    try input.installAudioTap(
      onBus: 0, bufferSize: 1024, format: input.outputFormat(forBus: 0)
    ) { heard, _ in request.append(AVAudioPCMBuffer(copying: heard)) }
  }
  nonisolated private static func hear(
    _ recogniser: SFSpeechRecognizer, _ request: SFSpeechAudioBufferRecognitionRequest,
    _ heard: @escaping @MainActor @Sendable (String?, Bool) -> Void
  ) -> SFSpeechRecognitionTask {
    recogniser.recognitionTask(with: request) { result, error in
      let text = result?.bestTranscription.formattedString
      let isOver = result?.isFinal == true || error != nil
      Task { @MainActor in heard(text, isOver) }
    }
  }
  nonisolated private static func mayHear() async -> Bool {
    let speech = await withCheckedContinuation { goesOn in
      SFSpeechRecognizer.requestAuthorization { goesOn.resume(returning: $0 == .authorized) }
    }
    guard speech else { return false }
    return await AVAudioApplication.requestRecordPermission()
  }
}

/// A plate of glass over the blank page while it listens.
struct ListeningSheet: View {
  let desk: Desk
  @State private var listener = Listener()
  @State private var beats = false
  @Environment(\.openURL) private var openURL
  @Environment(\.paper) private var paper

  var body: some View {
    GlassFromBelow {
      VStack(spacing: 14) {
        Glyph(.mic, 44).foregroundStyle(paper.spot.color)
          .scaleEffect(beats ? 1.12 : 0.94)
          .animation(
            Press.isStill ? nil : .easeInOut(duration: 0.7).repeatForever(autoreverses: true),
            value: beats)
        Text(line).font(Face.head(listener.words.isEmpty ? 28 : 34)).multilineTextAlignment(.center)
          .fixedSize(horizontal: false, vertical: true)
          .frame(minHeight: 90)
          .accessibilityIdentifier("heard")
        switch listener.state {
        case .refused:
          Key("iOS Settings", .main) {
            if let at = URL(string: UIApplication.openSettingsURLString) { openURL(at) }
          }
          Key("Write it") { end() }
        case .cannot: Key("Write it", .main) { end() }
        case .begins, .listens:
          Key("Print it", .main) { listener.finish() }.disabled(listener.words.isEmpty)
        }
      }
      .padding(EdgeInsets(top: 20, leading: 24, bottom: 24, trailing: 24))
    } away: {
      end()
    }
    .task {
      beats = true
      await listener.begin { words in
        desk.listens = false
        guard !words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        desk.pages.write.take(words, desk)
        desk.pages.write.print(desk)
      }
    }
    .onDisappear { listener.stop() }
  }
  private var line: String {
    switch listener.state {
    case .refused: "This phone would not listen. iOS Settings has to allow it."
    case .cannot: "It cannot listen just now."
    case .begins, .listens: listener.words.isEmpty ? "What’s the news?" : listener.words
    }
  }
  private func end() {
    listener.stop()
    desk.listens = false
  }
}
