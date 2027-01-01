import Foundation

/// A clue of the crossword: its answer is what a year's thoughts add up to.
public struct Clue: Identifiable, Hashable, Sendable {
  public enum Kind: String, CaseIterable, Sendable {
    case weekday, hour, place, month, sky, word, longest, quiet
  }
  public let kind: Kind
  public let clue: String
  /// What goes in the boxes, in capitals. A space is a gap between them.
  public let answer: String
  /// Said beside it once it is solved.
  public let note: String
  public var id: Kind { kind }
  public init(kind: Kind, clue: String, answer: String, note: String) {
    self.kind = kind
    self.clue = clue
    self.answer = answer
    self.note = note
  }
}

/// A year as a crossword, a square a day, and three clues. They are chosen by the date alone, so that every device asks
/// the same.
public struct BackPage: Hashable, Sendable {
  public let year: Int
  public let thoughts: Int
  /// From 1 January to the year's end, or to today in this one: whether something was written.
  public let squares: [Bool]
  /// How many days have a thought.
  public let written: Int
  /// None while there is too little to go on.
  public let clues: [Clue]
  /// Under this many thoughts a year has no crossword yet.
  public static let enough = 10
  public var hasEnough: Bool { thoughts >= Self.enough }
  public func day(_ square: Int) -> Day { Day(year: year, month: 1, day: 1) + square }

  public init(year: Int, thoughts: [Thought], today: Day) {
    self.year = year
    self.thoughts = thoughts.count
    let first = Day(year: year, month: 1, day: 1)
    let last = min(Day(year: year, month: 12, day: 31), today)
    let days = Set(thoughts.map(\.day))
    squares =
      first <= last ? (first.number...last.number).map { days.contains(Day(number: $0)) } : []
    written = days.count
    guard thoughts.count >= Self.enough else {
      clues = []
      return
    }
    let all = Self.all(thoughts, squares, first)
    // Three of those that can be asked, moving on by three every day.
    let start = today.number * 3 + 2
    clues = (0..<min(3, all.count)).map { all[(start + $0) % all.count] }
  }

  private static let hours = [
    "TWELVE", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE", "TEN",
    "ELEVEN",
  ]
  /// The most boxes a row has room for.
  private static let longest = 13

  /// A number in words up to ninety-nine.
  static func boxed(_ n: Int) -> String {
    let teens =
      [""] + hours.dropFirst() + [
        "TWELVE", "THIRTEEN", "FOURTEEN", "FIFTEEN", "SIXTEEN", "SEVENTEEN", "EIGHTEEN",
        "NINETEEN",
      ]
    let tens = [
      "", "", "TWENTY", "THIRTY", "FORTY", "FIFTY", "SIXTY", "SEVENTY", "EIGHTY", "NINETY",
    ]
    if n < 20 { return teens[n] }
    if n > 99 { return String(n) }
    return n % 10 == 0 ? tens[n / 10] : "\(tens[n / 10]) \(teens[n % 10])"
  }

  /// The first part of a place's name, if there is room for it.
  static func placed(_ name: String) -> String? {
    var out = String.UnicodeScalarView()
    for scalar in name.prefix(while: { $0 != "," }).uppercased().unicodeScalars {
      switch scalar.properties.generalCategory {
      case .uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter,
        .decimalNumber, .letterNumber, .otherNumber:
        out.append(scalar)
      default: if scalar == " " { out.append(scalar) }
      }
    }
    let answer = String(out).trimmingCharacters(in: .whitespaces)
    return answer.isEmpty || answer.unicodeScalars.count > longest ? nil : answer
  }

  /// What is counted most often. Of two counted alike the one that comes first in their order.
  private static func most<Key: Hashable>(
    _ thoughts: [Thought], by isFirst: (Key, Key) -> Bool, _ of: (Thought) -> Key?
  ) -> (key: Key, count: Int)? {
    var counts: [Key: Int] = [:]
    for thought in thoughts { if let key = of(thought) { counts[key, default: 0] += 1 } }
    return most(counts, by: isFirst)
  }
  private static func most<Key: Hashable>(_ counts: [Key: Int], by isFirst: (Key, Key) -> Bool) -> (
    key: Key, count: Int
  )? {
    counts.max { $0.value == $1.value ? isFirst($1.key, $0.key) : $0.value < $1.value }
      .map { ($0.key, $0.value) }
  }
  /// As JavaScript sets words in order: by their UTF-16 units.
  private static func isBefore(_ a: String, _ b: String) -> Bool {
    a.utf16.lexicographicallyPrecedes(b.utf16)
  }

  private static func all(_ thoughts: [Thought], _ squares: [Bool], _ first: Day) -> [Clue] {
    var out: [Clue] = []
    func ask(_ kind: Clue.Kind, _ clue: String, _ answer: String, _ note: String) {
      out.append(Clue(kind: kind, clue: clue, answer: answer, note: note))
    }
    func ofAll(_ n: Int) -> String { "\(Words.figures(n)) of \(Words.figures(thoughts.count))" }

    // Monday first, as a week is read.
    if let it = most(thoughts, by: <, { ($0.day.weekday + 6) % 7 }) {
      ask(
        .weekday, "Your busiest day of the week", Words.days[(it.key + 1) % 7].uppercased(),
        ofAll(it.count))
    }
    if let it = most(thoughts, by: <, { $0.minutes / 60 }) {
      ask(
        .hour, "The hour your head is loudest", hours[it.key % 12],
        "\(Words.figures(it.count)) came after \(Words.hour(it.key))")
    }
    // (Two of a thousand are not most of it: places may have been switched on yesterday.)
    if let it = most(thoughts, by: isBefore, { $0.place }), let answer = placed(it.key),
      it.count * 10 >= thoughts.count
    {
      ask(.place, "Where most of it happens", answer, ofAll(it.count))
    }
    if let it = most(thoughts, by: <, { $0.day.month }) {
      ask(
        .month, "Your fullest month", Words.months[it.key - 1].uppercased(),
        "\(Words.figures(it.count)) \(it.count == 1 ? "thought" : "thoughts")")
    }
    if let it = most(thoughts, by: isBefore, { $0.weather?.rawValue }) {
      ask(.sky, "The sky you think best under", it.key.uppercased(), ofAll(it.count))
    }
    if let it = favourite(thoughts) {
      ask(
        .word, "The word you keep coming back to", it.key.uppercased(),
        "in \(Words.figures(it.count)) thoughts")
    }

    // The longest that says where it was written; of two as long, the earlier.
    var best: (thought: Thought, place: String, length: Int)?
    for thought in thoughts {
      guard let place = thought.place.flatMap(placed) else { continue }
      let length = thought.body.utf16.count
      if let best,
        length < best.length || length == best.length && thought.writtenAt >= best.thought.writtenAt
      {
        continue
      }
      best = (thought, place, length)
    }
    if let best {
      ask(
        .longest, "Where your longest thought was written", best.place,
        "\(Words.count(in: best.thought.body)) words")
    }

    // A silence between two thoughts of the year, and not the days before the first of them.
    var quiet = (days: 0, end: 0)
    var run = 0
    if let from = squares.firstIndex(of: true), let to = squares.lastIndex(of: true) {
      for at in from...to {
        run = squares[at] ? 0 : run + 1
        if run > quiet.days { quiet = (run, at) }
      }
    }
    if quiet.days > 1 {
      ask(
        .quiet, "Your longest quiet spell", boxed(quiet.days),
        "days, in \(Words.months[(first + quiet.end).month - 1])")
    }
    return out
  }

  /// Of those with four letters or more that say something, in at least three thoughts.
  private static func favourite(_ thoughts: [Thought]) -> (key: String, count: Int)? {
    var counts: [String: Int] = [:]
    for thought in thoughts {
      let words = Fold.words(thought.body)
      let little = LittleWords.of(words)
      // Once for each thought: a word said ten times in one is not what a year is about.
      for word in Set(words) {
        let length = word.unicodeScalars.count
        guard (4...longest).contains(length), !little.contains(word),
          !word.utf8.allSatisfy({ (0x30...0x39).contains($0) })
        else { continue }
        counts[word, default: 0] += 1
      }
    }
    return most(counts, by: isBefore).flatMap { $0.count >= 3 ? $0 : nil }
  }
}
