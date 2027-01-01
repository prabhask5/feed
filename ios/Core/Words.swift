import Foundation

/// How Feed says a date, a time, a number, a place and a sky.
public enum Words {
  public static let days = [
    "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
  ]
  public static let months = [
    "January", "February", "March", "April", "May", "June", "July", "August", "September",
    "October", "November", "December",
  ]
  private static let numbers = [
    "No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven",
    "Twelve",
  ]

  /// "Wednesday, 23 December"
  public static func date(_ day: Day) -> String {
    "\(days[day.weekday]), \(shortDate(day))"
  }
  /// "Wednesday, 23 December 2026"
  public static func dateWithYear(_ day: Day) -> String { "\(date(day)) \(day.year)" }
  /// "23 December"
  public static func shortDate(_ day: Day) -> String {
    let parts = day.parts
    return "\(parts.day) \(months[parts.month - 1])"
  }
  /// In lists: "today", "yesterday", "3 November", "3 November 2025".
  public static func near(_ day: Day, today: Day) -> String {
    if day == today { return "today" }
    if day == today - 1 { return "yesterday" }
    return shortDate(day) + (day.year == today.year ? "" : " \(day.year)")
  }
  /// "just now", "1 min ago", "2 h ago", then the day.
  public static func ago(_ moment: Moment, now: Moment, zone: String = TimeZone.current.identifier)
    -> String
  {
    let minutes = (now.ms - moment.ms) / 60_000
    if minutes < 1 { return "just now" }
    if minutes < 60 { return "\(minutes) min ago" }
    if minutes < 24 * 60 { return "\(minutes / 60) h ago" }
    return near(.of(moment, in: zone), today: .of(now, in: zone))
  }
  /// What the paper under this one is called: "Yesterday, Wednesday", "Monday, 28 December".
  public static func beneath(_ day: Day, today: Day) -> String {
    day == today - 1 ? "Yesterday, \(days[day.weekday])" : date(day)
  }

  /// "10:52 pm", from minutes after midnight.
  public static func clock(_ minutes: Int) -> String {
    let hour = minutes / 60
    return "\((hour + 11) % 12 + 1):\(Day.padded(minutes % 60, 2)) \(hour < 12 ? "am" : "pm")"
  }
  /// "9 pm"
  public static func hour(_ hour: Int) -> String {
    "\((hour + 11) % 12 + 1) \(hour < 12 ? "am" : "pm")"
  }

  /// In figures, with commas: "12,026".
  public static func figures(_ count: Int) -> String {
    let digits = String(abs(count))
    var out = ""
    for (i, digit) in digits.enumerated() {
      if i > 0, (digits.count - i) % 3 == 0 { out.append(",") }
      out.append(digit)
    }
    return (count < 0 ? "-" : "") + out
  }
  /// A number in words up to twelve, and in figures after it.
  public static func number(_ count: Int) -> String {
    numbers.indices.contains(count) ? numbers[count] : figures(count)
  }
  /// "Five thoughts"
  public static func thoughts(_ count: Int) -> String {
    "\(number(count)) \(count == 1 ? "thought" : "thoughts")"
  }
  /// "Twelve words"
  public static func length(of text: String) -> String {
    let count = count(in: text)
    return "\(number(count)) \(count == 1 ? "word" : "words")"
  }
  public static func count(in text: String) -> Int {
    text.split(whereSeparator: \.isWhitespace).count
  }

  // MARK: The sky

  private static let lunation = 29.530588
  /// 6 January 2000, 18:14, in days.
  private static let newMoon = 10962.759722222222

  /// The moon on the evening of a day: 0 new, 0.25 first quarter, 0.5 full.
  public static func moonPhase(_ day: Day) -> Double {
    let turns = (Double(day.number) + 0.5 + 0.45 - newMoon) / lunation
    return turns - turns.rounded(.down)
  }
  public static func moon(_ day: Day) -> String {
    switch moonPhase(day) * lunation {
    case ..<1.5: "New moon"
    case ..<6.4: "Young moon"
    case ..<8.6: "Half moon"
    case ..<13.2: "Nearly full"
    case ..<16.4: "Full moon"
    case ..<21: "Waning moon"
    case ..<23.4: "Half moon"
    case ...28: "Old moon"
    default: "New moon"
    }
  }
  public static func sky(_ weather: Weather) -> String {
    switch weather {
    case .clear: "clear skies"
    case .cloud: "cloudy"
    case .fog: "fog"
    case .rain: "rain"
    case .storm: "a storm"
    case .snow: "snow"
    case .wind: "wind"
    }
  }
  /// "Full moon, clear skies", or only the moon.
  public static func sky(_ day: Day, _ weather: Weather?) -> String {
    moon(day) + (weather.map { ", " + sky($0) } ?? "")
  }
  /// "14°", or Fahrenheit in the few countries that have it.
  public static func temperature(_ celsius: Double, _ locale: Locale = .current) -> String {
    let region = locale.region?.identifier ?? ""
    let fahrenheit = ["US", "BS", "BZ", "KY", "PW", "LR"].contains(region)
    return "\(Int((fahrenheit ? celsius * 9 / 5 + 32 : celsius).rounded()))°"
  }

  /// Where a thought was written, in the fewest words that say it: "at home", "Lisbon".
  public static func at(_ place: String) -> String {
    let name = String(place.prefix { $0 != "," })
    let small = name.lowercased()
    switch small {
    case "home", "work", "school": return "at \(small)"
    case "out", "outside": return "out"
    case "train", "bus", "tram", "plane": return "on the \(small)"
    case "bakery", "library", "gym", "office", "cafe", "café", "market", "station":
      return "at the \(small)"
    default: return name
    }
  }

  /// The right ear of a paper: by the hour of its newest thought; "Final" once the day is over.
  public static func edition(newest minutes: Int?, isOver: Bool) -> String {
    if isOver { return "Final" }
    switch (minutes ?? 0) / 60 {
    case 5..<11: return "Morning"
    case 11..<14: return "Noon"
    case 14..<20: return "Late"
    default: return "Night"
    }
  }
}
