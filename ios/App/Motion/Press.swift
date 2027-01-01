import SwiftUI

/// How one page becomes another.
enum Way {
  case unfold(from: CGRect)
  case foldOnto(@MainActor () -> CGRect)
  case turnOver(toBack: Bool)
  case cover
  case leaf(Leaf.Side)
  case bringUp(from: CGFloat)
  case freshSheet
  case tear
}

/// The one thing that moves paper.
@Observable final class Press {
  /// The name of the stage's coordinates.
  static let space = "press"

  func go(
    _ way: Way, paper: Paper, undo: (@MainActor () -> Void)? = nil, change: @MainActor () -> Void
  ) async {
    change()
  }

  func leaf(
    _ side: Leaf.Side, paper: Paper, change: @MainActor () -> Void,
    undo: @escaping @MainActor () -> Void
  ) -> Leaf? { nil }

  func print(_ words: CGRect, paper: Paper, taken: @MainActor () -> Void) { taken() }

  @discardableResult func turnBack() -> Bool { false }
  func finish() {}
}

/// A page under a finger.
final class Leaf {
  enum Side { case older, newer }
  func move(to distance: CGFloat) {}
  /// Whether the page is turned.
  func release(speed: CGFloat) async -> Bool { false }
}

struct PressStage<Page: View>: View {
  let press: Press
  @ViewBuilder let page: () -> Page
  init(_ press: Press, @ViewBuilder page: @escaping () -> Page) {
    self.press = press
    self.page = page
  }
  var body: some View { page().coordinateSpace(.named(Press.space)) }
}
