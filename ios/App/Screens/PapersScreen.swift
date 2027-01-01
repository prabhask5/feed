import Core
import SwiftUI

/// The rack: where each paper stands is worked out and never measured, so that fifty years of them cost what a month
/// does, and a paper that folds back finds its place before it is drawn.
@MainActor @Observable final class PapersModel {
  enum Shelf: Identifiable {
    case month(Month)
    case row([Month.Folded], isLast: Bool)
    var id: Int {
      switch self {
      case .month(let month): -month.id
      case .row(let papers, _): papers.first?.day.number ?? 0
      }
    }
  }
  struct Measures: Equatable {
    var width: CGFloat = 402
    var across = 3
    /// How much larger than usual the text is.
    var grown: CGFloat = 1
    var head: CGFloat { 32 + 29 * grown }
    var tile: CGFloat { 134 * grown }
    static let gap = CGSize(width: 13, height: 18)
    var wide: CGFloat {
      (width - 2 * Measure.margin - CGFloat(across - 1) * Self.gap.width) / CGFloat(across)
    }
  }

  private(set) var shelves: [Shelf] = []
  private(set) var measures = Measures()
  @ObservationIgnored private var tops: [CGFloat] = []
  @ObservationIgnored private var stands: [Day: (shelf: Int, column: Int)] = [:]
  @ObservationIgnored private var months: [Month] = []
  /// The top of the first shelf on the page.
  @ObservationIgnored var origin: CGFloat = 186
  @ObservationIgnored var scrolled: CGFloat = 0
  /// The paper that was open last: it folds back onto its tile, and the tile gives.
  @ObservationIgnored var open: Day?
  private(set) var landed: (day: Day, times: Int)?

  func set(_ months: [Month], _ measures: Measures) {
    guard months != self.months || measures != self.measures || shelves.isEmpty else { return }
    self.months = months
    if measures != self.measures { self.measures = measures }
    var shelves: [Shelf] = []
    tops = []
    stands = [:]
    var y: CGFloat = 0
    for month in months {
      tops.append(y)
      shelves.append(.month(month))
      y += measures.head
      for from in stride(from: 0, to: month.papers.count, by: measures.across) {
        let row = Array(month.papers[from..<min(from + measures.across, month.papers.count)])
        let isLast = from + measures.across >= month.papers.count
        for (column, paper) in row.enumerated() { stands[paper.day] = (shelves.count, column) }
        tops.append(y)
        shelves.append(.row(row, isLast: isLast))
        y += measures.tile + (isLast ? 0 : Measures.gap.height)
      }
    }
    self.shelves = shelves
  }

  /// Where a day's tile is on the screen.
  func tile(of day: Day) -> CGRect? {
    guard let at = stands[day] else { return nil }
    return CGRect(
      x: Measure.margin + CGFloat(at.column) * (measures.wide + Measures.gap.width),
      y: origin + tops[at.shelf] - scrolled, width: measures.wide, height: measures.tile)
  }
  /// The month that is looked at.
  var month: Month? {
    let y = max(0, scrolled + 200 - origin)
    return months.last { month in
      guard let first = month.papers.first, let at = stands[first.day] else { return false }
      return tops[at.shelf] - measures.head <= y
    } ?? months.first
  }
  func land() {
    guard let open else { return }
    landed = (open, (landed?.times ?? 0) + 1)
    self.open = nil
  }
}

struct PapersScreen: View {
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper
  @Environment(\.dynamicTypeSize) private var size
  @ScaledMetric(relativeTo: .body) private var grown: CGFloat = 1
  @State private var at = ScrollPosition()
  @State private var width: CGFloat = 402

  var body: some View {
    let model = desk.pages.papers
    let months = desk.journal.book.months
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        Title("Papers").padding(.trailing, 60)
        if desk.journal.isRead, months.isEmpty {
          NothingHere(
            .rack, "No papers so far.", "Every day you write becomes one, and lands here.")
        } else {
          FindKey { desk.show(.find) }
          Printed(ready: desk.journal.isRead) { rack } shape: { RackShape() }
        }
      }
      .padding(.horizontal, Measure.margin)
      .padding(.top, 64)
      .padding(.bottom, Measure.foot)
      .frame(maxWidth: .infinity, alignment: .leading)
      .coordinateSpace(.named("rack"))
    }
    .scrollPosition($at)
    .scrollIndicators(.hidden)
    .ignoresSafeArea(.container)
    .dissolves()
    .foregroundStyle(paper.ink.color)
    .background(paper.paper.color, ignoresSafeAreaEdges: .all)
    .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
    .onScrollGeometryChange(for: CGFloat.self) { $0.contentOffset.y + $0.contentInsets.top } action: {
      model.scrolled = $1
    }
    .onAppear {
      fill()
      desk.tileOf = { [weak model] in model?.tile(of: $0) }
      comeBack()
    }
    .onChange(of: months) { fill() }
    .onChange(of: measures) { fill() }
    .onChange(of: desk.bar.tops) { withAnimation(Springs.cover) { at.scrollTo(edge: .top) } }
  }

  private var measures: PapersModel.Measures {
    .init(width: width, across: size.isAccessibilitySize ? 2 : 3, grown: max(1, grown))
  }
  private func fill() { desk.pages.papers.set(desk.journal.book.months, measures) }

  /// Where one left it; and if the paper that was open last is not in sight there, where that one stands.
  private func comeBack() {
    let model = desk.pages.papers
    var y = max(0, model.scrolled)
    if let open = model.open, let tile = model.tile(of: open) {
      if tile.minY < 130 || tile.maxY > 700 { y = max(0, tile.minY + model.scrolled - 330) }
      Task {
        try? await Task.sleep(for: .milliseconds(560))
        model.land()
      }
    }
    model.scrolled = y
    if y > 0 { at.scrollTo(y: y) }
  }

  private var rack: some View {
    let model = desk.pages.papers
    return LazyVStack(alignment: .leading, spacing: 0) {
      ForEach(model.shelves) { shelf in
        switch shelf {
        case .month(let month): MonthHead(month: month, today: desk.today, high: model.measures.head)
        case .row(let papers, let isLast):
          HStack(alignment: .top, spacing: PapersModel.Measures.gap.width) {
            ForEach(papers) { paper in
              Tile(
                folded: paper, width: model.measures.wide, height: model.measures.tile,
                landed: model.landed.flatMap { $0.day == paper.day ? $0.times : nil } ?? 0
              ) { desk.go(.paper(paper.day), from: model.tile(of: paper.day)) }
            }
          }
          .padding(.bottom, isLast ? 0 : PapersModel.Measures.gap.height)
        }
      }
    }
    .onGeometryChange(for: CGFloat.self) { $0.frame(in: .named("rack")).minY } action: {
      model.origin = $0
    }
  }
}

/// It looks like the field that takes its place.
private struct FindKey: View {
  let press: () -> Void
  @Environment(\.paper) private var paper
  var body: some View {
    Button(action: press) {
      HStack(spacing: 10) {
        Glyph(.find)
        Text("Find a story").font(Face.ui(17, .medium)).foregroundStyle(paper.soft.color)
        Spacer(minLength: 0)
      }
      .padding(.horizontal, 16)
      .frame(minHeight: 50)
      .glassy(in: .capsule)
    }
    .buttonStyle(Gives(to: 1.02))
    .padding(.top, 4).padding(.bottom, 6)
  }
}

private struct MonthHead: View {
  let month: Month
  let today: Day
  let high: CGFloat
  var body: some View {
    HStack(alignment: .firstTextBaseline) {
      Text(
        Words.months[month.month - 1] + (month.year == today.year ? "" : " \(String(month.year))")
      )
      .font(Face.head(26))
      Spacer(minLength: 8)
      Text("\(Words.figures(month.count)) \(month.count == 1 ? "thought" : "thoughts")")
        .font(Face.ui(16)).contentTransition(.numericText())
    }
    .lineLimit(1).minimumScaleFactor(0.6)
    .padding(.bottom, 12)
    .frame(height: high, alignment: .bottom)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
  }
}

/// A folded paper: on its day's colour, thicker for two thoughts, and thicker still for three and more.
private struct Tile: View {
  let folded: Month.Folded
  let width: CGFloat
  let height: CGFloat
  let landed: Int
  let open: () -> Void
  @Environment(\.paper) private var page
  @State private var glows = 0

  var body: some View {
    let paper = Paper(weekday: folded.day.weekday, night: page.night)
    let shape = UnevenRoundedRectangle(
      topLeadingRadius: 3, bottomLeadingRadius: 5, bottomTrailingRadius: 5, topTrailingRadius: 3)
    Button(action: open) {
      VStack(alignment: .leading, spacing: 0) {
        HStack(alignment: .firstTextBaseline) {
          Text(String(folded.day.dayOfMonth)).font(Face.head(27))
          Spacer(minLength: 2)
          Text(Words.days[folded.day.weekday].prefix(3)).font(Face.ui(13))
        }
        .lineLimit(1).minimumScaleFactor(0.6)
        paper.line.color.frame(height: 1).padding(.vertical, 6)
        Text(folded.words.isEmpty ? "A drawing" : folded.words)
          .font(Face.text(14)).set(17 / 14).lineLimit(4)
          .frame(maxWidth: .infinity, alignment: .leading)
        Spacer(minLength: 0)
      }
      .foregroundStyle(paper.ink.color)
      .padding(.horizontal, 9).padding(.vertical, 7)
      .frame(width: width, height: height)
      .background {
        ZStack {
          ForEach((0..<max(0, min(3, folded.count) - 1)).reversed(), id: \.self) { sheet in
            shape.fill(paper.paper.mixed(Hue(0x000000), 0.22).color)
              .rotationEffect(.degrees(sheet.isMultiple(of: 2) ? 0.5 : -0.5))
              .offset(x: CGFloat(sheet + 1) * 2.2, y: CGFloat(sheet + 1) * 3.2)
          }
          shape.fill(
            paper.paper.color.shadow(.inner(color: .black.opacity(0.24), radius: 2.5, y: -2))
              .shadow(.inner(color: .white.opacity(0.22), radius: 0, y: 1))
              .shadow(.drop(color: .black.opacity(0.36), radius: 4.5, y: 4)))
        }
      }
      .contentShape(.rect)
    }
    .buttonStyle(TileGives())
    .keyframeAnimator(initialValue: CGFloat(1), trigger: landed) { tile, scale in
      tile.scaleEffect(scale)
    } keyframes: { _ in
      CubicKeyframe(1.06, duration: 0.06)
      SpringKeyframe(1, duration: 0.3, spring: .init(response: 0.32, dampingRatio: 0.62))
    }
    .glows(glows)
    // (Nobody writes here while looking at the rack: what changes comes from another device.)
    .onChange(of: folded.count) { glows += 1 }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("\(Words.dateWithYear(folded.day)). \(Words.thoughts(folded.count))")
    .accessibilityAddTraits(.isButton)
  }
}

private struct TileGives: ButtonStyle {
  @Environment(\.accessibilityReduceMotion) private var still
  func makeBody(configuration: Configuration) -> some View {
    let down = configuration.isPressed && !still
    configuration.label
      .rotation3DEffect(.degrees(down ? 9 : 0), axis: (x: 1, y: 0, z: 0), perspective: 0.5)
      .scaleEffect(down ? 1.04 : 1)
      .animation(Springs.glide, value: down)
  }
}

private struct RackShape: View {
  var body: some View {
    VStack(alignment: .leading, spacing: 18) {
      Blind(140, 26).padding(.top, 22)
      ForEach(0..<4, id: \.self) { _ in
        HStack(spacing: 13) { ForEach(0..<3, id: \.self) { _ in Blind(nil, 134) } }
      }
    }
    .accessibilityElement()
    .accessibilityLabel("The papers are being read")
  }
}

/// What is glass over the rack.
struct PapersKeys: View {
  @Environment(Desk.self) private var desk
  var body: some View {
    RoundKey(.settings, "Settings") { desk.go(.settings(.list)) }
      .padding(.trailing, Measure.glass).padding(.top, Measure.keys)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
  }
}
