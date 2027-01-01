import Foundation

// How a day is set: how large, in which columns, and what its picture is of. The same on every device, and the same as
// the web app has it.

public enum Headline {
  /// In points, by how many letters there are.
  public static func size(_ text: String) -> Double { size(letters: text.utf16.count) }
  public static func size(letters: Int) -> Double {
    switch letters {
    case ...24: 52
    case ...62: 42
    case ...100: 34
    case ...180: 28
    default: 23
    }
  }
  /// The size of an empty page's question: that of a usual thought.
  public static let empty = size(letters: 50)

  /// Up to 180 letters it is all headline. Past that its first sentence is, if it has 12 to 140 letters, and otherwise
  /// it is all story.
  public static func split(_ text: String) -> (headline: String, story: String) {
    let units = Array(text.utf16)
    guard units.count > 180 else { return (text, "") }
    for at in 12...140 where at + 1 < units.count {
      // (the sentence ends within one line: a line's end is no letter of it)
      if at == 12, units[..<12].contains(where: isLineEnd) { break }
      if [0x2E, 0x21, 0x3F, 0x2026].contains(units[at]), isSpace(units[at + 1]) {
        let head = String(decoding: units[...at], as: UTF16.self)
        let rest = String(decoding: units[(at + 1)...], as: UTF16.self)
        return (head, rest.trimmingCharacters(in: .whitespacesAndNewlines))
      }
      if isLineEnd(units[at]) { break }
    }
    return ("", text)
  }
  private static func isLineEnd(_ unit: UInt16) -> Bool {
    [0x0A, 0x0D, 0x2028, 0x2029].contains(unit)
  }
  private static func isSpace(_ unit: UInt16) -> Bool {
    Unicode.Scalar(unit).map { $0.properties.isWhitespace || $0.value == 0xFEFF } ?? false
  }
}

/// Which stories stand in which column. Each goes where there is most room.
public enum Columns {
  /// What a story takes besides its letters, in letters: its byline and the rule over it.
  static let overhead = 60

  /// By how high each of them is, with the space after it: the places of each column's stories.
  public static func set(_ heights: [Double], in count: Int = 2) -> [[Int]] {
    var high = [Double](repeating: 0, count: max(count, 1))
    var columns = [[Int]](repeating: [], count: max(count, 1))
    for (at, height) in heights.enumerated() {
      let column = high.indices.min { high[$0] < high[$1] } ?? 0
      columns[column].append(at)
      high[column] += height
    }
    return columns
  }

  /// The same by their letters, for whoever can't measure them: one column for a single story.
  public static func set(_ stories: [Thought]) -> [[Thought]] {
    guard stories.count > 1 else { return stories.isEmpty ? [] : [stories] }
    let heights = stories.map { Double(overhead + $0.body.utf16.count) }
    return set(heights).map { $0.map { stories[$0] } }
  }
}

/// What the picture of a day is of: it follows from the lead alone.
public struct Scene: Hashable, Sendable {
  public enum Sky: String, CaseIterable, Sendable { case clear, cloud, rain, snow }
  public enum Ground: String, CaseIterable, Sendable { case roofs, towers, train, shop, trees }
  /// The hour with its minutes, 0 to 24.
  public var hour: Double
  /// 0 new, 0.5 full.
  public var moon: Double
  public var sky: Sky
  public var ground: Ground
  /// What makes one row of roofs differ from another.
  public var seed: String

  public init(hour: Double, moon: Double, sky: Sky, ground: Ground, seed: String) {
    self.hour = hour
    self.moon = moon
    self.sky = sky
    self.ground = ground
    self.seed = seed
  }
  public init(of lead: Thought) {
    self.init(day: lead.day, minutes: lead.minutes, place: lead.place, weather: lead.weather)
  }
  public init(day: Day, minutes: Int, place: String?, weather: Weather?) {
    let ground = Self.ground(place)
    self.init(
      hour: Double(minutes) / 60, moon: Words.moonPhase(day), sky: Self.sky(weather),
      ground: ground, seed: day.text + (place ?? ground.rawValue))
  }

  static func sky(_ weather: Weather?) -> Sky {
    switch weather {
    case .clear, .wind, nil: .clear
    case .cloud, .fog: .cloud
    case .rain, .storm: .rain
    case .snow: .snow
    }
  }

  /// Words in a place's name that say what kind of place it is. The first that fits is it.
  private static let kinds: [(Ground, Set<String>)] = [
    (.roofs, ["home", "house", "flat", "apartment", "my place"]),
    (
      .train,
      [
        "train", "trains", "station", "railway", "metro", "subway", "tram", "underground",
        "platform", "airport", "bus",
      ]
    ),
    (
      .shop,
      [
        "shop", "store", "market", "bakery", "cafe", "café", "coffee", "bar", "pub", "restaurant",
        "bookshop", "library",
      ]
    ),
    (
      .towers,
      [
        "work", "office", "studio", "school", "campus", "university", "college", "downtown",
        "hospital", "tower",
      ]
    ),
    (
      .trees,
      [
        "out", "outside", "park", "garden", "gardens", "wood", "woods", "forest", "trail", "river",
        "lake", "beach", "harbour", "harbor", "meadow", "meadows", "mount", "hill", "seat",
        "island",
      ]
    ),
  ]
  static func ground(_ place: String?) -> Ground {
    guard let place, !place.isEmpty else { return .roofs }
    // (The web asks for a border between an ASCII letter and anything else, so "é" ends a word there: "café" itself is
    // never one of its words, and neither is it here.)
    var words: [String] = [""]
    for scalar in place.unicodeScalars {
      if scalar.isASCII, scalar.properties.isAlphabetic || scalar == "_" || ("0"..."9") ~= scalar {
        words[words.count - 1].unicodeScalars.append(scalar)
      } else if words.last != "" {
        words.append("")
      }
    }
    let small = Set(words.map { $0.lowercased() })
    let whole = place.lowercased()
    for (ground, known) in kinds {
      if !small.isDisjoint(with: known) { return ground }
      if ground == .roofs, whole.range(of: #"\bmy place\b"#, options: .regularExpression) != nil {
        return ground
      }
    }
    var sum: UInt32 = 0
    for unit in place.utf16 { sum = sum &* 31 &+ UInt32(unit) }
    return Ground.allCases[Int(sum % UInt32(Ground.allCases.count))]
  }
}
