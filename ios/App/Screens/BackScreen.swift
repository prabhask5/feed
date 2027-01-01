import Core
import SwiftUI
import UIKit

/// The years that were counted. One that was there stays while it is counted again, so that nothing flickers.
@MainActor @Observable final class BackModel {
  private(set) var years: [Int: BackPage] = [:]
  @ObservationIgnored fileprivate var inkedOn: [Int: Day] = [:]

  fileprivate func count(_ year: Int, _ desk: Desk) async {
    let page = await desk.journal.backPage(year, today: desk.today)
    if years[year] != page { years[year] = page }
  }
  /// Before the paper turns over, so that the year is in its picture. Nobody waits longer for it than can be felt.
  func ready(_ year: Int, _ desk: Desk) async {
    guard years[year] == nil, desk.journal.isRead else { return }
    let counting = Task { await count(year, desk) }
    for _ in 0..<15 where years[year] == nil { try? await Task.sleep(for: .milliseconds(8)) }
    _ = counting
  }
}

/// The year as a crossword: a square for each day, and three clues about what was written.
struct BackScreen: View {
  let year: Int
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper
  @State private var at = ScrollPosition()

  var body: some View {
    let model = desk.pages.back
    let counted = model.years[year]
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        Title("The back page").padding(.trailing, 76).frame(minHeight: 56, alignment: .topLeading)
        DoubleRule().padding(.bottom, 10)
        if let counted, !counted.hasEnough {
          early(counted.thoughts)
        } else {
          Printed(ready: counted != nil, atOnce: true) {
            if let counted { Year(page: counted, year: year).id(year) }
          } shape: {
            // (What is counted has the very same shape: squares without a day, clues without an answer.)
            Year(page: nil, year: year)
          }
        }
      }
      .padding(.horizontal, Measure.margin)
      .padding(.top, 62)
      .padding(.bottom, Measure.foot)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .scrollPosition($at)
    .scrollIndicators(.hidden)
    .ignoresSafeArea(.container)
    .dissolves()
    .foregroundStyle(paper.ink.color)
    .background(paper.paper.color, ignoresSafeAreaEdges: .all)
    .onAppear { desk.pages.papers.open = nil }
    .onChange(of: desk.bar.tops) { withAnimation(Springs.cover) { at.scrollTo(edge: .top) } }
    .task(id: "\(year) \(desk.today.number) \(desk.journal.book.count) \(desk.journal.isRead)") {
      guard desk.journal.isRead else { return }
      await model.count(year, desk)
    }
  }

  @ViewBuilder private func early(_ count: Int) -> some View {
    let many = count == 0 ? "None" : Words.number(count)
    if year == desk.today.year {
      NothingHere(
        .clues, "Too early for a crossword.",
        "Come back when you have written ten thoughts. \(many) so far.")
    } else {
      NothingHere(
        .clues, "Too few for a crossword.", "It takes ten thoughts. \(many) in \(String(year)).")
    }
  }
}

private struct Year: View {
  /// Nil while it is counted.
  let page: BackPage?
  let year: Int
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper
  @Environment(\.dynamicTypeSize) private var size
  @State private var inked = 0.0
  @State private var solved = false
  @State private var grid = CGRect.zero
  /// The square under the finger.
  @State private var glass: (at: CGPoint, square: Int)?
  @State private var spoken = 0

  private var first: Day { Day(year: year, month: 1, day: 1) }
  private var count: Int {
    page?.squares.count
      ?? (min(Day(year: year, month: 12, day: 31), desk.today).number - first.number + 1)
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      StoryText(says, 18, leading: 1.33).padding(.bottom, 12)
      Crossword(squares: squares, paper: paper, inked: page == nil ? 1 : inked)
        .onGeometryChange(for: CGRect.self) {
          $0.frame(in: .global)
        } action: {
          grid = $0
        }
        .overlay {
          if page != nil {
            Color.clear.contentShape(.rect)
              .gesture(
                HoldToLook {
                  look($0)
                } letGo: {
                  open($0)
                }
              )
              .gesture(
                SidewaysLook {
                  look($0)
                } letGo: {
                  open($0)
                })
          }
        }
        .loupe(at: glass?.at, name: glass.map { name($0.square) } ?? "") { at, size in
          CrosswordLens(squares: squares, paper: paper, at: at, width: size.width)
        }
        .zIndex(2)
        .accessibilityElement()
        .accessibilityLabel("The days of \(String(year))")
        .accessibilityValue(name(min(spoken, count - 1)))
        .accessibilityHint("Swipe up or down for another day")
        .accessibilityAdjustableAction { way in
          spoken = min(max(spoken + (way == .increment ? 1 : -1), 0), count - 1)
        }
        .accessibilityAction { open(square: min(spoken, count - 1), from: nil) }
      Text("Hold the glass over a square. Let go to open its day.")
        .font(Face.ui(15, .medium)).foregroundStyle(paper.soft.color)
        .lineLimit(size.isAccessibilitySize ? nil : 1).minimumScaleFactor(0.85)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.top, 9).padding(.bottom, 8)
        .accessibilityHidden(true)
      if let page {
        ForEach(Array(page.clues.enumerated()), id: \.element.id) { at, clue in
          ClueView(number: at + 1, clue: clue, solved: solved)
        }
      } else {
        ForEach(0..<3, id: \.self) { at in
          VStack(alignment: .leading, spacing: 9) {
            Blind([230, 190, 250][at], 16)
            Blind([150, 120, 190][at], 28)
          }
          .padding(.top, 12)
        }
      }
    }
    .onAppear { spoken = max(0, count - 1) }
    .onAppear { comes() }
  }

  private var says: String {
    let whose = year == desk.today.year ? "Your year" : String(year)
    guard let page else { return "\(whose) as a crossword. White squares are the days you wrote." }
    return page.written == 1
      ? "\(whose) as a crossword. The white square is the one day you wrote. Black ones kept quiet."
      : "\(whose) as a crossword. White squares are the \(Words.figures(page.written)) days you wrote. Black ones kept quiet."
  }

  private var squares: [Crossword.Square] {
    guard let page else { return Array(repeating: .written, count: max(0, count)) }
    return page.squares.enumerated().map { at, isWritten in
      first + at == desk.today ? .today : isWritten ? .written : .quiet
    }
  }

  /// The first time a day the squares are inked; and the clues are solved each time one comes.
  private func comes() {
    guard page != nil else { return }
    let model = desk.pages.back
    let isInked = Press.isStill || model.inkedOn[year] == desk.today
    if isInked { inked = 1 }
    solved = Press.isStill
    guard !solved else { return }
    Task {
      // (Once the paper has turned over: what is in its picture is there when it lies.)
      try? await Task.sleep(for: .milliseconds(60))
      for _ in 0..<80 where desk.press.isMoving { try? await Task.sleep(for: .milliseconds(16)) }
      if !isInked {
        model.inkedOn[year] = desk.today
        Haptics.shared.play(.rise)
        withAnimation(.linear(duration: 0.52)) { inked = 1 }
        try? await Task.sleep(for: .milliseconds(360))
      }
      solved = true
      Sounds.shared.play(.letters)
    }
  }

  // MARK: Under the glass

  private func isWritten(_ square: Int) -> Bool {
    guard let page, page.squares.indices.contains(square) else { return false }
    return page.squares[square]
  }
  private func name(_ square: Int) -> String {
    let words = Words.date(first + square)
    return isWritten(square) ? words : "\(words). A quiet day"
  }

  private func look(_ at: CGPoint) {
    let side = grid.width / CGFloat(Crossword.across)
    guard side > 0 else { return }
    let column = min(max(Int(at.x / side), 0), Crossword.across - 1)
    let row = max(Int(at.y / side), 0)
    let square = min(row * Crossword.across + column, count - 1)
    glass = (at, square)
  }

  private func open(_ isMeant: Bool) {
    guard let square = glass?.square else { return }
    glass = nil
    guard isMeant else { return }
    let side = grid.width / CGFloat(Crossword.across)
    let box = CGRect(
      x: grid.minX + CGFloat(square % Crossword.across) * side,
      y: grid.minY + CGFloat(square / Crossword.across) * side, width: side, height: side)
    Task {
      // (The glass has gone first: it would stay in the picture of the page.)
      if !Press.isStill { try? await Task.sleep(for: .milliseconds(200)) }
      open(square: square, from: box)
    }
  }
  /// A quiet day stays shut.
  private func open(square: Int, from box: CGRect?) {
    let day = first + square
    guard isWritten(square) || day == desk.today else { return Haptics.shared.play(.tick) }
    desk.go(.paper(day), from: box)
  }
}

private struct ClueView: View {
  let number: Int
  let clue: Clue
  let solved: Bool
  @Environment(\.paper) private var paper
  @Environment(\.dynamicTypeSize) private var size
  var body: some View {
    VStack(alignment: .leading, spacing: 7) {
      Text("\(number). \(clue.clue)").font(Face.ui(17))
        .fixedSize(horizontal: false, vertical: true)
      let set =
        size.isAccessibilitySize
        ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
        : AnyLayout(HStackLayout(spacing: 14))
      set {
        ClueAnswer(letters: clue.answer, solved: solved, nth: number)
        Text(clue.note).font(Face.ui(15, .medium)).foregroundStyle(paper.soft.color)
          .opacity(solved ? 1 : 0)
          .animation(.easeOut(duration: 0.3).delay(0.19 * Double(number)), value: solved)
      }
    }
    .padding(.top, 8)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("\(clue.clue): \(clue.answer.capitalized). \(clue.note)")
  }
}

/// The glass comes after an eighth of a second under a finger that stays.
private struct HoldToLook: UIGestureRecognizerRepresentable {
  let look: @MainActor (CGPoint) -> Void
  let letGo: @MainActor (Bool) -> Void
  func makeUIGestureRecognizer(context: Context) -> UILongPressGestureRecognizer {
    let hold = UILongPressGestureRecognizer()
    hold.minimumPressDuration = 0.12
    hold.allowableMovement = 8
    return hold
  }
  func handleUIGestureRecognizerAction(_ hold: UILongPressGestureRecognizer, context: Context) {
    switch hold.state {
    case .began, .changed: look(context.converter.localLocation)
    case .ended: letGo(true)
    default: letGo(false)
    }
  }
}

/// And at once under one that goes sideways. One that goes up or down scrolls.
private struct SidewaysLook: UIGestureRecognizerRepresentable {
  let look: @MainActor (CGPoint) -> Void
  let letGo: @MainActor (Bool) -> Void
  func makeCoordinator(converter: CoordinateSpaceConverter) -> SidewaysPan.Hand {
    SidewaysPan.Hand()
  }
  func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
    let pan = UIPanGestureRecognizer()
    pan.maximumNumberOfTouches = 1
    pan.delegate = context.coordinator
    return pan
  }
  func handleUIGestureRecognizerAction(_ pan: UIPanGestureRecognizer, context: Context) {
    switch pan.state {
    case .began, .changed: look(context.converter.localLocation)
    case .ended: letGo(true)
    default: letGo(false)
    }
  }
}

/// The year, on glass: pressed, the one before, and round again to this one.
struct BackKeys: View {
  let year: Int
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper
  var body: some View {
    let other = desk.journal.yearBefore(year, today: desk.today)
    Button {
      desk.go(.back(other), by: .leaf(other < year ? .older : .newer))
    } label: {
      Text(String(year)).font(Face.ui(16)).monospacedDigit()
        .foregroundStyle(paper.ink.color)
        .padding(.horizontal, 15).frame(minHeight: 44)
        .glassy(in: .capsule)
    }
    .buttonStyle(Gives())
    .disabled(other == year)
    .accessibilityLabel(
      other == year
        ? "The year \(String(year))" : "The year \(String(year)). Shows \(String(other))"
    )
    .padding(.trailing, Measure.glass).padding(.top, Measure.keys)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
  }
}
