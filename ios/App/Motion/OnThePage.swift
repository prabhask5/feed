import SwiftUI

struct Printed<Page: View, Shape: View>: View {
  let ready: Bool
  @ViewBuilder let page: () -> Page
  @ViewBuilder let shape: () -> Shape
  init(
    ready: Bool, @ViewBuilder page: @escaping () -> Page,
    @ViewBuilder shape: @escaping () -> Shape
  ) {
    self.ready = ready
    self.page = page
    self.shape = shape
  }
  var body: some View { if ready { page() } else { shape() } }
}

/// What a day's picture is of.
nonisolated struct PictureScene: Hashable, Sendable {
  enum Sky: String, Hashable, Sendable { case clear, cloud, rain, snow }
  enum Ground: String, Hashable, Sendable { case roofs, towers, train, shop, trees }
  /// The hour with its minutes, 0 to 24.
  var hour: Double
  /// 0 new, 0.5 full.
  var moon: Double
  var sky: Sky
  var ground: Ground
  var seed: String
}

struct DayPicture: View {
  let scene: PictureScene
  let paper: Paper
  var inked: Double = 1
  var body: some View { paper.picturePaper.color }
}

struct Crossword: View {
  enum Square: Sendable { case written, quiet, today }
  let squares: [Square]
  let paper: Paper
  var inked: Double = 1
  static let across = 21
  var body: some View { paper.square.color }
}

struct CatPicture: View {
  enum Kind: String, CaseIterable { case stand, rack, under, clues, hole, ink, way }
  let kind: Kind
  let paper: Paper
  init(_ kind: Kind, paper: Paper) {
    self.kind = kind
    self.paper = paper
  }
  var body: some View { paper.picturePaper.color }
}

struct LockPicture: View {
  enum Cat { case asleep, awake, gone }
  var open: Double
  var cat: Cat
  let paper: Paper
  var body: some View { paper.paper.color }
}

struct PressPicture: View {
  /// How far paper has been drawn in, 0 to 1. From 0.5 on it is printed.
  var thread: Double
  var runs: Bool
  /// How much has been brought, 0 to 1. Nil: no papers fall.
  var share: Double?
  let paper: Paper
  var body: some View { paper.paper.color }
}

struct InkRule: View {
  var off: Bool
  /// How many have been sent: ink runs along it for each more.
  var sent: Int
  var body: some View { Rectangle().frame(height: 4) }
}

struct RollingNumber: View {
  let value: Int
  var body: some View { Text(value, format: .number) }
}

struct SetLine: View {
  let text: String
  var body: some View { Text(text) }
}

struct ClueAnswer: View {
  let letters: String
  var solved: Bool
  var body: some View { Text(letters) }
}

struct Marked: View {
  let text: String
  let spans: [Range<String.Index>]
  var body: some View { Text(text) }
}

extension View {
  func waits(_ waits: Bool) -> some View { self }
  func struck(_ struck: Bool) -> some View { strikethrough(struck) }
  func shakes(_ times: Int) -> some View { self }
  func glows(_ times: Int) -> some View { self }
  /// The glass over what is under the finger. `at` is in the view's own coordinates; nil takes it away.
  func loupe(at: CGPoint?, name: String) -> some View { self }
}
