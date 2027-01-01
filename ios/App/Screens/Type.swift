import SwiftUI
import UIKit

// How thoughts are set.

extension EnvironmentValues {
  /// How wide the screen is. A page has its words within `Measure.margin` of it.
  @Entry var pageWidth: CGFloat = 402
}

extension View {
  /// The height of a line, as a part of the letters' size; and each paragraph from the side its own letters ask for.
  func set(_ leading: CGFloat) -> some View {
    lineHeight(.multiple(factor: leading))
      .writingDirection(strategy: .contentBased)
      .multilineTextAlignment(strategy: .writingDirectionBased)
  }

  /// The page knows how wide it is, and nothing of it is measured twice.
  func knowsItsWidth() -> some View { modifier(KnowsWidth()) }
}

private struct KnowsWidth: ViewModifier {
  @State private var width: CGFloat = 402
  func body(content: Content) -> some View {
    content.environment(\.pageWidth, width)
      .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
  }
}

/// How large a headline is set: by its letters, grown with the text size of the iPhone by half at most, and never so
/// large that its longest word would have to be broken.
enum HeadSize {
  static func of(_ text: String, letters: Int? = nil, grown: CGFloat, width: CGFloat) -> CGFloat {
    let base = Headline.size(letters ?? text.utf16.count)
    let size = base * min(max(grown, 0.85), 1.5)
    // (By far most words fit: only long ones are measured.)
    let longest = text.split(whereSeparator: \.isWhitespace).max { $0.utf16.count < $1.utf16.count }
    guard let longest, longest.utf16.count > 9, CGFloat(longest.utf16.count) * size * 0.45 > width,
      longest.utf16.count <= 28, let font = UIFont(name: Face.head, size: size)
    else { return size }
    let wide = (String(longest) as NSString).size(withAttributes: [
      .font: font, .kern: size * Headline.tracking,
    ]).width
    return wide > width ? max(20, size * width / wide * 0.985) : size
  }
}

/// A headline, at the size that its letters give it.
struct HeadText: View {
  let text: String
  var leading: CGFloat
  @Environment(\.pageWidth) private var width
  @ScaledMetric(relativeTo: .title) private var grown: CGFloat = 1

  init(_ text: String, leading: CGFloat = Headline.leading) {
    self.text = text
    self.leading = leading
  }
  var body: some View {
    let size = HeadSize.of(text, grown: grown, width: width - 2 * Measure.margin)
    Text(text)
      .font(.custom(Face.head, fixedSize: size))
      .tracking(size * Headline.tracking)
      .set(leading)
      .fixedSize(horizontal: false, vertical: true)
      .frame(maxWidth: .infinity, alignment: .leading)
  }
}

/// A story.
struct StoryText: View {
  let text: String
  let size: CGFloat
  let leading: CGFloat
  init(_ text: String, _ size: CGFloat, leading: CGFloat) {
    self.text = text
    self.size = size
    self.leading = leading
  }
  var body: some View {
    Text(text).font(Face.text(size)).set(leading)
      .frame(maxWidth: .infinity, alignment: .leading)
  }
}
