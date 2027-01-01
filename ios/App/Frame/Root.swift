import Core
import Standards
import SwiftUI

/// The whole window: the pages on the stage of the press, and over them what is glass and what speaks.
struct Root: View {
  let desk: Desk
  /// The film of a cold start, over the page that is there already.
  var opens = false
  @State private var filming: Bool
  @Environment(\.colorScheme) private var scheme
  @Environment(\.scenePhase) private var phase

  init(desk: Desk, opens: Bool = false) {
    self.desk = desk
    self.opens = opens
    _filming = State(initialValue: opens && !Press.isStill)
    if opens, !Press.isStill { desk.filmBegins() }
  }

  var body: some View {
    GeometryReader { room in
      ZStack {
        PressStage(desk.press) { Pages(desk: desk) }
          .scaleEffect(recedes ? 0.935 : 1, anchor: .init(x: 0.5, y: 0.4))
          .offset(y: recedes ? 6 : 0)
          .clipShape(.rect(cornerRadius: recedes ? 44 : 0))
          .animation(
            Press.isStill ? nil : .spring(response: 0.5, dampingFraction: 0.8), value: recedes
          )
          .ignoresSafeArea()
        if !desk.lock.isLocked {
          if desk.before == nil {
            PageKeys(desk: desk)
            FootBar(desk: desk)
          }
          DoneCapsule(messages: desk.done, keyboard: desk.keyboard)
          FromBelow(desk: desk)
          if desk.listens {
            ListeningSheet(desk: desk).frame(maxHeight: .infinity, alignment: .bottom)
              .transition(.move(edge: .bottom))
          }
        }
        if filming {
          Opening(paper: desk.paper, nearly: { desk.filmEnds() }, done: { filming = false })
            .ignoresSafeArea()
        }
        IslandView(island: desk.island, slot: desk.press.slot, top: room.safeAreaInsets.top)
        if covered { Cover() }
      }
      .environment(\.pageWidth, room.size.width)
    }
    .ignoresSafeArea(.keyboard)
    .environment(desk)
    .environment(\.paper, desk.paper)
    // (behind a page that folds or steps back lies the desk; behind a question it is dark)
    .background(recedes ? Hue(0x050305).color : desk.paper.desk.color)
    .preferredColorScheme(chosen)
    .onChange(of: scheme, initial: true) { light() }
    .onChange(of: phase) { light() }
    .onReceive(
      NotificationCenter.default.publisher(for: UIResponder.keyboardWillChangeFrameNotification)
    ) {
      guard let frame = $0.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect,
        let time = $0.userInfo?[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double,
        let window = UIApplication.shared.connectedScenes.compactMap({
          ($0 as? UIWindowScene)?.keyWindow
        })
        .first
      else { return }
      let stands = max(0, window.bounds.maxY - frame.minY)
      desk.hasKeyboard = stands > 0
      withAnimation(Press.isStill ? nil : .smooth(duration: max(0.2, time))) {
        desk.keyboard(stands: stands)
      }
    }
    .onChange(of: desk.place) { filming = false }
    .onChange(of: desk.opened) { filming = false }
    .onChange(of: filming) { if !filming { desk.filmEnds() } }
    .task { await Sounds.shared.prepare() }
  }

  /// (An app that is left is made dark and light again for the switcher's pictures: that is not believed.)
  private func light() {
    if phase != .background { desk.systemIsDark = scheme == .dark }
  }
  private var recedes: Bool { desk.question != nil || desk.proof != nil }
  private var chosen: ColorScheme? {
    switch desk.journal.preferences.theme {
    case .system: nil
    case .day: .light
    case .night: .dark
    }
  }
  /// With a lock nothing of it is seen in the switcher. While iOS asks for a face it has the front, and the lock's own
  /// page is there.
  private var covered: Bool {
    phase != .active && desk.lock.isOn && !desk.lock.isLocked && desk.lock.face == .no
  }
}

/// The page one is on. It lies on the stage: when it changes, paper moves.
struct Pages: View {
  let desk: Desk
  var body: some View {
    page
      .environment(desk)
      .environment(\.paper, desk.paper)
      .ignoresSafeArea(.keyboard)
      // (Here, and not outside the stage: there it takes the whole page out of VoiceOver's sight, also when it is false.)
      .accessibilityHidden(desk.question != nil || desk.proof != nil)
  }

  @ViewBuilder private var page: some View {
    if let owner = Updates.shared.closed {
      ClosedPage(by: owner)
    } else if desk.lock.isLocked {
      LockPage(desk: desk)
    } else if desk.before == .connect {
      ConnectPage(desk: desk)
    } else if desk.before == .bringing {
      FirstPapers(desk: desk)
    } else {
      switch desk.place {
      case .write: WriteScreen()
      case .paper(let day): PaperScreen(day: day)
      case .story(let id): StoryScreen(id: id).id(id)
      case .papers: PapersScreen()
      case .find: FindScreen()
      case .back(let year): BackScreen(year: year).id(year)
      case .settings(let page): SettingsPage(page: page)
      case .gone: GoneScreen()
      }
    }
  }
}

/// What stands still over the page: its round keys, the way back, and what rides on the keyboard.
struct PageKeys: View {
  let desk: Desk
  var body: some View {
    ZStack(alignment: .topLeading) {
      Group {
        switch desk.place {
        case .write: WriteKeys()
        case .story(let id): StoryKeys(id: id)
        case .papers: PapersKeys()
        case .find: FindKeys()
        case .back(let year): BackKeys(year: year)
        case .paper, .settings, .gone: EmptyView()
        }
      }
      // (they come when the sheet has nearly landed: not over the page that is still going)
      .transition(
        .asymmetric(
          insertion: .opacity.animation(Press.isStill ? nil : .easeOut(duration: 0.18).delay(0.28)),
          removal: .opacity.animation(Press.isStill ? nil : .easeOut(duration: 0.08))))
      if hasBack {
        RoundKey(.back, "Back") {
          // (out of a correction first: it leaves the words as they were)
          if case .story = desk.place, desk.pages.story.leavesWords() { return }
          desk.back()
        }
        .padding(.leading, Measure.glass).padding(.top, Measure.keys)
        .accessibilityIdentifier("back")
        .keyboardShortcut(.cancelAction)
        .transition(.opacity.combined(with: .scale(scale: 0.7)))
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .ignoresSafeArea()
    .animation(Press.isStill ? nil : .spring(response: 0.3, dampingFraction: 0.7), value: hasBack)
    .animation(Press.isStill ? nil : .easeOut(duration: 0.3), value: kind)
  }
  /// Whose keys they are: between two stories they stay.
  private var kind: Int {
    switch desk.place {
    case .write: 0
    case .paper: 1
    case .story: 2
    case .papers, .find: 3
    case .back: 4
    case .settings: 5
    case .gone: 6
    }
  }
  private var hasBack: Bool {
    switch desk.place {
    case .story, .settings: true
    default: false
    }
  }
}

/// All there is once whoever owns the app shares it with somebody no longer.
private struct ClosedPage: View {
  let by: String
  var body: some View {
    Page {
      Title("This app is closed.")
      Says(by.isEmpty ? "It is not shared with you any more." : "\(by) does not share it any more.")
    }
    .accessibilityIdentifier("closed")
  }
}
