import Core
import SwiftUI

/// A day's paper, as it is printed: ears and name, the picture, the lead, the stories in columns, the rest in brief,
/// and the paper of the day before under it. It is given everything and decides nothing.
struct FrontPage: View {
  let front: Front
  /// The paper that lies under this one.
  let before: (day: Day, count: Int)?
  let today: Day
  var inked: Double = 1
  let open: (Thought) -> Void
  let bringUp: () -> Void
  let places: StoryPlaces
  /// A light around what came from elsewhere.
  var glow: (String) -> Int = { _ in 0 }

  @Environment(\.paper) private var paper
  @Environment(\.dynamicTypeSize) private var size
  @Environment(\.pageWidth) private var width
  @Namespace private var page
  private var large: Bool { size.isAccessibilitySize }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if large { largeTop } else { top }
      if let lead = front.lead {
        InkedPicture(scene: PictureScene(Core.Scene(of: lead)), inked: inked)
          .frame(height: 208 * width / 402)
          .padding(.top, 11)
          .contentShape(.rect)
          .onTapGesture { open(lead) }
          .accessibilityHidden(true)
        LeadStory(thought: lead) { open(lead) }
          .glows(glow(lead.id))
          .background { places.reader(of: lead, isLead: true) }
          .id(lead.id)
          .padding(.horizontal, Measure.margin)
          .padding(.top, 14)
          .matchedGeometryEffect(
            id: lead.id, in: page, properties: .position, anchor: .topLeading
          )
          .transition(.opacity)
        stories
      } else {
        nothing
      }
      beneath
    }
    .foregroundStyle(paper.ink.color)
  }

  // MARK: The head

  private var ears: (String, String) {
    (
      Words.sky(front.day, front.lead?.weather),
      Words.edition(
        newest: front.all.map(\.writtenAt).max().flatMap { newest in
          front.all.first { $0.writtenAt == newest }?.minutes
        }, isOver: front.day < today) + " edition"
    )
  }

  private var top: some View {
    ZStack(alignment: .topLeading) {
      HStack(alignment: .top) {
        Text(ears.0.replacing(", ", with: ",\n", maxReplacements: 1))
        Spacer(minLength: 110)
        Text(ears.1.replacing(" ", with: "\n", maxReplacements: 1)).multilineTextAlignment(
          .trailing)
      }
      .lineHeight(.multiple(factor: 1.3))
      .padding(.top, 88)
      Text("Feed").font(Face.name(88)).frame(maxWidth: .infinity)
        // (the line on which the name stands is 134 from the top)
        .alignmentGuide(.top) { $0[.firstTextBaseline] - 134 }
        .accessibilityHidden(true)
      VStack(spacing: 0) {
        paper.ink.color.frame(height: 1)
        HStack(alignment: .firstTextBaseline) {
          Text(Words.dateWithYear(front.day)).accessibilityAddTraits(.isHeader)
          Spacer(minLength: 8)
          Text(Words.thoughts(front.count)).contentTransition(.numericText())
        }
        .frame(height: 27)
        paper.ink.color.frame(height: 1)
      }
      .padding(.top, 152)
    }
    .font(Face.ui(13))
    .padding(.horizontal, Measure.margin)
  }

  /// Ears under each other, then the name, then the date.
  private var largeTop: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(ears.0)
      Text(ears.1)
      Text("Feed").font(Face.name(88)).frame(maxWidth: .infinity).accessibilityHidden(true)
      paper.ink.color.frame(height: 1)
      Text(Words.dateWithYear(front.day)).accessibilityAddTraits(.isHeader)
      Text(Words.thoughts(front.count))
      paper.ink.color.frame(height: 1)
    }
    .font(Face.ui(13))
    .fixedSize(horizontal: false, vertical: true)
    .padding(.horizontal, Measure.margin)
    .padding(.top, 74)
  }

  // MARK: The stories

  @ViewBuilder private var stories: some View {
    let columns = front.columns
    if !columns.isEmpty {
      let count = large || columns.count == 1 ? 1 : 2
      paper.line.color.frame(height: 1).padding(.top, 12).padding(.horizontal, Measure.margin)
      StoryColumns(count: count) {
        ForEach(Array(columns.enumerated()), id: \.element.id) { at, thought in
          ColumnStory(thought: thought, isFirst: at < count, places: places) { open(thought) }
            .glows(glow(thought.id))
            .matchedGeometryEffect(
              id: thought.id, in: page, properties: .position, anchor: .topLeading
            )
            .transition(.asymmetric(insertion: .uncovered, removal: .opacity))
            .animation(Springs.room.delay(Double(at) * 0.016), value: front)
        }
      }
      .background {
        if count == 2 {
          paper.line.color.frame(width: 1).frame(maxWidth: .infinity)
        }
      }
      .padding(.horizontal, Measure.margin)
      .padding(.top, 12)
    }
    if !front.brief.isEmpty {
      Text("In brief").font(Face.ui(15, .bold)).accessibilityAddTraits(.isHeader)
        .padding(.top, 16).padding(.bottom, 8).padding(.horizontal, Measure.margin)
      LazyVStack(spacing: 0) {
        ForEach(front.brief) { thought in
          BriefStory(thought: thought) { open(thought) }
            .glows(glow(thought.id))
            .background { places.reader(of: thought, isLead: false) }
            .transition(.opacity)
        }
      }
      .padding(.horizontal, Measure.margin)
    }
  }

  private var nothing: some View {
    VStack(alignment: .leading, spacing: 0) {
      if front.day == today {
        NothingHere(
          .stand, "Nothing happened today. Yet.", "The first thing you write is the front page.")
      } else {
        NothingHere(.stand, "Nothing happened that day.")
      }
    }
    .padding(.horizontal, Measure.margin)
    .padding(.top, 20)
  }

  // MARK: The paper under it

  @ViewBuilder private var beneath: some View {
    if let before {
      let under = Paper(weekday: before.day.weekday, night: paper.night)
      Button(action: bringUp) {
        ViewThatFits(in: .horizontal) {
          HStack {
            Text(Words.beneath(before.day, today: today))
            Spacer(minLength: 12)
            Text(Words.thoughts(before.count))
          }
          .lineLimit(1)
          VStack(alignment: .leading, spacing: 4) {
            Text(Words.beneath(before.day, today: today))
            Text(Words.thoughts(before.count))
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        }
        .font(Face.ui(16))
        .foregroundStyle(under.ink.color)
        .padding(.horizontal, 20).padding(.top, 18)
        .frame(maxWidth: .infinity, minHeight: 200, alignment: .top)
        .background {
          UnevenRoundedRectangle(topLeadingRadius: 14, topTrailingRadius: 14)
            .fill(under.paper.color)
            .shadow(color: .black.opacity(0.35), radius: 7, y: -2)
            // (It goes on under the foot of the screen, however short today is and however far the page is pulled.)
            .padding(.bottom, -900)
        }
        .contentShape(.rect)
      }
      .buttonStyle(Lifts())
      .padding(.horizontal, 10)
      .background { places.beneathReader }
      .frame(height: 150, alignment: .top)
      .padding(.top, 26)
      .accessibilityHint("Opens that day’s paper")
    } else {
      Color.clear.frame(height: Measure.foot)
    }
  }
}

/// The paper under this one comes up a little under the finger.
private struct Lifts: ButtonStyle {
  @Environment(\.accessibilityReduceMotion) private var still
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.offset(y: configuration.isPressed && !still ? -6 : 0)
      .animation(Springs.snap, value: configuration.isPressed)
  }
}

// MARK: - One story

/// When and where, with a ring before it while it has not been sent.
struct Byline: View {
  let thought: Thought
  var onlyTime = false
  var size: CGFloat = 13
  @Environment(\.paper) private var paper

  static func words(_ thought: Thought) -> String {
    Words.clock(thought.minutes) + (thought.place.map { ", " + Words.at($0) } ?? "")
  }
  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 7) {
      if thought.waits {
        Circle().stroke(paper.spot.color, lineWidth: 2).frame(width: 7.6, height: 7.6)
          .alignmentGuide(.firstTextBaseline) { $0[.bottom] - 1 }
          .transition(.scale.combined(with: .opacity))
      }
      Text(onlyTime ? Words.clock(thought.minutes) : Self.words(thought))
    }
    .font(Face.ui(size))
    .foregroundStyle(paper.soft.color)
    .animation(Springs.snap, value: thought.waits)
  }
}

private struct LeadStory: View {
  let thought: Thought
  let open: () -> Void
  var body: some View {
    let (headline, story) = Core.Headline.split(thought.body)
    Button(action: open) {
      VStack(alignment: .leading, spacing: 0) {
        if let drawing = thought.drawing { Drawing(id: drawing, height: 160).padding(.bottom, 8) }
        if !headline.isEmpty { HeadText(headline) }
        if !story.isEmpty {
          StoryText(
            story.split(whereSeparator: \.isNewline).joined(separator: " "), 19, leading: 1.36
          )
          .lineLimit(6)
          .padding(.top, 8)
        }
        Byline(thought: thought).padding(.top, 6)
      }
      .contentShape(.rect)
    }
    .buttonStyle(PressedPaper())
    .reads(thought, isLead: true)
  }
}

private struct ColumnStory: View {
  let thought: Thought
  let isFirst: Bool
  let places: StoryPlaces
  let open: () -> Void
  @Environment(\.paper) private var paper
  var body: some View {
    VStack(spacing: 0) {
      if !isFirst { paper.line.color.frame(height: 1).padding(.top, 12).padding(.bottom, 11) }
      Button(action: open) {
        VStack(alignment: .leading, spacing: 0) {
          if let drawing = thought.drawing { Drawing(id: drawing, height: 92).padding(.bottom, 6) }
          if !thought.body.isEmpty { StoryText(thought.body, 18, leading: 1.28).lineLimit(9) }
          Byline(thought: thought).padding(.top, 4)
        }
        .contentShape(.rect)
      }
      .buttonStyle(PressedPaper())
      .background { places.reader(of: thought, isLead: false) }
      .reads(thought, isLead: false)
    }
  }
}

private struct BriefStory: View {
  let thought: Thought
  let open: () -> Void
  @Environment(\.paper) private var paper
  var body: some View {
    Button(action: open) {
      VStack(spacing: 0) {
        paper.line.color.frame(height: 1)
        HStack(alignment: .firstTextBaseline, spacing: 14) {
          StoryText(thought.body.isEmpty ? "A drawing" : thought.body, 17, leading: 1.35)
            .lineLimit(2)
          Byline(thought: thought, onlyTime: true)
        }
        .padding(.vertical, 9)
      }
      .contentShape(.rect)
    }
    .buttonStyle(PressedPaper())
    .reads(thought, isLead: false)
  }
}

/// What is pressed on paper gets a little darker.
struct PressedPaper: ButtonStyle {
  @Environment(\.paper) private var paper
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.background {
      RoundedRectangle(cornerRadius: 12)
        .fill(paper.ink.color.opacity(configuration.isPressed ? 0.09 : 0)).padding(-6)
    }
  }
}

extension View {
  /// A story is one element: its words, its time, its place, and whether it leads.
  fileprivate func reads(_ thought: Thought, isLead: Bool) -> some View {
    accessibilityElement(children: .ignore)
      .accessibilityLabel(
        [
          thought.body.isEmpty ? "A drawing" : thought.body, Byline.words(thought),
          isLead ? "The lead" : nil, thought.waits ? "Not sent yet" : nil,
        ].compactMap { $0 }.joined(separator: ". ")
      )
      .accessibilityAddTraits(.isButton)
      .modifier(StoryActions(thought: thought, isLead: isLead))
  }
}

// MARK: - Columns

/// Each story goes where there is most room. What is set is measured once for each width.
private struct StoryColumns: Layout {
  let count: Int
  static let gap: CGFloat = 28

  struct Cache {
    var width: CGFloat = -1
    var heights: [CGFloat] = []
    var columns: [[Int]] = []
  }
  func makeCache(subviews: Subviews) -> Cache { Cache() }
  func updateCache(_ cache: inout Cache, subviews: Subviews) { cache = Cache() }

  private func wide(_ width: CGFloat) -> CGFloat {
    (width - CGFloat(count - 1) * Self.gap) / CGFloat(count)
  }
  private func set(_ width: CGFloat, _ subviews: Subviews, _ cache: inout Cache) {
    guard cache.width != width || cache.heights.count != subviews.count else { return }
    let offer = ProposedViewSize(width: wide(width), height: nil)
    cache.width = width
    cache.heights = subviews.map { $0.sizeThatFits(offer).height }
    cache.columns = Columns.set(cache.heights.map(Double.init), in: count)
  }
  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) -> CGSize {
    let width = proposal.width ?? 354
    set(width, subviews, &cache)
    let high = cache.columns.map { $0.reduce(0) { $0 + cache.heights[$1] } }.max() ?? 0
    return CGSize(width: width, height: high)
  }
  func placeSubviews(
    in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache
  ) {
    set(bounds.width, subviews, &cache)
    let offer = ProposedViewSize(width: wide(bounds.width), height: nil)
    for (column, stories) in cache.columns.enumerated() {
      var y = bounds.minY
      let x = bounds.minX + CGFloat(column) * (wide(bounds.width) + Self.gap)
      for story in stories {
        subviews[story].place(at: CGPoint(x: x, y: y), anchor: .topLeading, proposal: offer)
        y += cache.heights[story]
      }
    }
  }
}

/// A new story is uncovered from its top, once the others have begun to make room.
private struct Uncovering: ViewModifier, @MainActor Animatable {
  var shown: CGFloat
  var animatableData: CGFloat {
    get { shown }
    set { shown = newValue }
  }
  func body(content: Content) -> some View {
    let part = max(0, (shown - 0.35) / 0.65)
    content.mask(alignment: .top) {
      GeometryReader { box in Rectangle().frame(height: box.size.height * part) }.padding(-6)
    }
  }
}
extension AnyTransition {
  fileprivate static var uncovered: AnyTransition {
    .modifier(active: Uncovering(shown: 0), identity: Uncovering(shown: 1))
  }
}

// MARK: - Where the stories stand

/// The places of a page's stories within it, for those that lift out of it. They are kept in the page's own
/// coordinates, so that scrolling asks for nothing.
final class StoryPlaces {
  nonisolated static let space = "front"
  private struct Stands {
    var box: CGRect
    /// The size of its letters there, as a part of their size on its own page.
    let size: CGFloat
    let isLead: Bool
  }
  private var stands: [String: Stands] = [:]
  private(set) var beneath: CGFloat = 0
  /// How far the page is scrolled.
  var scrolled: CGFloat = 0

  func place(of id: String) -> StoryPlace? {
    guard let it = stands[id] else { return nil }
    let box = it.box.offsetBy(dx: 0, dy: -scrolled)
    return StoryPlace(
      place: box.insetBy(dx: -10, dy: -6), words: box.minY, size: it.size, isLead: it.isLead)
  }
  var beneathNow: CGFloat { beneath - scrolled }

  func reader(of thought: Thought, isLead: Bool) -> some View {
    let head = Core.Headline.split(thought.body).headline
    let own = head.isEmpty ? 22 : Headline.size(head.utf16.count)
    let size = isLead ? 1 : 18 / own
    return Color.clear.onGeometryChange(for: CGRect.self) {
      $0.frame(in: .named(Self.space))
    } action: { [weak self] in
      self?.stands[thought.id] = Stands(box: $0, size: size, isLead: isLead)
    }
  }
  var beneathReader: some View {
    Color.clear.onGeometryChange(for: CGFloat.self) {
      $0.frame(in: .named(Self.space)).minY
    } action: { [weak self] in
      self?.beneath = $0
    }
  }
}

extension PictureScene {
  init(_ scene: Core.Scene) {
    self.init(
      hour: scene.hour, moon: scene.moon, sky: Sky(rawValue: scene.sky.rawValue) ?? .clear,
      ground: Ground(rawValue: scene.ground.rawValue) ?? .roofs, seed: scene.seed)
  }
}

/// The day's picture, while the roller goes over it.
private struct InkedPicture: View, @MainActor Animatable {
  let scene: PictureScene
  var inked: Double
  @Environment(\.paper) private var paper
  var animatableData: Double {
    get { inked }
    set { inked = newValue }
  }
  var body: some View { DayPicture(scene: scene, paper: paper, inked: inked) }
}
