import Foundation

/// What is asked for in finding: words, "a phrase", #tags, -not, and filters, all of which have to hold. Whatever is
/// typed is a question: what is no filter is words.
public struct Query: Hashable, Sendable {
  public struct Clause: Hashable, Sendable {
    public let term: Term
    /// It must not be so.
    public let not: Bool
    public init(_ term: Term, not: Bool = false) {
      self.term = term
      self.not = not
    }
  }
  public enum Term: Hashable, Sendable {
    /// The beginning of a word, or, from five letters on, a word one letter away from it.
    case word(String)
    /// Words side by side, exactly.
    case phrase([String])
    case tag(String)
    case year(Int)
    /// 1 to 12, of any year.
    case month(Int)
    /// From one day to another, both included.
    case within(Day, Day)
    case before(Day)
    case after(Day)
    /// At a place whose name has these words side by side, the last by its beginning.
    case at([String])
    /// From one hour to another where it was written, round midnight if need be.
    case hour(Int, Int)
    case hasDrawing
    case hasPlace
    case isReply
    case isPinned
    case isNight
    case weather(Weather)
  }
  public let clauses: [Clause]
  public init(clauses: [Clause]) { self.clauses = clauses }
  public var isEmpty: Bool { clauses.isEmpty }

  public init(_ typed: String) {
    var out: [Clause] = []
    // (An iPhone writes a pair of quotation marks as “ and ”, and other keyboards have their own.)
    let text = typed.unicodeScalars.map { scalar -> Unicode.Scalar in
      switch scalar.value {
      case 0x201C...0x201F, 0xAB, 0xBB: "\""
      default: scalar
      }
    }
    for piece in Self.pieces(text) {
      if let name = piece.name, let term = Self.filter(name.lowercased(), piece.value) {
        out.append(Clause(term, not: piece.not))
        continue
      }
      // No filter after all: all that was typed is words, its name too.
      let written = piece.name.map { $0 + ":" + piece.value } ?? piece.value
      let words = Fold.words(written)
      if piece.name == nil, !piece.isQuoted, words.count == 1, written.hasPrefix("#"),
        written.dropFirst().first.map({ $0 != "#" }) == true
      {
        out.append(Clause(.tag(words[0]), not: piece.not))
      } else if words.isEmpty {
        continue
      } else if piece.name == nil, piece.isQuoted || words.count > 1 {
        // ("don't" is two words, side by side)
        out.append(Clause(.phrase(words), not: piece.not))
      } else {
        out += words.map { Clause(.word($0), not: piece.not) }
      }
    }
    clauses = out
  }

  private struct Piece {
    var not = false
    var name: String?
    var value = ""
    var isQuoted = false
  }
  /// An optional `-`, an optional `name:`, and a word or a "quoted run", one after another.
  private static func pieces(_ text: [Unicode.Scalar]) -> [Piece] {
    func string(_ range: Range<Int>) -> String {
      var out = String.UnicodeScalarView()
      out.append(contentsOf: text[range])
      return String(out)
    }
    func isSpace(_ at: Int) -> Bool {
      text[at].properties.isWhitespace || text[at].value == 0xFEFF
    }
    var out: [Piece] = []
    var at = 0
    while at < text.count {
      if isSpace(at) {
        at += 1
        continue
      }
      var piece = Piece()
      if text[at] == "-", at + 1 < text.count, !isSpace(at + 1) {
        piece.not = true
        at += 1
      }
      var end = at
      while end < text.count, text[end].isASCII, text[end].properties.isAlphabetic { end += 1 }
      if end > at, end + 1 < text.count, text[end] == ":", !isSpace(end + 1) {
        piece.name = string(at..<end)
        at = end + 1
      }
      end = at
      if text[at] == "\"" {
        piece.isQuoted = true
        end += 1
        while end < text.count, text[end] != "\"" { end += 1 }
        piece.value = string((at + 1)..<end)
        at = min(end + 1, text.count)
      } else {
        while end < text.count, !isSpace(end) { end += 1 }
        piece.value = string(at..<end)
        at = end
      }
      out.append(piece)
    }
    return out
  }

  private static func filter(_ name: String, _ value: String) -> Term? {
    let words = Fold.words(value)
    let word = words.joined(separator: " ")
    switch name {
    case "in":
      if value.utf8.count == 4, let year = digits(Substring(value)) { return .year(year) }
      if word.count >= 3,
        let month = Words.months.firstIndex(where: { $0.lowercased().hasPrefix(word) })
      {
        return .month(month + 1)
      }
      return period(value).map { .within($0.0, $0.1) }
    case "before": return period(value).map { .before($0.0) }
    case "after": return period(value).map { .after($0.1) }
    case "at": return words.isEmpty ? nil : .at(words)
    case "hour":
      let parts = value.split(separator: "-", omittingEmptySubsequences: false)
      guard (1...2).contains(parts.count), parts.allSatisfy({ $0.utf8.count <= 2 }),
        let from = digits(parts[0]), let to = digits(parts[parts.count - 1]), from < 24, to < 24
      else { return nil }
      return .hour(from, to)
    case "has": return ["sketch": Term.hasDrawing, "place": .hasPlace][word]
    case "is": return ["reply": Term.isReply, "pinned": .isPinned, "night": .isNight][word]
    case "weather": return Weather(rawValue: word).map { .weather($0) }
    default: return nil
    }
  }
  private static func digits(_ text: Substring) -> Int? {
    !text.isEmpty && text.utf8.allSatisfy { (0x30...0x39).contains($0) } ? Int(text) : nil
  }

  /// A year, a month or a day, as its first and its last day.
  private static func period(_ text: String) -> (Day, Day)? {
    let parts = text.split(separator: "-", omittingEmptySubsequences: false)
    guard (1...3).contains(parts.count), parts[0].utf8.count == 4, let year = digits(parts[0]),
      parts.dropFirst().allSatisfy({ (1...2).contains($0.utf8.count) })
    else { return nil }
    guard parts.count > 1 else {
      return (Day(year: year, month: 1, day: 1), Day(year: year, month: 12, day: 31))
    }
    guard let month = digits(parts[1]), (1...12).contains(month) else { return nil }
    let last = Day.days(in: month, of: year)
    guard parts.count > 2 else {
      return (Day(year: year, month: month, day: 1), Day(year: year, month: month, day: last))
    }
    guard let day = digits(parts[2]), (1...last).contains(day) else { return nil }
    let it = Day(year: year, month: month, day: day)
    return (it, it)
  }

  // MARK: What answers it

  /// A typed word of five letters or more also finds a word one letter away from it.
  static let typoFrom = 5

  /// Whether two words are the same but for one letter added, dropped or changed.
  static func isOneAway<A: RandomAccessCollection, B: RandomAccessCollection>(_ a: A, _ b: B)
    -> Bool
  where A.Element == UInt16, B.Element == UInt16, A.Index == Int, B.Index == Int {
    let (m, n) = (a.count, b.count)
    if abs(m - n) > 1 { return false }
    let (a0, b0) = (a.startIndex, b.startIndex)
    var i = 0
    while i < min(m, n), a[a0 + i] == b[b0 + i] { i += 1 }
    // The rest must agree after the one letter that differs.
    var (x, y) = (m >= n ? i + 1 : i, n >= m ? i + 1 : i)
    while x < m, y < n {
      if a[a0 + x] != b[b0 + y] { return false }
      x += 1
      y += 1
    }
    return true
  }

  /// `loose`: one letter away counts too. That is for finding; what is excluded is excluded by its beginning alone.
  static func answers(_ known: String, _ word: String, loose: Bool) -> Bool {
    let (k, w) = (Array(known.utf16), Array(word.utf16))
    return k.starts(with: w) || loose && w.count >= typoFrom && isOneAway(k, w)
  }

  /// Where `words` stand side by side; with `open` the last only has to begin a word.
  static func runs(_ list: [String], _ words: [String], open: Bool) -> [Int] {
    guard !words.isEmpty, list.count >= words.count else { return [] }
    return (0...(list.count - words.count)).filter { at in
      words.indices.allSatisfy { i in
        open && i == words.count - 1
          ? Array(list[at + i].utf16).starts(with: words[i].utf16) : list[at + i] == words[i]
      }
    }
  }

  /// The stretches of a text to draw the marker over, in order and apart. Nothing that was excluded.
  public func marks(in text: String) -> [Range<String.Index>] {
    let spans = Fold.spans(text)
    let list = spans.map(\.word)
    var marked: [Range<String.Index>] = []
    for clause in clauses where !clause.not {
      switch clause.term {
      case .word(let word):
        for span in spans where Self.answers(span.word, word, loose: true) {
          marked.append(span.range)
        }
      case .phrase(let words):
        for at in Self.runs(list, words, open: false) {
          marked.append(
            spans[at].range.lowerBound..<spans[at + words.count - 1].range.upperBound)
        }
      case .tag(let tag):
        for span in spans where span.word == tag && span.range.lowerBound > text.startIndex {
          let sign = text.unicodeScalars.index(before: span.range.lowerBound)
          if text.unicodeScalars[sign] == "#" { marked.append(sign..<span.range.upperBound) }
        }
      default: break
      }
    }
    marked.sort { ($0.lowerBound, $0.upperBound) < ($1.lowerBound, $1.upperBound) }
    var merged: [Range<String.Index>] = []
    for range in marked {
      if let last = merged.last, range.lowerBound <= last.upperBound {
        merged[merged.count - 1] = last.lowerBound..<max(last.upperBound, range.upperBound)
      } else {
        merged.append(range)
      }
    }
    return merged
  }
}

extension Hit {
  /// Of a long text only what is near the first mark is shown: 90 letters before it, 160 after.
  public init(_ thought: Thought, for query: Query) {
    let (text, marks) = (thought.body, query.marks(in: thought.body))
    guard text.count > 260 else {
      self.init(thought: thought, excerpt: text, marks: marks)
      return
    }
    let first = marks.first ?? text.startIndex..<text.startIndex
    var from =
      text.index(first.lowerBound, offsetBy: -90, limitedBy: text.startIndex) ?? text.startIndex
    // (from the beginning of a word to the end of one)
    if from > text.startIndex,
      let space = text[from..<first.lowerBound].firstIndex(where: \.isWhitespace)
    {
      from = text.index(after: space)
    }
    var to = text.index(first.upperBound, offsetBy: 160, limitedBy: text.endIndex) ?? text.endIndex
    if to < text.endIndex {
      to = text[first.upperBound..<to].lastIndex(where: \.isWhitespace) ?? to
    }
    let before = from > text.startIndex ? "… " : ""
    let excerpt = before + text[from..<to] + (to < text.endIndex ? " …" : "")
    // The same places, counted in what is shown.
    func moved(_ index: String.Index) -> String.Index {
      excerpt.utf8.index(
        excerpt.startIndex,
        offsetBy: before.utf8.count + text.utf8.distance(from: from, to: index))
    }
    self.init(
      thought: thought, excerpt: excerpt,
      marks: marks.filter { $0.lowerBound >= from && $0.upperBound <= to }.map {
        moved($0.lowerBound)..<moved($0.upperBound)
      })
  }
}
