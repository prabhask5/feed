import Core
import SwiftUI
import Wire

/// What comes from below, on glass: a question, and the web app's passcode. The page behind steps back.
struct FromBelow: View {
  let desk: Desk
  var body: some View {
    ZStack(alignment: .bottom) {
      if desk.question != nil || desk.proof != nil {
        Color(red: 8 / 255, green: 4 / 255, blue: 8 / 255).opacity(0.34)
          .ignoresSafeArea()
          .onTapGesture { away() }
          .accessibilityHidden(true)
          .transition(.opacity)
      }
      if let question = desk.question {
        QuestionSheet(question: question) { desk.stay() }.id(question.id).transition(rise)
      }
      if let proof = desk.proof {
        ProofSheet(proof: proof, server: desk.journal.server).id(proof.id).transition(rise)
      }
    }
    .animation(
      Press.isStill ? nil : .spring(response: 0.5, dampingFraction: 0.8), value: desk.question?.id
    )
    .animation(
      Press.isStill ? nil : .spring(response: 0.5, dampingFraction: 0.8), value: desk.proof?.id)
  }
  private var rise: AnyTransition { .move(edge: .bottom).combined(with: .offset(y: 60)) }
  private func away() {
    if desk.question != nil { desk.stay() }
    desk.proof?.done(false)
  }
}

/// The plate of glass itself: 8 from three sides. Pulled down it is a no.
struct GlassFromBelow<Content: View>: View {
  @ViewBuilder let content: () -> Content
  let away: @MainActor () -> Void
  @Environment(\.paper) private var paper
  @State private var pulled: CGFloat = 0

  var body: some View {
    let shape = UnevenRoundedRectangle(
      topLeadingRadius: 44, bottomLeadingRadius: 54, bottomTrailingRadius: 54, topTrailingRadius: 44
    )
    VStack(spacing: 0) {
      Capsule().fill(paper.ink.color.opacity(0.4)).frame(width: 38, height: 5)
        .padding(.top, 9).accessibilityHidden(true)
      content()
    }
    .frame(maxWidth: .infinity)
    .foregroundStyle(paper.ink.color)
    .background {
      Color.clear.glassEffect(
        .regular.tint(paper.paper.color.opacity(paper.night ? 0.62 : 0.45)), in: shape)
    }
    .contentShape(shape)
    .offset(y: max(0, pulled))
    .gesture(
      DragGesture()
        .onChanged { pulled = $0.translation.height }
        .onEnded { drag in
          if drag.translation.height > 40 { away() }
          withAnimation(.spring(response: 0.4, dampingFraction: 0.75)) { pulled = 0 }
        }
    )
    .padding(8)
    .ignoresSafeArea(.container, edges: .bottom)
    .accessibilityElement(children: .contain)
    .accessibilityAddTraits(.isModal)
    .accessibilityAction(.escape) { away() }
  }
}

private struct QuestionSheet: View {
  let question: Question
  let stay: @MainActor () -> Void
  @State private var runs = false
  @State private var waits = false
  @Environment(\.dynamicTypeSize) private var size

  var body: some View {
    GlassFromBelow {
      VStack(alignment: .leading, spacing: 0) {
        Title(question.title, size: 28).padding(.bottom, -4)
        Says(question.line).padding(.bottom, 6)
        let layout =
          size.isAccessibilitySize
          ? AnyLayout(VStackLayout(spacing: 10)) : AnyLayout(HStackLayout(spacing: 10))
        layout {
          Key(question.verb, .red, waits: waits) { go() }
          Key("Stay") { if !runs { stay() } }
        }
      }
      .padding(EdgeInsets(top: 16, leading: 24, bottom: 24, trailing: 24))
    } away: {
      if !runs { stay() }
    }
  }

  private func go() {
    guard !runs else { return }
    runs = true
    Task {
      let sign = Task {
        try? await Task.sleep(for: .milliseconds(120))
        if !Task.isCancelled { waits = true }
      }
      await question.run()
      sign.cancel()
      stay()
    }
  }
}

/// The web app's passcode: typed each time, sent once, kept nowhere.
private struct ProofSheet: View {
  let proof: Proof
  let server: ServerFacts
  @State private var code = ""
  @State private var said = ""
  @State private var shaken = 0
  @State private var asks = false
  @State private var waits = false
  @State private var rests: Date?
  @FocusState private var writes: Bool
  @Environment(\.paper) private var paper

  var body: some View {
    GlassFromBelow {
      VStack(spacing: 0) {
        VStack(alignment: .leading, spacing: 0) {
          Title("The web app’s passcode", size: 28).padding(.bottom, -4)
          Says("\(proof.why) It is not kept.").padding(.bottom, -8)
        }
        .padding(.horizontal, 12)
        if server.passcodeIsWords { words } else { digits }
      }
      .padding(EdgeInsets(top: 14, leading: 14, bottom: 18, trailing: 14))
    } away: {
      if !asks { proof.done(false) }
    }
    .task(id: rests) {
      while let rests, rests > Date() {
        said = "Too many tries. Again in \(Lock.spoken(rests.timeIntervalSinceNow))."
        try? await Task.sleep(for: .seconds(1))
        if Task.isCancelled { return }
      }
      if rests != nil {
        rests = nil
        said = ""
      }
    }
  }

  private var line: some View {
    Text(said).font(Face.ui(15)).foregroundStyle(paper.soft.color)
      .multilineTextAlignment(.center)
      .frame(maxWidth: .infinity, minHeight: 22)
      .accessibilityIdentifier("proof-said")
  }

  @ViewBuilder private var digits: some View {
    Squares(filled: code.count, of: server.passcodeLength, shaken: shaken)
      .waits(waits)
      .padding(.top, 14).padding(.bottom, 4)
    line
    Keypad(low: true, rests: rests != nil) {
      type($0)
    } other: {
    } delete: {
      if !asks { _ = code.popLast() }
    }
    .padding(.top, 8)
    .typesDigits {
      type($0)
    } delete: {
      if !asks { _ = code.popLast() }
    }
  }

  @ViewBuilder private var words: some View {
    SecureField("", text: $code)
      .textContentType(.none)
      .autocorrectionDisabled()
      .textInputAutocapitalization(.never)
      .font(Face.ui(17, .medium)).tint(paper.spot.color)
      .focused($writes)
      .onAppear { writes = true }
      .onSubmit { send() }
      .padding(.horizontal, 16).frame(minHeight: 50)
      .glassy(in: .capsule)
      .shakes(shaken)
      .padding(.vertical, 12)
      .accessibilityLabel("The web app’s passcode")
    line
    Key("Go on", .main, waits: waits) { send() }.disabled(code.isEmpty || rests != nil)
      .padding(.top, 8)
  }

  private func type(_ digit: Int) {
    guard !asks, rests == nil, code.count < server.passcodeLength else { return }
    said = ""
    code.append(String(digit))
    if code.count == server.passcodeLength { send() }
  }

  private func send() {
    guard !asks, !code.isEmpty, rests == nil else { return }
    asks = true
    Task {
      let sign = Task {
        try? await Task.sleep(for: .milliseconds(120))
        if !Task.isCancelled { waits = true }
      }
      var trouble: Trouble?
      do { try await proof.work(code) } catch { trouble = error as? Trouble ?? .notUnderstood }
      sign.cancel()
      waits = false
      asks = false
      guard let trouble else { return proof.done(true) }
      switch trouble {
      case .refused(let no) where no.code == "wrong_passcode": wrong("Not that one.")
      case .wait(let seconds, _):
        wrong("")
        rests = Date().addingTimeInterval(seconds)
      case .refused(let no):
        wrong(no.message.isEmpty ? proof.failed : no.message)
      // (the token is dead: Core says so, and the app asks for another one)
      case .signedOut: proof.done(false)
      default: wrong(proof.failed)
      }
    }
  }
  private func wrong(_ text: String) {
    Haptics.shared.play(.error)
    Sounds.shared.play(.no)
    AccessibilityNotification.Announcement(text).post()
    said = text
    shaken += 1
    Task {
      try? await Task.sleep(for: .milliseconds(300))
      if !asks { code = "" }
    }
  }
}
