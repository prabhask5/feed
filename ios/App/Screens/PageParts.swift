import SwiftUI

// What the pages have in common besides what is in the frame's own Parts.

/// The springs of the board, by their names there.
nonisolated enum Springs {
  static let snap = Animation.spring(response: 0.32, dampingFraction: 0.62)
  static let glide = Animation.spring(response: 0.42, dampingFraction: 0.75)
  static let cover = Animation.spring(response: 0.46, dampingFraction: 0.93)
  /// Stories that make room.
  static let room = Animation.timingCurve(0.32, 1.12, 0.4, 1, duration: 0.48)
  /// What is struck out closes its gap.
  static let gone = Animation.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.4)
}

/// Two keys side by side, and under each other where their words need the room.
struct TwoKeys<Keys: View>: View {
  @ViewBuilder let keys: () -> Keys
  init(@ViewBuilder keys: @escaping () -> Keys) { self.keys = keys }
  var body: some View {
    GlassEffectContainer(spacing: 4) {
      ViewThatFits(in: .horizontal) {
        HStack(alignment: .top, spacing: 10) { keys().fixedSize(horizontal: false, vertical: true) }
          .frame(minWidth: 300)
        VStack(spacing: 10) { keys() }
      }
    }
    .padding(.top, 14)
  }
}

/// A page that has nothing to show: a picture over the whole width, a headline, a line.
struct NothingHere: View {
  let picture: CatPicture.Kind
  let title: String
  var about: String?
  /// Where the keyboard is up the picture is what may lie behind it.
  let wordsFirst: Bool
  @Environment(\.paper) private var paper
  init(
    _ picture: CatPicture.Kind, _ title: String, _ about: String? = nil, wordsFirst: Bool = false
  ) {
    self.wordsFirst = wordsFirst
    self.picture = picture
    self.title = title
    self.about = about
  }
  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if !wordsFirst { cat }
      Text(title).font(Face.head(40)).tracking(40 * Headline.tracking).padding(.top, 20)
        .accessibilityAddTraits(.isHeader)
      if let about { Text(about).font(Face.text(18)).lineSpacing(3).padding(.top, 14) }
      if wordsFirst { cat.padding(.top, 20) }
    }
    .fixedSize(horizontal: false, vertical: true)
    .frame(maxWidth: .infinity, alignment: .leading)
  }
  private var cat: some View {
    CatPicture(picture, paper: paper)
      .padding(.horizontal, -Measure.margin)
      .accessibilityHidden(true)
  }
}

/// A line of what is being read, pressed into the paper.
struct Blind: View {
  let width: CGFloat?
  let height: CGFloat
  @Environment(\.paper) private var paper
  init(_ width: CGFloat? = nil, _ height: CGFloat) {
    self.width = width
    self.height = height
  }
  var body: some View {
    RoundedRectangle(cornerRadius: 3).fill(paper.dent.color)
      .frame(maxWidth: width ?? .infinity)
      .frame(height: height)
      .frame(maxWidth: .infinity, alignment: .leading)
      .accessibilityHidden(true)
  }
}

/// The shape of a list that is being read.
struct BlindRows: View {
  var count = 3
  var body: some View {
    Plate {
      ForEach(0..<count, id: \.self) { row in
        VStack(alignment: .leading, spacing: 8) {
          Blind([150, 190, 120][row % 3], 15)
          Blind([210, 170, 200][row % 3], 11)
        }
        .frame(minHeight: 64)
      }
    }
    .accessibilityElement()
    .accessibilityLabel("Being read")
  }
}

/// A line that is being taken away: struck through while the server is asked, then it fades and its gap closes.
nonisolated enum Going: Hashable, Sendable {
  case asked, gone
}

extension View {
  func going(_ state: Going?) -> some View {
    struck(state != nil).waits(state == .asked)
      .opacity(state == .gone ? 0 : 1)
      .allowsHitTesting(state == nil)
  }
}

/// The double rule under a head: 4, then 1.
struct DoubleRule: View {
  @Environment(\.paper) private var paper
  var body: some View {
    VStack(spacing: 4) {
      paper.ink.color.frame(height: 4)
      paper.ink.color.frame(height: 1)
    }
    .accessibilityHidden(true)
  }
}

/// One after the other, and on to the next line.
struct Flow: Layout {
  var gap: CGFloat = 8
  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let width = proposal.width ?? 354
    return CGSize(width: width, height: set(width, subviews).height)
  }
  func placeSubviews(
    in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
  ) {
    for (view, at) in zip(subviews, set(bounds.width, subviews).places) {
      view.place(
        at: CGPoint(x: bounds.minX + at.x, y: bounds.minY + at.y), anchor: .topLeading,
        proposal: ProposedViewSize(width: bounds.width, height: nil))
    }
  }
  private func set(_ width: CGFloat, _ views: Subviews) -> (places: [CGPoint], height: CGFloat) {
    var places: [CGPoint] = []
    var (x, y, high) = (CGFloat.zero, CGFloat.zero, CGFloat.zero)
    for view in views {
      let size = view.sizeThatFits(ProposedViewSize(width: width, height: nil))
      if x > 0, x + size.width > width {
        x = 0
        y += high
        high = 0
      }
      places.append(CGPoint(x: x, y: y))
      x += size.width + gap
      high = max(high, size.height)
    }
    return (places, y + high)
  }
}
