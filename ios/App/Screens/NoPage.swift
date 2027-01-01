import SwiftUI

/// A link, a widget or Siri led to a thought that is no more.
struct GoneScreen: View {
  @Environment(Desk.self) private var desk
  var body: some View {
    Page {
      NothingHere(.hole, "That page was never printed.", "It may have been thrown away since.")
      Key("To the front page", .main) { desk.go(.paper(desk.today)) }.padding(.top, 18)
    }
  }
}

/// A page could not be built.
struct SpilledScreen: View {
  let again: @MainActor () -> Void
  var body: some View {
    Page {
      NothingHere(.ink, "Somebody spilled the ink.", "This page broke. What you wrote is kept.")
      Key("Try again", .main, action: again).padding(.top, 18)
    }
  }
}
