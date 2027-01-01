import SwiftUI

/// The locked app: a newsstand with its shutter down and a cat on a bundle, and no words. Face ID is asked at once,
/// while the stand is in the middle of the page and the cat looks, too; the keys come up when they are needed.
struct LockPage: View {
  let desk: Desk
  @State private var code: [Int] = []
  @State private var said = ""
  @State private var shaken = 0
  @State private var gone = false
  @State private var nudge: CGFloat = 0
  /// After a second one may go to the keys.
  @State private var offers = false
  @State private var opens = false
  @State private var squares = CGRect.zero
  @Environment(\.paper) private var paper
  @Environment(\.scenePhase) private var phase

  private var lock: Lock { desk.lock }
  private var looks: Bool { lock.face == .looks || lock.face == .knew }

  var body: some View {
    GeometryReader { room in
      // (drawn for 874 high: on a lower iPhone the stand gives way, never the keys)
      let high = min(1, max(0.72, room.size.height / 874))
      ZStack(alignment: .top) {
        LockPicture(open: open, cat: cat, paper: paper)
          .frame(height: 294)
          .scaleEffect(high, anchor: .top)
          .padding(.top, 54 * high)
          .offset(x: nudge, y: looks ? 170 : 0)
          .accessibilityHidden(true)
        pad
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
          .background(alignment: .top) { print }
          .padding(.top, 348 * high)
          .offset(y: looks ? 420 : 0)
          .opacity(looks ? 0 : 1)
          .allowsHitTesting(!looks)
          .accessibilityHidden(looks)
        if lock.face == .looks, offers {
          Key("Use the passcode") { lock.useKeys() }
            .frame(width: 220)
            .padding(.top, 640 * high)
            .transition(.opacity)
        }
      }
      .animation(Press.isStill ? nil : .spring(response: 0.58, dampingFraction: 0.84), value: looks)
      .animation(.easeOut(duration: 0.3), value: offers)
    }
    .background(paper.paper.color)
    .ignoresSafeArea()
    .foregroundStyle(paper.ink.color)
    .task { await looksAtYou() }
    .onChange(of: phase) { if phase == .active, lock.face == .no { Task { await looksAtYou() } } }
    .onChange(of: lock.face) { _, face in
      desk.island.face = face == .looks ? .looks : face == .knew ? .knew : .none
      switch face {
      case .knew: Task { await opensUp(after: 260) }
      case .failed: failed()
      case .no, .looks: break
      }
    }
    .onDisappear { desk.island.face = .none }
    .task(id: lock.rests) { await counts() }
  }

  /// The shutter says how far one is: a hand's breadth while Face ID looks, and with each digit a little more.
  private var open: Double {
    if opens { return 1 }
    if lock.face == .looks { return 0.09 }
    return Double(code.count) / Double(lock.digits) * 0.42
  }
  private var cat: LockPicture.Cat { opens ? .gone : lock.face == .looks ? .awake : .asleep }

  private var print: some View {
    FaintPrint()
      .overlay(alignment: .top) {
        LinearGradient(
          colors: [paper.paper.color, paper.paper.color.opacity(0)], startPoint: .top,
          endPoint: .bottom
        ).frame(height: 120)
      }
      .background(paper.paper.color)
  }

  private var pad: some View {
    VStack(spacing: 0) {
      Squares(filled: code.count, of: lock.digits, shaken: shaken, gone: gone)
        .onGeometryChange(for: CGRect.self) {
          $0.frame(in: .named(Press.space))
        } action: {
          squares = $0
        }
        .padding(.top, 20).padding(.bottom, 6)
      Text(said).font(Face.ui(15)).foregroundStyle(paper.soft.color)
        .multilineTextAlignment(.center)
        .frame(minHeight: 22)
        .padding(.horizontal, 24)
        .accessibilityIdentifier("lock-said")
      Keypad(special: lock.usesFace && lock.hasFace ? .face : .none, rests: lock.rests != nil) {
        type($0)
      } other: {
        Task { await looksAtYou() }
      } delete: {
        if !opens { _ = code.popLast() }
      }
      .padding(.top, 16)
      .typesDigits {
        type($0)
      } delete: {
        if !opens { _ = code.popLast() }
      }
      .opacity(gone ? 0 : 1)
      .animation(.easeOut(duration: 0.3), value: gone)
    }
  }

  private func looksAtYou() async {
    guard lock.usesFace, phase == .active, !opens else { return }
    said = ""
    code = []
    offers = false
    let offer = Task {
      try? await Task.sleep(for: .seconds(1))
      if !Task.isCancelled { offers = true }
    }
    await lock.look("To open your papers.")
    offer.cancel()
    offers = false
  }

  private func failed() {
    said = "Face ID did not know you."
    Haptics.shared.play(.error)
    Sounds.shared.play(.thud)
    AccessibilityNotification.Announcement(said).post()
    guard !Press.isStill else { return }
    withAnimation(
      .spring(response: 0.12, dampingFraction: 0.3)
    ) {
      nudge = -7
    } completion: {
      withAnimation(.spring(response: 0.18, dampingFraction: 0.35)) { nudge = 0 }
    }
  }

  private func type(_ digit: Int) {
    guard !opens, !lock.isLooking, lock.rests == nil, code.count < lock.digits else { return }
    said = ""
    code.append(digit)
    guard code.count == lock.digits else { return }
    let typed = code.map(String.init).joined()
    Task {
      // (the last square is seen full)
      async let seen: Void? = Press.isStill ? nil : try? Task.sleep(for: .milliseconds(190))
      let answer = await lock.enter(typed)
      _ = await seen
      switch answer {
      case .right: await opensUp(after: 0)
      case .wrong: wrong("Not that one.")
      case .rests: wrong("")
      }
    }
  }
  private func wrong(_ text: String) {
    Haptics.shared.play(.error)
    Sounds.shared.play(.no)
    shaken += 1
    if !text.isEmpty {
      said = text
      AccessibilityNotification.Announcement(text).post()
    }
    Task {
      try? await Task.sleep(for: .milliseconds(Press.isStill ? 0 : 300))
      if !opens { code = [] }
    }
  }
  private func counts() async {
    while let rests = lock.rests, !Task.isCancelled {
      said = "Too many tries. Again in \(Lock.spoken(rests.timeIntervalSinceNow))."
      try? await Task.sleep(for: .seconds(1))
    }
    if said.hasPrefix("Too many") { said = "" }
  }

  /// The shutter goes all the way, the cat leaves, the squares turn away, and the page opens out of them.
  private func opensUp(after pause: Int) async {
    guard !opens else { return }
    Haptics.shared.play(.success)
    Sounds.shared.play(.shutter)
    opens = true
    func wait(_ ms: Int) async {
      if !Press.isStill { try? await Task.sleep(for: .milliseconds(ms)) }
    }
    if pause > 0 {
      await wait(pause)
    } else {
      await wait(480)
      gone = true
      await wait(320)
    }
    let from =
      pause > 0 || squares.isEmpty
      ? CGRect(x: squares.midX - 143, y: 340, width: 286, height: 50) : squares
    await desk.press.go(.unfold(from: from), paper: desk.paper) { lock.opened() }
  }
}

/// All that is seen of Feed from outside, in the app switcher, when it has a lock.
struct Cover: View {
  @Environment(\.paper) private var paper
  var body: some View {
    Text("Feed").font(Face.name(128)).foregroundStyle(paper.ink.color)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .background(paper.paper.color)
      .ignoresSafeArea()
      .accessibilityIdentifier("cover")
  }
}
