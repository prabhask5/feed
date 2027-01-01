import Core
import SwiftUI

/// What was thrown away: kept for thirty days.
struct TrashScreen: View {
  @Environment(Desk.self) private var desk
  @State private var going: Set<String> = []

  var body: some View {
    let trash = desk.journal.book.trash
    Page(printed: true) {
      Title("Thrown away")
      Says(
        trash.isEmpty
          ? "Nothing here. What you throw away waits here for thirty days."
          : "Kept for thirty days, and then gone for good.")
      LazyVStack(spacing: 0) {
        ForEach(trash) { thought in
          Plate { row(thought) }
            .struck(going.contains(thought.id))
            .allowsHitTesting(!going.contains(thought.id))
            .transition(.opacity)
        }
      }
      .animation(Springs.gone, value: trash.map(\.id))
    }
  }

  private func row(_ thought: Thought) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      StoryText(thought.body.isEmpty ? "A drawing" : thought.body, 18, leading: 1.34).lineLimit(4)
      Small("\(Words.dateUnlessNow(thought.day, desk.today)). \(left(thought))")
      Flow(gap: 8) {
        Key("Bring back", .small) { take(thought, "Brought back.") { desk.journal.bringBack($0) } }
        Key("Delete for good", .small) {
          desk.ask(
            "Delete it for good?", "It is gone from every device and from your Supabase.",
            verb: "Delete it"
          ) { take(thought, "Deleted for good.") { desk.journal.purge($0) } }
        }
      }
      .padding(.top, 6)
    }
    .padding(.vertical, 12)
  }

  /// It is struck through, and then its gap closes. What is done is in the outbox once it goes.
  private func take(
    _ thought: Thought, _ says: String, _ deed: @escaping @MainActor (String) -> Void
  ) {
    guard going.insert(thought.id).inserted else { return }
    Haptics.shared.play(.tick)
    Task {
      if !Press.isStill { try? await Task.sleep(for: .milliseconds(300)) }
      deed(thought.id)
      desk.say(says)
      try? await Task.sleep(for: .milliseconds(600))
      going.remove(thought.id)
    }
  }

  private func left(_ thought: Thought) -> String {
    let now = Moment.now().ms
    let days = max(1, 30 - Int((now - (thought.deletedAt?.ms ?? now)) / 86_400_000))
    return days == 1 ? "1 day left" : "\(days) days left"
  }
}

/// The smallest print.
struct Small: View {
  let text: String
  @Environment(\.paper) private var paper
  init(_ text: String) { self.text = text }
  var body: some View {
    Text(text).font(Face.ui(13)).foregroundStyle(paper.soft.color)
      .fixedSize(horizontal: false, vertical: true)
  }
}
