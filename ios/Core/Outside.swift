import Foundation

/// What widgets, the Lock Screen and Live Activities show: counts and a few words, that the app writes for them. They
/// never open the store.
public struct Outside: Codable, Hashable, Sendable {
  public static let key = "outside"

  public struct Story: Codable, Hashable, Sendable {
    public var id: String
    public var day: Day
    /// Empty with a lock on: nothing that was written is shown outside then.
    public var words: String
    public var minutes: Int
    public var place: String?
    public var weather: Weather?
    public var scene: Scene { Scene(day: day, minutes: minutes, place: place, weather: weather) }

    init(_ thought: Thought, isLocked: Bool) {
      id = thought.id
      day = thought.day
      words = isLocked ? "" : String(thought.body.prefix(400))
      minutes = thought.minutes
      place = isLocked ? nil : thought.place
      weather = thought.weather
    }
  }
  /// The day it was made on. A widget that is drawn on a later one has nothing of today yet.
  public var day: Day
  public var isConnected: Bool
  public var isLocked: Bool
  /// Today's thoughts.
  public var count: Int
  public var lead: Story?
  /// A year ago, or the nearest day before it within two weeks; for today and tomorrow, as it is drawn at midnight.
  public var yearAgo: [Day: Story]
  /// This year's squares.
  public var squares: [Bool]
  public var written: Int
  /// How many changes wait to be sent, and the newest thought of them.
  public var waiting: Int
  public var newest: Story?

  public func count(on today: Day) -> Int { today == day ? count : 0 }
  public func lead(on today: Day) -> Story? { today == day ? lead : nil }
  /// The squares up to a later day than they were counted on.
  public func squares(on today: Day) -> [Bool] {
    guard today.year == day.year else { return Array(repeating: false, count: Self.ordinal(today)) }
    return squares + Array(repeating: false, count: max(0, today.number - day.number))
  }
  private static func ordinal(_ day: Day) -> Int {
    day.number - Day(year: day.year, month: 1, day: 1).number + 1
  }
}

extension Journal {
  /// Made anew after each change, and at midnight.
  public func outside(isLocked: Bool, today: Day = .today()) -> Outside {
    let front = Book.front(today, book.thoughts(on: today))
    let first = Day(year: today.year, month: 1, day: 1)
    let from = book.days.firstIndex { $0 >= first } ?? book.days.endIndex
    let days = Set(book.days[from...].filter { $0 <= today })
    var ago: [Day: Outside.Story] = [:]
    for day in [today, today + 1] {
      let parts = day.parts
      let there = Day(
        year: parts.year - 1, month: parts.month,
        day: min(parts.day, Day.days(in: parts.month, of: parts.year - 1)))
      let found = book.thoughts(on: there).isEmpty ? book.older(than: there) : there
      if let found, there.number - found.number <= 14,
        let lead = Book.front(found, book.thoughts(on: found)).lead
      {
        ago[day] = .init(lead, isLocked: isLocked)
      }
    }
    return Outside(
      day: today, isConnected: account != nil, isLocked: isLocked, count: front.count,
      lead: front.lead.map { .init($0, isLocked: isLocked) }, yearAgo: ago,
      squares: (first.number...today.number).map { days.contains(Day(number: $0)) },
      written: days.count, waiting: waiting,
      newest: newest.flatMap { book.thought($0) }.map { .init($0, isLocked: isLocked) })
  }
}
