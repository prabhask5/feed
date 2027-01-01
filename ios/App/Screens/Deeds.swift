import Core
import SwiftUI
import UIKit

// What is done with a story: from its menu, by VoiceOver and by the keys of a keyboard alike.

extension Desk {
  func copy(_ text: String, says: String = "Copied.") {
    UIPasteboard.general.string = text
    say(says)
  }

  /// It leads its day. Undo gives the day its lead back, or none.
  func makeLead(_ thought: Thought) {
    let was = journal.front(thought.day).all.first { $0.pinned }
    journal.lead(thought.id, true)
    undo("It leads the day.") { [self] in
      if let was { journal.lead(was.id, true) } else { journal.lead(thought.id, false) }
    }
  }

  /// It is in the outbox before its page tears. While it still tears, Undo closes the tear and the story stays open.
  func throwAway(_ thought: Thought) {
    guard thought.deletedAt == nil else { return }
    journal.throwAway(thought.id)
    if place == .story(thought.id) {
      let under = trail.last { $0 != .story(thought.id) } ?? .paper(thought.day)
      go(under, by: .tear)
    }
    undo("Thrown away.") { [self] in
      journal.bringBack(thought.id)
      press.turnBack(tear: true)
    }
  }
}

/// The deeds of a story for VoiceOver.
struct StoryActions: ViewModifier {
  let thought: Thought
  let isLead: Bool
  @Environment(Desk.self) private var desk
  func body(content: Content) -> some View {
    content.accessibilityActions {
      Button("Edit") {
        if desk.place == .story(thought.id) { return desk.pages.story.edit(thought) }
        desk.pages.story.editsNext = thought.id
        desk.go(.story(thought.id))
      }
      Button("Copy the words") { desk.copy(thought.body) }
      if !isLead { Button("Make it the lead") { desk.makeLead(thought) } }
      Button("Throw away") { desk.throwAway(thought) }
    }
  }
}

extension Journal {
  /// The light around what came from elsewhere: a number that goes up each time, for `glows`.
  func glow(_ id: String) -> Int {
    guard let lit, lit.ids.contains(id) else { return 0 }
    return lit.count
  }
  func glow(on day: Day) -> Int {
    guard let lit, lit.ids.contains(where: { thought($0)?.day == day }) else { return 0 }
    return lit.count
  }
}
