import Foundation

/// Every thought's words, so that a question over a lifetime is answered between two letters. Thoughts are numbered as
/// they come; one that changes is added again under a new number and its old entry is struck out, so that nothing that is
/// written down ever moves.
struct Index: Sendable {
  private struct Entry {
    let id: String
    let writtenAt: Int64
    /// Its words are `words[from..<to]`, in order.
    let from: Int32
    let to: Int32
    let day: Int32
    /// Year * 100 + month.
    let month: Int32
    /// Among the distinct names of places, or -1.
    let place: Int32
    let hour: Int8
    let flags: UInt8
    let weather: Int8
    let tags: [UInt32]
    var isAlive = true
  }
  private static let (drawing, reply, pinned, night): (UInt8, UInt8, UInt8, UInt8) = (1, 2, 4, 8)

  private var numbers: [String: UInt32] = [:]
  /// The vocabulary, end to end: a question goes over all of it.
  private var letters: [UInt16] = []
  private var starts: [Int32] = [0]
  /// For each word, the entries that have it.
  private var postings: [[UInt32]] = []
  private var words: [UInt32] = []
  private var entries: [Entry] = []
  private var byID: [String: UInt32] = [:]
  private var places: [[String]] = []
  private var placeNumbers: [String: Int32] = [:]
  /// Entries, the newest thought first.
  private var newest: [UInt32] = []

  var count: Int { byID.count }
  /// How much of it is struck out: past a half it is worth making anew.
  var waste: Double { entries.isEmpty ? 0 : 1 - Double(byID.count) / Double(entries.count) }

  init() {}
  /// All at once. `goOn` is asked now and then, with how many are in: false ends it there.
  init(_ thoughts: [Thought], goOn: (Int) -> Bool = { _ in true }) {
    entries.reserveCapacity(thoughts.count)
    byID.reserveCapacity(thoughts.count)
    for (n, thought) in thoughts.enumerated() {
      append(thought)
      if n % 1000 == 999, !goOn(n + 1) { break }
    }
    var all = entries.indices.map { UInt32($0) }
    all.sort { isLater($0, $1) }
    newest = all
  }

  private func isLater(_ a: UInt32, _ b: UInt32) -> Bool {
    let (x, y) = (entries[Int(a)].writtenAt, entries[Int(b)].writtenAt)
    return x == y ? entries[Int(a)].id > entries[Int(b)].id : x > y
  }

  private mutating func number(_ word: String) -> UInt32 {
    if let known = numbers[word] { return known }
    let new = UInt32(postings.count)
    numbers[word] = new
    letters.append(contentsOf: word.utf16)
    starts.append(Int32(letters.count))
    postings.append([])
    return new
  }

  private mutating func append(_ thought: Thought) {
    let at = UInt32(entries.count)
    let from = words.count
    Fold.each(thought.body) { words.append(number($0)) }
    for i in from..<words.count where postings[Int(words[i])].last != at {
      postings[Int(words[i])].append(at)
    }
    var place: Int32 = -1
    if let name = thought.place {
      place = placeNumbers[name] ?? Int32(places.count)
      if place == places.count {
        places.append(Fold.words(name))
        placeNumbers[name] = place
      }
    }
    let parts = thought.day.parts
    var flags: UInt8 = 0
    if thought.drawing != nil { flags |= Self.drawing }
    if thought.isReply { flags |= Self.reply }
    if thought.pinned { flags |= Self.pinned }
    if Sun.isNight(thought) { flags |= Self.night }
    let tags = Tags.of(thought.body).map { number(Fold.fold($0)) }
    entries.append(
      Entry(
        id: thought.id, writtenAt: thought.writtenAt.ms, from: Int32(from), to: Int32(words.count),
        day: Int32(thought.day.number), month: Int32(parts.year * 100 + parts.month), place: place,
        hour: Int8(thought.minutes / 60), flags: flags,
        weather: thought.weather.flatMap { Weather.allCases.firstIndex(of: $0) }.map { Int8($0) }
          ?? -1, tags: tags))
    byID[thought.id] = at
  }

  mutating func add(_ thought: Thought) {
    remove(thought.id)
    guard thought.deletedAt == nil else { return }
    append(thought)
    let new = UInt32(entries.count - 1)
    var (low, high) = (0, newest.count)
    while low < high {
      let middle = (low + high) / 2
      if isLater(newest[middle], new) { low = middle + 1 } else { high = middle }
    }
    newest.insert(new, at: low)
  }
  mutating func remove(_ id: String) {
    guard let at = byID.removeValue(forKey: id) else { return }
    entries[Int(at)].isAlive = false
  }

  // MARK: Asking

  /// True where a word of the thought, or of its place, answers.
  private func mask(_ word: String, loose: Bool) -> [Bool] {
    var mask = [Bool](repeating: false, count: entries.count)
    let wanted = Array(word.utf16)
    let isLoose = loose && wanted.count >= Query.typoFrom
    letters.withUnsafeBufferPointer { letters in
      for n in postings.indices {
        let (from, to) = (Int(starts[n]), Int(starts[n + 1]))
        guard to - from >= wanted.count - 1 else { continue }
        let known = letters[from..<to]
        if known.starts(with: wanted)
          || isLoose && known.count <= wanted.count + 1 && Query.isOneAway(known, wanted)
        {
          for at in postings[n] { mask[Int(at)] = true }
        }
      }
    }
    let there = places.map { $0.contains { Query.answers($0, word, loose: loose) } }
    if there.contains(true) {
      for at in entries.indices {
        let place = entries[at].place
        if place >= 0, there[Int(place)] { mask[at] = true }
      }
    }
    return mask
  }

  private func mask(_ phrase: [String]) -> [Bool] {
    var mask = [Bool](repeating: false, count: entries.count)
    let wanted = phrase.compactMap { numbers[$0] }
    guard wanted.count == phrase.count,
      // (among the entries of its rarest word)
      let rarest = wanted.min(by: { postings[Int($0)].count < postings[Int($1)].count })
    else { return mask }
    for at in postings[Int(rarest)] {
      let entry = entries[Int(at)]
      var from = Int(entry.from)
      while from + wanted.count <= Int(entry.to) {
        if wanted.indices.allSatisfy({ words[from + $0] == wanted[$0] }) {
          mask[Int(at)] = true
          break
        }
        from += 1
      }
    }
    return mask
  }

  private func test(_ clause: Query.Clause) -> (Int, Entry) -> Bool {
    func flag(_ bit: UInt8) -> (Int, Entry) -> Bool { { _, it in it.flags & bit != 0 } }
    switch clause.term {
    case .word(let word):
      let mask = mask(word, loose: !clause.not)
      return { at, _ in mask[at] }
    case .phrase(let words):
      let mask = mask(words)
      return { at, _ in mask[at] }
    case .tag(let tag):
      guard let n = numbers[tag] else { return { _, _ in false } }
      return { _, it in it.tags.contains(n) }
    case .at(let words):
      let there = places.map { !Query.runs($0, words, open: true).isEmpty }
      return { _, it in it.place >= 0 && there[Int(it.place)] }
    case .year(let year): return { _, it in Int(it.month) / 100 == year }
    case .month(let month): return { _, it in Int(it.month) % 100 == month }
    case .within(let first, let last):
      return { _, it in Int(it.day) >= first.number && Int(it.day) <= last.number }
    case .before(let day): return { _, it in Int(it.day) < day.number }
    case .after(let day): return { _, it in Int(it.day) > day.number }
    case .hour(let from, let to):
      return { _, it in
        let hour = Int(it.hour)
        return from <= to ? hour >= from && hour <= to : hour >= from || hour <= to
      }
    case .hasDrawing: return flag(Self.drawing)
    case .hasPlace: return { _, it in it.place >= 0 }
    case .isReply: return flag(Self.reply)
    case .isPinned: return flag(Self.pinned)
    case .isNight: return flag(Self.night)
    case .weather(let weather):
      let n = Int8(Weather.allCases.firstIndex(of: weather) ?? -2)
      return { _, it in it.weather == n }
    }
  }

  /// The ids of all that answer, the newest first.
  func ids(_ query: Query) -> [String] {
    let tests = query.clauses.map { (not: $0.not, holds: test($0)) }
    var out: [String] = []
    for at in newest {
      let entry = entries[Int(at)]
      guard entry.isAlive else { continue }
      if tests.allSatisfy({ $0.holds(Int(at), entry) != $0.not }) { out.append(entry.id) }
    }
    return out
  }
}
