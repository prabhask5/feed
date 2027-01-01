import Core
import SwiftUI

/// The blank page: what is on it, and how it is printed.
@MainActor @Observable final class WriteModel {
  var text = ""
  @ObservationIgnored let hand = FieldHand()
  /// When the words that came back were begun: until the first key.
  private(set) var begun: Moment?
  /// What the quiet line says for a moment.
  private(set) var said: String?
  private(set) var shakes = 0

  @ObservationIgnored private var draft: Draft?
  @ObservationIgnored private var isRead = false
  @ObservationIgnored private var keeps: Task<Void, Never>?
  @ObservationIgnored private var says: Task<Void, Never>?

  /// What was begun and not printed is on the page again.
  func read(_ journal: Journal) {
    guard !isRead, journal.isRead else { return }
    isRead = true
    guard text.isEmpty, let kept = journal.draft, !kept.text.isEmpty else { return }
    draft = kept
    text = kept.text
    begun = kept.begun
    hand.show(kept.text)
    hand.begin(at: kept.cursor)
  }

  /// A letter was written: kept a quarter of a second after the last one.
  func typed(_ desk: Desk) {
    begun = nil
    if text.isEmpty {
      draft = nil
    } else if draft == nil {
      draft = Draft(text: text)
    }
    keeps?.cancel()
    keeps = Task { [weak self] in
      try? await Task.sleep(for: .milliseconds(250))
      if !Task.isCancelled { self?.keep(desk.journal) }
    }
  }
  func keep(_ journal: Journal) {
    keeps?.cancel()
    keeps = nil
    guard isRead else { return }
    draft?.text = text
    draft?.cursor = hand.cursor
    journal.draft = text.isEmpty ? nil : draft
  }

  /// Words from a link, a widget or the share sheet: under what is there already.
  func take(_ words: String, _ desk: Desk) {
    text = text.isEmpty ? words : text + "\n" + words
    hand.show(text)
    typed(desk)
    hand.begin(at: text.utf16.count)
  }

  func print(_ desk: Desk) {
    hand.settle()
    let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !words.isEmpty else {
      shakes += 1
      Haptics.shared.play(.error)
      Sounds.shared.play(.no)
      return
    }
    let box = hand.box
    var printed = draft ?? Draft(text: words)
    printed.text = words
    do {
      // It is on this iPhone for good before its sheet moves.
      try desk.journal.print(printed)
    } catch {
      Haptics.shared.play(.error)
      desk.say("No room left.", "It is still on the page.", seconds: 8)
      return
    }
    keeps?.cancel()
    draft = nil
    begun = nil
    desk.press.print(box, paper: desk.paper) {
      text = ""
      hand.empty()
    }
    say(desk.journal.isReached ? "Printed. Page one." : "Printed, and kept here.")
  }

  private func say(_ line: String) {
    says?.cancel()
    said = Press.isStill ? line : ""
    says = Task { [weak self] in
      if !Press.isStill { try? await Task.sleep(for: .milliseconds(700)) }
      guard !Task.isCancelled else { return }
      self?.said = line
      UIAccessibility.post(notification: .announcement, argument: line)
      try? await Task.sleep(for: .milliseconds(2200))
      if !Task.isCancelled { self?.said = nil }
    }
  }
}

struct WriteScreen: View {
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper
  @Environment(\.scenePhase) private var phase
  @Environment(\.pageWidth) private var width
  private static let top: CGFloat = 131

  var body: some View {
    @Bindable var model = desk.pages.write
    ZStack(alignment: .topLeading) {
      paper.paper.color.onTapGesture { model.hand.begin() }
      Text(Words.date(desk.today))
        .font(Face.ui(16)).lineLimit(2).minimumScaleFactor(0.8)
        .frame(maxWidth: width - 180, minHeight: 46, alignment: .leading)
        .padding(.leading, Measure.margin).padding(.top, Measure.keys)
        .allowsHitTesting(false)
      InkRule(off: !desk.journal.isReached, sent: desk.journal.sent)
        .padding(.horizontal, Measure.margin).padding(.top, 118)
        .allowsHitTesting(false)
      ZStack(alignment: .topLeading) {
        if model.text.isEmpty {
          HeadText("What’s the news?", leading: 1.14)
            .foregroundStyle(paper.paper.mixed(paper.ink, 0.42).color)
            .padding(.top, 9)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
        ThoughtField(
          .write, text: $model.text, hand: model.hand, paper: paper,
          width: width - 2 * Measure.margin, top: 9
        ) { model.print(desk) }
        .accessibilityHint("What’s the news?")
      }
      .shakes(model.shakes)
      .padding(.horizontal, Measure.margin)
      .padding(.top, Self.top)
      .padding(.bottom, max(desk.keyboard + 72, 172))
    }
    .foregroundStyle(paper.ink.color)
    .knowsItsWidth()
    .ignoresSafeArea()
    .onAppear {
      desk.pages.papers.open = nil
      model.read(desk.journal)
      if writes { model.hand.begin() }
    }
    .onDisappear { model.keep(desk.journal) }
    .onChange(of: desk.journal.isRead) { model.read(desk.journal) }
    .onChange(of: model.text) { model.typed(desk) }
    .onChange(of: phase) { if phase != .active { model.keep(desk.journal) } }
    .onChange(of: writes) { if writes { model.hand.begin() } else { model.hand.end() } }
    .onChange(of: desk.bar.tops) { model.hand.begin() }
  }

  /// The keyboard waits behind the lock and behind Connect.
  private var writes: Bool { !desk.lock.isLocked && desk.before == nil }
}

/// What is glass on the blank page: the way to today's paper, and the key that prints.
struct WriteKeys: View {
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper
  @Environment(\.dynamicTypeSize) private var size
  @State private var way = CGRect.zero

  var body: some View {
    let count = desk.journal.front(desk.today).count
    VStack(spacing: 0) {
      HStack {
        Spacer()
        Button {
          desk.go(.paper(desk.today), from: way)
        } label: {
          HStack(spacing: 8) {
            Glyph(.paper)
            HStack(spacing: 0) {
              Text("Paper, ")
              RollingNumber(value: count)
            }
            .font(Face.ui(16))
          }
          .padding(.horizontal, 15)
          .frame(minHeight: 44)
          .glassy(in: .capsule)
        }
        .buttonStyle(Gives())
        .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { way = $0 }
        .accessibilityLabel("Today’s paper, \(Words.thoughts(count))")
      }
      .padding(.trailing, Measure.glass)
      .padding(.top, Measure.keys + 1)
      Spacer(minLength: 0)
      PrintBar(isUp: desk.keyboard > 0) {
        QuietLine()
      } key: {
        PrintKey("Print it", width: 148) { desk.pages.write.print(desk) }
      }
    }
    .foregroundStyle(paper.ink.color)
  }
}

/// A line at the left and the key that prints at the right, 10 over the keyboard, or over the bar while that is away.
struct PrintBar<Line: View, PrintsIt: View>: View {
  let isUp: Bool
  @ViewBuilder let line: () -> Line
  @ViewBuilder let key: () -> PrintsIt
  @Environment(Desk.self) private var desk
  @Environment(\.dynamicTypeSize) private var size

  var body: some View {
    let set =
      size.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .trailing, spacing: 6))
      : AnyLayout(HStackLayout(spacing: 10))
    set {
      line().frame(maxWidth: .infinity, alignment: .leading).padding(.leading, 8)
      key()
    }
    .padding(.horizontal, Measure.glass)
    .padding(.bottom, isUp ? desk.keyboard + 10 : 100)
    .animation(.timingCurve(0.3, 0.9, 0.3, 1, duration: 0.42), value: desk.keyboard)
  }
}

struct PrintKey: View {
  let title: String
  let width: CGFloat
  let press: () -> Void
  @Environment(\.paper) private var paper
  init(_ title: String, width: CGFloat, press: @escaping () -> Void) {
    self.title = title
    self.width = width
    self.press = press
  }
  var body: some View {
    Button(action: press) {
      Text(title).font(Face.ui(18, .bold)).foregroundStyle(paper.on.color)
        .lineLimit(1).minimumScaleFactor(0.6)
        .padding(.horizontal, 14)
        .frame(width: width).frame(minHeight: 52)
        .glassy(paper.spot.color, in: .capsule)
    }
    .buttonStyle(Gives(to: 1.13))
  }
}

/// The time, the place and the moon. It ticks each minute without a movement.
private struct QuietLine: View {
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper

  var body: some View {
    let model = desk.pages.write
    Group {
      if let said = model.said {
        SetLine(text: said)
      } else if let begun = model.begun {
        let clock = Words.clock(begun.wall(in: TimeZone.current.identifier).minutes)
        Text("begun at \(clock.prefix { $0 != " " })")
      } else {
        TimelineView(.everyMinute) { now in
          Text(line(now.date)).transaction { $0.animation = nil }
        }
      }
    }
    .font(Face.ui(15, .medium)).foregroundStyle(paper.soft.color)
    .lineLimit(1)
  }
  private func line(_ now: Date) -> String {
    let minutes = Moment(now).wall(in: TimeZone.current.identifier).minutes
    return [
      Words.clock(minutes), desk.journal.here.map(Words.at), Words.moon(desk.today).lowercased(),
    ].compactMap { $0 }.joined(separator: ", ")
  }
}
