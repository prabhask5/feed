import Foundation
import Wire

/// What the sky was doing where and when a thought was written.
public enum Weather: String, CaseIterable, Codable, Sendable {
  case clear, cloud, rain, snow, storm, fog, wind
}

/// A thought as the pages show it.
public struct Thought: Identifiable, Hashable, Sendable {
  public let id: String
  public var body: String
  public var writtenAt: Moment
  /// The IANA time zone it was written in.
  public var zone: String
  /// The paper it is on: the date it was where it was written.
  public var day: Day
  /// Minutes after midnight, on the clock where it was written.
  public var minutes: Int
  /// The name of its place, as the owner calls it.
  public var place: String?
  public var placeID: String?
  public var latitude: Double?
  public var longitude: Double?
  public var accuracy: Double?
  public var weather: Weather?
  /// In degrees Celsius.
  public var temperature: Double?
  /// The owner has made it the lead of its day.
  public var pinned: Bool
  /// The drawing of an earlier Feed it carries.
  public var drawing: String?
  /// It answers another one, as they could in an earlier Feed.
  public var isReply: Bool
  /// 1 as it was printed; one more with each correction.
  public var revision: Int
  /// When it was last corrected, or changed in any other way.
  public var updatedAt: Moment?
  /// Changed on two devices at once: the other words are among its versions.
  public var conflict: Bool
  /// When it was thrown away.
  public var deletedAt: Moment?
  /// Not sent yet: the ring before its time.
  public var waits: Bool
  /// The server would not take it, and why, in a sentence.
  public var refused: String?

  public init(
    id: String, body: String, writtenAt: Moment, zone: String, place: String? = nil,
    placeID: String? = nil, latitude: Double? = nil, longitude: Double? = nil,
    accuracy: Double? = nil, weather: Weather? = nil, temperature: Double? = nil,
    pinned: Bool = false, drawing: String? = nil, isReply: Bool = false, revision: Int = 1,
    updatedAt: Moment? = nil,
    conflict: Bool = false, deletedAt: Moment? = nil, waits: Bool = false, refused: String? = nil
  ) {
    let wall = writtenAt.wall(in: zone)
    self.id = id
    self.body = body
    self.writtenAt = writtenAt
    self.zone = zone
    day = wall.day
    minutes = wall.minutes
    self.place = place
    self.placeID = placeID
    self.latitude = latitude
    self.longitude = longitude
    self.accuracy = accuracy
    self.weather = weather
    self.temperature = temperature
    self.pinned = pinned
    self.drawing = drawing
    self.isReply = isReply
    self.revision = revision
    self.updatedAt = updatedAt
    self.conflict = conflict
    self.deletedAt = deletedAt
    self.waits = waits
    self.refused = refused
  }
}

extension Thought {
  /// Filled from a row.
  init(blank id: String) {
    self.id = id
    (body, zone) = ("", "")
    (writtenAt, day, minutes) = (Moment(ms: 0), Day(number: 0), 0)
    (pinned, isReply, conflict, waits, revision) = (false, false, false, false, 1)
  }
}

/// A place thoughts were written at. What is written within 150 m of it is written there.
public struct Place: Identifiable, Hashable, Sendable {
  public let id: String
  public var name: String
  public var latitude: Double?
  public var longitude: Double?
  /// How many thoughts were written there.
  public var thoughts: Int
  /// It still says where it is, so that a new thought there gets its name by itself.
  public var isKnown: Bool { latitude != nil && longitude != nil }

  public init(
    id: String, name: String, latitude: Double? = nil, longitude: Double? = nil, thoughts: Int = 0
  ) {
    self.id = id
    self.name = name
    self.latitude = latitude
    self.longitude = longitude
    self.thoughts = thoughts
  }
}

/// The owner's settings, which are the server's and the same on every device.
public struct Preferences: Hashable, Sendable {
  public enum Theme: String, CaseIterable, Sendable { case system, day, night }
  public var theme = Theme.system
  /// After how many seconds away the web app asks for its passcode. Nil: never.
  public var locksAfter: Int?
  /// Each thought gets a place name.
  public var place = false
  /// The server asks OpenStreetMap for closer names.
  public var closerNames = false
  public var weather = false
  public init() {}
}

/// One of them, changed.
public enum Preference: Hashable, Sendable {
  case theme(Preferences.Theme)
  case locksAfter(Int?)
  case place(Bool)
  case closerNames(Bool)
  case weather(Bool)
}

/// What a thought said before.
public struct Version: Identifiable, Hashable, Codable, Sendable {
  public let revision: Int
  public let body: String
  public let writtenAt: Moment
  /// When other words took its place.
  public let until: Moment
  public var id: Int { revision }
  public init(revision: Int, body: String, writtenAt: Moment, until: Moment) {
    self.revision = revision
    self.body = body
    self.writtenAt = writtenAt
    self.until = until
  }
}

/// Words that are not printed yet.
public struct Draft: Hashable, Codable, Sendable {
  /// The thought it will be, so that one that was printed as the app ended does not come back.
  public var id: String
  public var text: String
  public var begun: Moment
  /// Where in it the cursor is, in letters.
  public var cursor: Int?
  /// Of a correction: the version it was begun from.
  public var revision: Int?
  public init(
    text: String, begun: Moment = .now(), cursor: Int? = nil, revision: Int? = nil,
    id: String = UUID7.make()
  ) {
    self.id = id
    self.text = text
    self.begun = begun
    self.cursor = cursor
    self.revision = revision
  }
}

/// A day's thoughts, as its paper needs them.
public struct Front: Hashable, Sendable {
  public let day: Day
  /// The pinned thought, else the newest. Nil on a day with nothing in it.
  public let lead: Thought?
  /// The others, newest first. The first six stand in columns, the rest in brief.
  public let rest: [Thought]
  public var count: Int { rest.count + (lead == nil ? 0 : 1) }
  public var all: [Thought] { (lead.map { [$0] } ?? []) + rest }
  /// How many have their words in full beside the lead.
  public static let inFull = 6
  public var columns: [Thought] { Array(rest.prefix(Self.inFull)) }
  public var brief: [Thought] { Array(rest.dropFirst(Self.inFull)) }

  public init(day: Day, lead: Thought?, rest: [Thought]) {
    self.day = day
    self.lead = lead
    self.rest = rest
  }
}

/// A month of the rack.
public struct Month: Identifiable, Hashable, Sendable {
  public let year: Int
  /// 1 to 12.
  public let month: Int
  /// Its thoughts.
  public let count: Int
  /// Its papers, newest first.
  public let papers: [Folded]
  public var id: Int { year * 100 + month }

  /// A folded paper: a day that has thoughts.
  public struct Folded: Identifiable, Hashable, Sendable {
    public let day: Day
    public let count: Int
    /// The lead's first words, more than fit.
    public let words: String
    public var id: Day { day }
    public init(day: Day, count: Int, words: String) {
      self.day = day
      self.count = count
      self.words = words
    }
  }
  public init(year: Int, month: Int, count: Int, papers: [Folded]) {
    self.year = year
    self.month = month
    self.count = count
    self.papers = papers
  }
}

/// What answers a question, newest first.
public struct Found: Sendable {
  public let question: String
  /// How many there are. All of their ids are here; `Journal.hits` reads some of them.
  public var total: Int { ids.count }
  public let ids: [String]
  /// What to look for in each of them.
  public let query: Query
  public init(question: String, ids: [String], query: Query) {
    self.question = question
    self.ids = ids
    self.query = query
  }
}

/// One that was found, with the stretches of its words to draw the marker over.
public struct Hit: Identifiable, Sendable {
  public let thought: Thought
  /// The part of the words to show: of a long text only what is near the first mark.
  public let excerpt: String
  public let marks: [Range<String.Index>]
  public var id: String { thought.id }
  public init(thought: Thought, excerpt: String, marks: [Range<String.Index>]) {
    self.thought = thought
    self.excerpt = excerpt
    self.marks = marks
  }
}

/// How far the first papers are.
public struct Bringing: Hashable, Sendable {
  public var here: Int
  /// Nil until the server said so.
  public var of: Int?
  /// The month that is being printed.
  public var month: (year: Int, month: Int)? { at.map { ($0.year, $0.month) } }
  /// The day the oldest of them is on.
  public var at: Day?
  public init(here: Int, of: Int? = nil, at: Day? = nil) {
    self.here = here
    self.of = of
    self.at = at
  }
}

/// What Feed has to say by itself. The app gives each its words and its place.
public enum News: Hashable, Sendable {
  case noSignal
  case notAnswering
  /// The first answer after either, and how many were sent since.
  case back(sent: Int)
  /// From elsewhere, on a page that is being read: `Journal.letIn()` shows them. None new: something changed.
  case more(new: Int)
  case bothKept(id: String)
  /// The story that is open was thrown away elsewhere.
  case thrownAway(id: String)
  case refused(id: String)
  /// The token was stopped.
  case stopped(waiting: Int)
}

/// The page that is being read: what comes from elsewhere does not move it.
public enum Reading: Hashable, Sendable {
  case nothing
  case paper(Day)
  case story(String)
  case papers
  case found
}

/// A UUIDv7: the moment, then chance, so that ids sort as the thoughts do.
public enum UUID7 {
  public static func make(_ at: Moment = .now()) -> String {
    var bytes = (0..<16).map { _ in UInt8.random(in: 0...255) }
    for i in 0..<6 { bytes[i] = UInt8(truncatingIfNeeded: at.ms >> Int64(8 * (5 - i))) }
    bytes[6] = bytes[6] & 0x0F | 0x70
    bytes[8] = bytes[8] & 0x3F | 0x80
    return text(bytes)
  }
  static func text(_ bytes: [UInt8]) -> String {
    let digits = Array("0123456789abcdef".utf8)
    var out: [UInt8] = []
    for (i, byte) in bytes.enumerated() {
      if [4, 6, 8, 10].contains(i) { out.append(0x2D) }
      out.append(digits[Int(byte >> 4)])
      out.append(digits[Int(byte & 15)])
    }
    return String(decoding: out, as: UTF8.self)
  }
}
