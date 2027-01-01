import Foundation

/// Every thought that is on the phone, in the order the pages need. A value: whoever shows it has one that does not
/// change under it, while the next one is made off the main thread.
public struct Book: Sendable {
  /// A paper's thoughts, newest first.
  private var papers: [Day: [Thought]] = [:]
  private var dayOf: [String: Day] = [:]
  private var thrown: [String: Thought] = [:]
  private var spots: [String: Place] = [:]
  private var perPlace: [String: Int] = [:]
  /// Which days have a paper, the oldest first.
  public private(set) var days: [Day] = []
  /// The newest first.
  public private(set) var months: [Month] = []
  public private(set) var count = 0

  public init() {}

  // MARK: Reading

  public func thoughts(on day: Day) -> [Thought] { papers[day] ?? [] }
  public func front(_ day: Day) -> Front { Self.front(day, thoughts(on: day)) }
  static func front(_ day: Day, _ all: [Thought]) -> Front {
    guard let at = all.firstIndex(where: \.pinned) ?? all.indices.first else {
      return Front(day: day, lead: nil, rest: [])
    }
    var rest = all
    let lead = rest.remove(at: at)
    return Front(day: day, lead: lead, rest: rest)
  }
  /// Also one that was thrown away: it has its `deletedAt`.
  public func thought(_ id: String) -> Thought? {
    if let day = dayOf[id] { return papers[day]?.first { $0.id == id } }
    return thrown[id]
  }
  /// The nearest earlier day that has thoughts.
  public func older(than day: Day) -> Day? {
    let at = place(of: day)
    return at > 0 ? days[at - 1] : nil
  }
  public func newer(than day: Day) -> Day? {
    let at = place(of: day + 1)
    return at < days.count ? days[at] : nil
  }
  /// What was thrown away, the last first.
  public var trash: [Thought] {
    thrown.values.sorted { ($0.deletedAt?.ms ?? 0, $0.id) > ($1.deletedAt?.ms ?? 0, $1.id) }
  }
  public var trashed: Int { thrown.count }
  /// The owner's places with thoughts, most first.
  public var places: [Place] {
    spots.values.compactMap { place in
      guard let many = perPlace[place.id], many > 0 else { return nil }
      var it = place
      it.thoughts = many
      return it
    }.sorted { ($1.thoughts, $0.name) < ($0.thoughts, $1.name) }
  }
  /// Also those nothing was written at yet.
  var allPlaces: [Place] { Array(spots.values) }
  func place(_ id: String) -> Place? { spots[id] }
  public func thoughts(in year: Int) -> [Thought] {
    let from = place(of: Day(year: year, month: 1, day: 1))
    let to = place(of: Day(year: year + 1, month: 1, day: 1))
    return from < to ? days[from..<to].flatMap { papers[$0] ?? [] } : []
  }
  /// All that are not thrown away, the newest paper first.
  public var all: [Thought] { days.reversed().flatMap { papers[$0] ?? [] } }
  func has(_ id: String) -> Bool { dayOf[id] != nil || thrown[id] != nil }

  /// Where a day stands among `days`, or would.
  private func place(of day: Day) -> Int {
    var (low, high) = (0, days.count)
    while low < high {
      let middle = (low + high) / 2
      if days[middle] < day { low = middle + 1 } else { high = middle }
    }
    return low
  }

  // MARK: Changing

  /// Newest first; of two at one moment the later id, so that every device agrees.
  static func isBefore(_ a: Thought, _ b: Thought) -> Bool {
    a.writtenAt == b.writtenAt ? a.id > b.id : a.writtenAt > b.writtenAt
  }

  /// Takes these in place of what it had of them, and lets go of `gone`.
  mutating func take(_ new: [Thought], gone: [String] = []) {
    var touched: Set<Day> = []
    var mixed: Set<Day> = []
    for id in gone + (count == 0 && thrown.isEmpty ? [] : new.map(\.id)) {
      if let it = thrown.removeValue(forKey: id), let place = it.placeID { perPlace[place]? -= 1 }
      guard let day = dayOf.removeValue(forKey: id),
        let at = papers[day]?.firstIndex(where: { $0.id == id })
      else { continue }
      if let place = papers[day]?.remove(at: at).placeID { perPlace[place]? -= 1 }
      count -= 1
      touched.insert(day)
    }
    for thought in new {
      if let place = thought.placeID { perPlace[place, default: 0] += 1 }
      if thought.deletedAt != nil {
        thrown[thought.id] = thought
        continue
      }
      papers[thought.day, default: []].append(thought)
      dayOf[thought.id] = thought.day
      count += 1
      touched.insert(thought.day)
      mixed.insert(thought.day)
    }
    for day in mixed { papers[day]?.sort(by: Self.isBefore) }
    fold(touched)
  }

  /// Names on every thought that was written there.
  mutating func take(places new: [Place], gone: [String] = []) {
    var renamed: [String: String?] = [:]
    for id in gone where spots.removeValue(forKey: id) != nil { renamed[id] = .some(nil) }
    for place in new {
      if spots[place.id]?.name != place.name { renamed[place.id] = place.name }
      spots[place.id] = place
    }
    guard !renamed.isEmpty, count > 0 || !thrown.isEmpty else { return }
    for (day, all) in papers {
      for (at, thought) in all.enumerated() {
        if let id = thought.placeID, let name = renamed[id] { papers[day]?[at].place = name }
      }
    }
    for (id, thought) in thrown {
      if let place = thought.placeID, let name = renamed[place] { thrown[id]?.place = name }
    }
  }

  /// Brings what is counted in step for these days alone.
  private mutating func fold(_ touched: Set<Day>) {
    guard !touched.isEmpty else { return }
    var news: [Day] = []
    var gone: Set<Day> = []
    for day in touched {
      if papers[day]?.isEmpty ?? true {
        papers[day] = nil
        gone.insert(day)
      } else {
        let at = place(of: day)
        if at == days.count || days[at] != day { news.append(day) }
      }
    }
    if !gone.isEmpty { days.removeAll { gone.contains($0) } }
    if !news.isEmpty {
      days.append(contentsOf: news)
      days.sort()
    }
    let changed = Set(
      touched.map {
        let parts = $0.parts
        return parts.year * 100 + parts.month
      })
    months.removeAll { changed.contains($0.id) }
    for id in changed {
      let (year, month) = (id / 100, id % 100)
      let from = place(of: Day(year: year, month: month, day: 1))
      let to = place(of: Day(year: year, month: month, day: 1) + Day.days(in: month, of: year))
      guard from < to else { continue }
      let folded = days[from..<to].reversed().map { day in
        let front = front(day)
        return Month.Folded(
          day: day, count: front.count, words: Self.first(of: front.lead?.body ?? ""))
      }
      months.append(
        Month(
          year: year, month: month, count: folded.reduce(0) { $0 + $1.count }, papers: folded))
    }
    months.sort { $0.id > $1.id }
  }

  /// As many words as a tile has room for, and a few more.
  private static func first(of body: String) -> String {
    String(body.prefix(120)).split(whereSeparator: \.isWhitespace).joined(separator: " ")
  }
}
