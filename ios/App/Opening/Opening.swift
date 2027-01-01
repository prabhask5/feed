import SwiftUI

/// How Feed opens, over the page that is already there. A touch ends it.
struct Opening: View {
  static let length = 2.6
  let paper: Paper
  let done: () -> Void
  init(paper: Paper, done: @escaping () -> Void) {
    self.paper = paper
    self.done = done
  }
  var body: some View { Color.clear.allowsHitTesting(false).task { done() } }
}
