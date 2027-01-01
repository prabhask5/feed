import Core
import SwiftUI
import UIKit

/// How far each day was read: kept until the app ends.
@MainActor @Observable final class PaperModel {
  @ObservationIgnored var read: [Day: CGFloat] = [:]
  @ObservationIgnored var places: [Day: StoryPlaces] = [:]
  /// A finger pulls the page, or has just let go of it: what lies under it is not pressed.
  @ObservationIgnored fileprivate var pulls = false
  @ObservationIgnored fileprivate var letGo = ContinuousClock.now - .seconds(1)
  var isPulled: Bool { pulls || letGo.duration(to: .now) < .milliseconds(250) }

  func places(of day: Day) -> StoryPlaces {
    if let it = places[day] { return it }
    let new = StoryPlaces()
    // (Only the days one has just been on are asked for again.)
    if places.count > 12 { places = [:] }
    places[day] = new
    return new
  }
}

/// A day's paper, under a finger: sideways it is turned by its edge, pulled down it lets go of a blank page.
struct PaperScreen: View {
  let day: Day
  @Environment(Desk.self) private var desk
  @State private var leaf: Leaf?
  /// The finger pulls where there is no other day: a quarter of the way, and back.
  @State private var isEnd = false

  var body: some View {
    // (The hand stays while the day changes under it: only what is in the page is a new one.)
    ZStack { OnePaper(day: day).id(day) }
      .gesture(
        SidewaysPan(
          began: { toRight in take(toRight ? .older : .newer) },
          moved: { leaf?.move(to: isEnd ? $0 * 0.22 : $0) },
          ended: { letGo($0, speed: $1) })
      )
  }

  private func other(_ side: Leaf.Side) -> Day? {
    if side == .older { return desk.journal.book.older(than: day) }
    if let newer = desk.journal.book.newer(than: day), newer <= desk.today { return newer }
    return day < desk.today ? desk.today : nil
  }

  private func take(_ side: Leaf.Side) {
    desk.pages.paper.pulls = true
    let from = day
    let to = other(side)
    isEnd = to == nil
    leaf = desk.press.leaf(side, paper: desk.paper) {
      if let to { desk.show(.paper(to)) }
    } undo: {
      if to != nil { desk.show(.paper(from)) }
    }
  }

  private func letGo(_ way: CGFloat, speed: CGFloat) {
    desk.pages.paper.pulls = false
    desk.pages.paper.letGo = .now
    if let leaf {
      let end = isEnd
      self.leaf = nil
      Task { await leaf.release(speed: end ? 0 : speed) }
    } else if abs(way) > 90 || abs(speed) > 350, let to = other(way > 0 ? .older : .newer) {
      desk.go(.paper(to), by: .leaf(way > 0 ? .older : .newer))
    }
  }
}

private struct OnePaper: View {
  let day: Day
  @Environment(Desk.self) private var desk
  @State private var at = ScrollPosition()
  @State private var inked = 1.0
  /// How many fifths of the way down the finger has felt.
  @State private var pulled = 0
  @State private var deepest: CGFloat = 0

  private var places: StoryPlaces { desk.pages.paper.places(of: day) }

  var body: some View {
    let journal = desk.journal
    let places = places
    ScrollView {
      Printed(ready: journal.isRead) {
        let front = journal.front(day)
        FrontPage(
          front: front, before: before, today: desk.today, inked: inked,
          open: { if !desk.pages.paper.isPulled { desk.go(.story($0.id)) } }, bringUp: bringUp,
          places: places,
          glow: { journal.glow($0) }
        )
        .coordinateSpace(.named(StoryPlaces.space))
        .onChange(of: front.count == 0) { was, _ in if was { ink() } }
      } shape: {
        FrontShape()
      }
    }
    .scrollPosition($at)
    .scrollIndicators(.hidden)
    .scrollBounceBehavior(.always)
    .ignoresSafeArea(.container)
    .dissolves(height: 104)
    .onScrollGeometryChange(for: CGFloat.self) {
      $0.contentOffset.y + $0.contentInsets.top
    } action: {
      _, y in
      places.scrolled = y
      if y >= 0 { desk.pages.paper.read[day] = y }
      pull(-y)
    }
    .onScrollPhaseChange { was, phase in
      if was == .interacting, phase != .interacting {
        if deepest >= Self.far { desk.go(.write) }
        pulled = 0
        deepest = 0
      }
    }
    .onAppear {
      desk.pages.papers.open = day
      desk.storyOf = { places.place(of: $0) }
      if let y = desk.pages.paper.read[day], y > 0 { at.scrollTo(y: y) }
    }
    .onChange(of: desk.bar.tops) {
      withAnimation(Springs.cover) { at.scrollTo(edge: .top) }
    }
    .background(desk.paper(of: .paper(day)).paper.color, ignoresSafeAreaEdges: .all)
    .accessibilityAction(.magicTap) { desk.go(.write) }
  }

  /// The finger has gone 90: the page follows it by less, as every page of an iPhone does.
  private static let far: CGFloat = 44

  private func pull(_ down: CGFloat) {
    deepest = max(0, down)
    let fifth = min(5, Int(deepest / Self.far * 5))
    if fifth > pulled { Haptics.shared.play(fifth == 5 ? .tap : .tick) }
    pulled = fifth
  }

  private var before: (day: Day, count: Int)? {
    desk.journal.book.older(than: day).map { ($0, desk.journal.count(on: $0)) }
  }
  private func bringUp() {
    guard let before else { return }
    desk.pages.paper.read[before.day] = 0
    desk.go(.paper(before.day), by: .bringUp(from: places.beneathNow))
  }
  /// The first thought of a day: a roller prints the picture where the stand was.
  private func ink() {
    guard !Press.isStill else { return }
    inked = 0
    Sounds.shared.play(.roller)
    withAnimation(.timingCurve(0.4, 0, 0.6, 1, duration: 0.7)) { inked = 1 }
  }
}

/// A paper's own shape, while it is being read.
private struct FrontShape: View {
  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Blind(150, 62).frame(maxWidth: .infinity).padding(.leading, 78).padding(.top, 80)
      Blind(nil, 29).padding(.top, 10)
      Blind(nil, 208).padding(.top, 11).padding(.horizontal, -Measure.margin)
      ForEach([354, 320, 210], id: \.self) { Blind($0, 32).padding(.top, 14) }
      HStack(alignment: .top, spacing: 28) {
        ForEach(0..<2, id: \.self) { _ in
          VStack(spacing: 9) { ForEach([163, 150, 158, 96], id: \.self) { Blind($0, 14) } }
        }
      }
      .padding(.top, 32)
    }
    .padding(.horizontal, Measure.margin)
    .accessibilityElement()
    .accessibilityLabel("The paper is being read")
  }
}

/// A finger that goes sideways, by 1.3 times more than down. Scrolling waits until it is clear that it does not.
struct SidewaysPan: UIGestureRecognizerRepresentable {
  let began: @MainActor (_ toRight: Bool) -> Void
  let moved: @MainActor (CGFloat) -> Void
  let ended: @MainActor (_ way: CGFloat, _ speed: CGFloat) -> Void

  final class Hand: NSObject, UIGestureRecognizerDelegate {
    func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
      guard let pan = gesture as? UIPanGestureRecognizer else { return false }
      let way = pan.translation(in: pan.view)
      let speed = pan.velocity(in: pan.view)
      return abs(way.x) + abs(speed.x) > 1.3 * (abs(way.y) + abs(speed.y))
    }
    func gestureRecognizer(
      _ gesture: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer
    ) -> Bool { other is UIPanGestureRecognizer }
  }
  func makeCoordinator(converter: CoordinateSpaceConverter) -> Hand { Hand() }
  func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
    let pan = UIPanGestureRecognizer()
    pan.maximumNumberOfTouches = 1
    pan.delegate = context.coordinator
    return pan
  }
  func handleUIGestureRecognizerAction(_ pan: UIPanGestureRecognizer, context: Context) {
    let way = pan.translation(in: pan.view).x
    switch pan.state {
    case .began:
      began(way == 0 ? pan.velocity(in: pan.view).x > 0 : way > 0)
      moved(way)
    case .changed: moved(way)
    case .ended: ended(way, pan.velocity(in: pan.view).x)
    case .cancelled, .failed: ended(0, 0)
    default: break
    }
  }
}
