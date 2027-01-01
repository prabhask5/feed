import Core
import SwiftUI
import UIKit

/// The story that is open, and its correction.
@MainActor @Observable final class StoryModel {
  /// The story whose words are being changed.
  private(set) var edits: String?
  /// What the field has: the story's words, or their correction.
  var text = ""
  @ObservationIgnored let hand = FieldHand()
  private(set) var begun: Moment?
  private(set) var shakes = 0
  /// To be changed as soon as it is open.
  @ObservationIgnored var editsNext: String?
  @ObservationIgnored private var from = 1
  @ObservationIgnored private var old = ""
  @ObservationIgnored private var prints = false

  /// The page of a story opens. A correction that Feed was closed on goes on where it was.
  fileprivate func open(_ thought: Thought, _ desk: Desk) {
    edits = nil
    begun = nil
    text = thought.body
    if let kept = desk.journal.correction(of: thought.id), kept.text != thought.body {
      begun = kept.begun
      start(thought, text: kept.text, revision: kept.revision ?? thought.revision, at: kept.cursor)
    } else if editsNext == thought.id {
      edit(thought)
    }
    editsNext = nil
  }

  fileprivate func changed(to body: String) {
    guard edits == nil, body != text else { return }
    text = body
  }

  /// The keyboard comes, and the cursor stands at the end of the last line that was in sight.
  func edit(_ thought: Thought) {
    guard edits == nil, thought.deletedAt == nil else { return }
    begun = nil
    let room = hand.view?.window?.bounds.height ?? 874
    start(
      thought, text: thought.body, revision: thought.revision, at: hand.end(ofLineAbove: room - 410)
    )
  }
  private func start(_ thought: Thought, text: String, revision: Int, at cursor: Int?) {
    from = revision
    old = thought.body
    self.text = text
    edits = thought.id
    Task {
      // (The field takes letters from the next frame on.)
      await Task.yield()
      hand.begin(at: cursor ?? text.utf16.count)
    }
  }

  /// A letter was written: the journal keeps the correction until it is printed or left.
  fileprivate func typed(_ desk: Desk) {
    guard let edits else { return }
    desk.journal.keep(
      text == old
        ? nil
        : Draft(text: text, begun: begun ?? .now(), cursor: hand.cursor, revision: from), for: edits
    )
  }

  /// Leaves the words as they were. False when none were being changed: then one goes back from the story.
  func leavesWords(_ desk: Desk) -> Bool {
    guard let id = edits else { return false }
    let left =
      text == old
      ? nil : Draft(text: text, begun: begun ?? .now(), cursor: hand.cursor, revision: from)
    ends()
    forgets = true
    if let left {
      desk.undo("It reads as before.") { [weak self] in
        desk.journal.keep(left, for: id)
        if desk.place == .story(id), let thought = desk.journal.thought(id) {
          self?.open(thought, desk)
        } else {
          desk.go(.story(id))
        }
      }
    }
    return true
  }
  /// The correction that was left is let go of by the page, which has the journal.
  fileprivate(set) var forgets = false

  private func ends() {
    edits = nil
    begun = nil
    hand.end()
    text = old
  }

  /// The correction is printed over the old words.
  func print(_ thought: Thought, _ desk: Desk) {
    guard edits == thought.id else { return }
    hand.settle()
    let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !words.isEmpty || thought.drawing != nil else {
      shakes += 1
      Haptics.shared.play(.error)
      Sounds.shared.play(.no)
      return
    }
    guard words != old || thought.refused != nil else {
      ends()
      desk.journal.keep(nil, for: thought.id)
      return
    }
    guard !prints else { return }
    prints = true
    let whole = text
    Task {
      defer { prints = false }
      do {
        try await desk.journal.correct(thought.id, words, from: from)
      } catch {
        Haptics.shared.play(.error)
        return desk.say("No room left.", "It is still on the page.", seconds: 8)
      }
      guard edits == thought.id else { return }
      if text != whole {
        // (Letters came while it was kept: they are the next correction, and it is still open.)
        old = words
        from = desk.journal.thought(thought.id)?.revision ?? from + 1
        return typed(desk)
      }
      desk.turn(.corrected(hand.box)) { [self] in
        old = words
        ends()
      }
    }
  }
}

struct StoryScreen: View {
  let id: String
  @Environment(Desk.self) private var desk
  var body: some View {
    if let thought = desk.journal.thought(id) {
      OneStory(thought: thought)
        .onAppear { desk.pages.story.open(thought, desk) }
        .onChange(of: thought.body) { desk.pages.story.changed(to: thought.body) }
        .onChange(of: desk.pages.story.text) { desk.pages.story.typed(desk) }
        .onChange(of: desk.pages.story.forgets) {
          guard desk.pages.story.forgets else { return }
          desk.pages.story.forgets = false
          desk.journal.keep(nil, for: id)
        }
    } else {
      GoneScreen()
    }
  }
}

private struct OneStory: View {
  let thought: Thought
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper
  @Environment(\.pageWidth) private var width
  @State private var at = ScrollPosition()
  @State private var versions: [Version] = []
  @State private var shown = Shown.closed
  private var isLead: Bool { desk.journal.front(thought.day).lead?.id == thought.id }
  private enum Shown { case closed, open, away }

  var body: some View {
    @Bindable var model = desk.pages.story
    let edits = model.edits == thought.id
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        if !edits, thought.body.utf16.count > 300 { refused.padding(.bottom, 18) }
        if let drawing = thought.drawing { Drawing(id: drawing, height: 230).padding(.bottom, 16) }
        if !thought.body.isEmpty || edits {
          ThoughtField(
            .story, text: $model.text, hand: model.hand, paper: paper, isEditable: edits,
            width: width - 2 * Measure.margin
          ) { model.print(thought, desk) }
          .modifier(StoryActions(thought: thought, isLead: isLead))
          .shakes(model.shakes)
          .glows(desk.journal.glow(thought.id))
        }
        Group {
          Byline(thought: thought).byline(15).padding(.top, 10)
          if !edits { after }
        }
      }
      .padding(.horizontal, Measure.margin)
      .padding(.top, Measure.top)
      .padding(.bottom, edits ? max(desk.keyboard + 90, 160) : 130)
    }
    .scrollPosition($at)
    .scrollIndicators(.hidden)
    .scrollDismissesKeyboard(.interactively)
    .ignoresSafeArea()
    .dissolves()
    .foregroundStyle(paper.ink.color)
    .background(paper.paper.color, ignoresSafeAreaEdges: .all)
    .onChange(of: desk.bar.tops) { withAnimation(Springs.cover) { at.scrollTo(edge: .top) } }
    .task(id: "\(thought.revision) \(desk.journal.isReached)") {
      await read()
      #if STEPS
        if desk.shows == "versions" { shown = versions.isEmpty ? .away : .open }
      #endif
    }
  }

  /// When it was corrected is known with the version that was replaced last.
  private func read() async {
    guard thought.revision > 1 || thought.conflict else { return }
    if let found = try? await desk.journal.versions(of: thought.id) {
      withAnimation(Springs.room) {
        versions = found.sorted { $0.revision > $1.revision }
        if shown == .away, !found.isEmpty { shown = .open }
      }
    }
  }

  // MARK: Under the words

  @ViewBuilder private var after: some View {
    if thought.revision > 1 || thought.conflict {
      FlowsOn {
        if thought.revision > 1 {
          Text("Corrected\(when(versions.first { $0.revision == thought.revision - 1 })).")
        }
        Button(shown == .open ? "Hide the first version" : "See the first version") { turn() }
          .foregroundStyle(paper.spot.color)
          .buttonStyle(Gives())
          .waits(desk.presses.shows("versions"))
      }
      .font(Face.ui(15)).foregroundStyle(paper.soft.color)
    }
    if thought.conflict {
      Text("Edited on two devices. Both versions are kept.")
        .font(Face.ui(15)).foregroundStyle(paper.soft.color).padding(.top, 3)
    }
    switch shown {
    case .closed: EmptyView()
    case .away:
      StoryText(
        "The first version is on your server. It will be here when there is signal.", 18,
        leading: 1.36
      )
      .padding(.top, 12).transition(.opacity)
    case .open:
      ForEach(versions) { version in
        VStack(alignment: .leading, spacing: 4) {
          paper.line.color.frame(height: 1).padding(.bottom, 8)
          StoryText(version.body, 19, leading: 1.36)
          Text("Until \(stand(version.until))").font(Face.ui(13))
        }
        .foregroundStyle(paper.soft.color)
        .padding(.top, 12)
        .accessibilityElement(children: .combine)
        .transition(.opacity)
      }
    }
    if thought.body.utf16.count <= 300 { refused.padding(.top, 18) }
    facts.padding(.top, 26)
  }

  private func turn() {
    if shown != .closed { return withAnimation(Springs.room) { shown = .closed } }
    desk.presses.press("versions") {
      if versions.isEmpty { await read() }
      withAnimation(Springs.room) { shown = versions.isEmpty ? .away : .open }
    }
  }

  /// "11:02 pm" of today, "3 January" of another day.
  private func stand(_ moment: Moment) -> String {
    let wall = moment.wall(in: TimeZone.current.identifier)
    return wall.day == desk.today ? Words.clock(wall.minutes) : dated(wall.day)
  }
  private func dated(_ day: Day) -> String {
    Words.shortDate(day) + (day.year == desk.today.year ? "" : " \(day.year)")
  }
  private func when(_ version: Version?) -> String {
    guard let version else { return "" }
    let wall = version.until.wall(in: TimeZone.current.identifier)
    if wall.day == desk.today {
      return (thought.day == desk.today ? " at " : " today at ") + Words.clock(wall.minutes)
    }
    return " on " + dated(wall.day)
  }

  private var facts: some View {
    VStack(spacing: 0) {
      ForEach(
        [
          (
            "Printed",
            thought.day.year == desk.today.year
              ? Words.date(thought.day) : Words.dateWithYear(thought.day)
          ), ("Sky", Words.sky(thought.day, thought.weather)),
          ("Length", Words.length(of: thought.body)),
        ], id: \.0
      ) { name, value in
        paper.line.color.frame(height: 1)
        Fact(name, value).frame(minHeight: 45)
      }
      paper.line.color.frame(height: 1)
    }
  }

  @ViewBuilder private var refused: some View {
    if let why = thought.refused {
      VStack(alignment: .leading, spacing: 6) {
        Text("Your server would not take this: \(why)").font(Face.ui(16))
        Text("It is kept here. Change it and it is sent again, or take a copy.")
          .font(Face.ui(15, .medium)).foregroundStyle(paper.soft.color)
        Key("Copy", .small) { desk.copy(thought.body) }.padding(.top, 6)
      }
      .fixedSize(horizontal: false, vertical: true)
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, 16).padding(.vertical, 14)
      .overlay { RoundedRectangle(cornerRadius: 14).stroke(paper.spot.color, lineWidth: 2) }
      .accessibilityElement(children: .contain)
    }
  }
}

extension Byline {
  /// On a story's own page it is a little larger.
  fileprivate func byline(_ size: CGFloat) -> Byline {
    var it = self
    it.size = size
    return it
  }
}

/// One after the other on a line, and under each other where that is too long.
private struct FlowsOn<Parts: View>: View {
  @ViewBuilder let parts: () -> Parts
  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(alignment: .firstTextBaseline, spacing: 5) { parts().lineLimit(1) }
      VStack(alignment: .leading, spacing: 2) { parts() }
    }
    .padding(.top, 3)
  }
}

/// What is glass over a story.
struct StoryKeys: View {
  let id: String
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper

  var body: some View {
    let model = desk.pages.story
    let thought = desk.journal.thought(id)
    VStack {
      if let thought, model.edits == nil, thought.deletedAt == nil {
        GlassEffectContainer(spacing: 4) {
          HStack(spacing: 8) {
            RoundKey(.pen, "Edit") { model.edit(thought) }
            more(thought)
          }
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
        .padding(.trailing, Measure.glass).padding(.top, Measure.keys)
        .transition(.opacity)
      }
      Spacer(minLength: 0)
      if let thought, model.edits == id {
        PrintBar(isUp: desk.keyboard > 0) {
          Text(begun ?? "What it said is kept.")
            .font(Face.ui(15, .medium)).foregroundStyle(paper.soft.color)
            .lineLimit(2).minimumScaleFactor(0.8)
        } key: {
          PrintKey("Print the correction", width: 196) { model.print(thought, desk) }
        }
        .transition(.move(edge: .bottom).combined(with: .opacity))
      }
    }
    .animation(Springs.cover, value: model.edits)
  }
  private var begun: String? {
    desk.pages.story.begun.map {
      "Begun at \(Words.clock($0.wall(in: TimeZone.current.identifier).minutes))."
    }
  }

  private func more(_ thought: Thought) -> some View {
    Menu {
      if desk.journal.front(thought.day).lead?.id != thought.id {
        Button {
          desk.makeLead(thought)
        } label: {
          Label {
            Text("Make it the lead")
          } icon: {
            Sign.lead.image
          }
        }
      }
      Button {
        desk.copy(thought.body)
      } label: {
        Label {
          Text("Copy the words")
        } icon: {
          Sign.copy.image
        }
      }
      Button(role: .destructive) {
        desk.throwAway(thought)
      } label: {
        Label {
          Text("Throw away")
        } icon: {
          Sign.bin.image
        }
      }
    } label: {
      Glyph(.more).foregroundStyle(paper.ink.color).frame(width: 44, height: 44)
        .glassy(in: .circle)
    }
    .accessibilityLabel("More")
  }
}

extension Sign {
  /// For the menus of iOS, which take pictures only.
  @MainActor var image: Image {
    let side = CGSize(width: 22, height: 22)
    let drawn = UIGraphicsImageRenderer(size: side).image { at in
      UIColor.black.setFill()
      at.cgContext.addPath(
        GlyphShape(sign: self).path(in: CGRect(origin: .zero, size: side)).cgPath)
      at.cgContext.fillPath()
    }
    return Image(uiImage: drawn.withRenderingMode(.alwaysTemplate))
  }
}
