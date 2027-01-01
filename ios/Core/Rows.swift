import Foundation
import Wire

// How a thought stands on the shelf: what is nothing is left out, and moments and days are numbers, so that a lifetime of
// them is read in a moment and takes little room.

enum Table {
  static let thoughts = "thoughts"
  static let places = "places"
  static let settings = "settings"
  /// Cards of an earlier Feed that thoughts were written under: only an export has them.
  static let cards = "cards"
  /// The one row of the settings.
  static let all = "all"
}

extension JSON {
  var moment: Moment? { int.map { Moment(ms: $0) } }
  static func maybe(_ text: String?) -> JSON { text.map(JSON.text) ?? .null }
  static func maybe(_ number: Double?) -> JSON { number.map(JSON.double) ?? .null }
}

extension Thought {
  init?(id: String, row: Row) {
    // (Once over the row, and not a look for each name: a lifetime of them is read as the app opens.)
    self.init(blank: id)
    var has = 0
    for (name, value) in row {
      switch (name, value) {
      case ("b", .text(let it)): (body, has) = (it, has | 1)
      case ("w", .int(let it)): (writtenAt, has) = (Moment(ms: it), has | 2)
      case ("z", .text(let it)): (zone, has) = (it, has | 4)
      case ("d", .int(let it)): (day, has) = (Day(number: Int(it)), has | 8)
      case ("p", .text(let it)): placeID = it
      case ("la", _): latitude = value.number
      case ("ln", _): longitude = value.number
      case ("ac", _): accuracy = value.number
      case ("k", .text(let it)): weather = Weather(rawValue: it)
      case ("t", _): temperature = value.number
      case ("P", .bool(let it)): pinned = it
      case ("s", .text(let it)): drawing = it
      case ("R", .text): isReply = true
      case ("r", .int(let it)): revision = Int(it)
      case ("u", .int(let it)): updatedAt = Moment(ms: it)
      case ("c", .bool(let it)): conflict = it
      case ("x", .int(let it)): deletedAt = Moment(ms: it)
      default: break
      }
    }
    guard has & 7 == 7 else { return nil }
    let wall = writtenAt.wall(in: zone)
    minutes = wall.minutes
    // (its day is what the server says it is, whatever this iPhone knows of zones)
    if has & 8 == 0 { day = wall.day }
  }

  /// Everything of it, for one that is made here.
  var row: Row {
    var row: Row = [
      "b": .text(body), "w": .int(writtenAt.ms), "z": .text(zone), "d": .int(Int64(day.number)),
    ]
    if let placeID { row["p"] = .text(placeID) }
    if let latitude { row["la"] = .double(latitude) }
    if let longitude { row["ln"] = .double(longitude) }
    if let accuracy { row["ac"] = .double(accuracy) }
    if let weather { row["k"] = .text(weather.rawValue) }
    if let temperature { row["t"] = .double(temperature) }
    if pinned { row["P"] = .bool(true) }
    if let drawing { row["s"] = .text(drawing) }
    if revision != 1 { row["r"] = .int(Int64(revision)) }
    if let updatedAt { row["u"] = .int(updatedAt.ms) }
    if conflict { row["c"] = .bool(true) }
    if let deletedAt { row["x"] = .int(deletedAt.ms) }
    return row
  }
}

/// A page of changes as the server sends it, in rows of the shelf.
struct Page {
  var rows: [String: [String: Row]] = [:]
  var gone: [String: [String]] = [:]
  var seq: Int64?
  var more = false
  var next: (at: String, id: String)?
  /// The day of the last thought in it.
  var last: Day?
  var thoughts = 0

  /// Nil when it is not what a Feed answers.
  init?(_ body: Data) {
    guard let json = JSON(parsing: body), let more = json["more"]?.bool else { return nil }
    self.more = more
    seq = json["seq"]?.int
    if let at = json["next"]?["before_written_at"]?.text, let id = json["next"]?["before_id"]?.text
    {
      next = (at, id)
    }
    var all: [String: Row] = [:]
    for one in json["thoughts"]?.list ?? [] {
      guard let id = one["id"]?.text, let row = Self.thought(one) else { return nil }
      all[id] = row
      last = row["d"]?.int.map { Day(number: Int($0)) }
      if row["x"] == nil { thoughts += 1 }
    }
    if !all.isEmpty { rows[Table.thoughts] = all }
    for one in json["places"]?.list ?? [] {
      guard let id = one["id"]?.text, let name = one["name"]?.text else { return nil }
      var row: Row = ["n": .text(name)]
      if let latitude = one["lat"]?.number { row["la"] = .double(latitude) }
      if let longitude = one["lng"]?.number { row["ln"] = .double(longitude) }
      rows[Table.places, default: [:]][id] = row
    }
    for one in json["prompts"]?.list ?? [] {
      guard let id = one["id"]?.text, let text = one["text"] else { continue }
      rows[Table.cards, default: [:]][id] = ["text": text, "builtin": one["is_builtin"] ?? false]
    }
    if let settings = json["settings"]?.list?.last?.object {
      let known = ["theme", "lock_after_s", "place", "place_refine", "weather"]
      rows[Table.settings] = [Table.all: settings.filter { known.contains($0.key) }]
    }
    for one in json["tombstones"]?.list ?? [] {
      guard let id = one["id"]?.text else { continue }
      switch one["table"]?.text {
      case "fd_thoughts": gone[Table.thoughts, default: []].append(id)
      case "fd_places": gone[Table.places, default: []].append(id)
      default: break
      }
    }
  }

  static func thought(_ it: JSON) -> Row? {
    guard let body = it["body"]?.text, let at = it["written_at"]?.text.flatMap(Moment.init),
      let zone = it["tz"]?.text, let day = it["local_date"]?.text.flatMap(Day.init(_:))
    else { return nil }
    var row: Row = [
      "b": .text(body), "w": .int(at.ms), "z": .text(zone), "d": .int(Int64(day.number)),
    ]
    func take(_ name: String, _ key: String) {
      if let value = it[key], !value.isNull { row[name] = value }
    }
    take("la", "lat")
    take("ln", "lng")
    take("ac", "accuracy_m")
    take("p", "place_id")
    take("s", "sketch_id")
    take("R", "reply_to")
    take("q", "prompt_id")
    if let weather = it["weather"], !weather.isNull {
      if let kind = weather["kind"]?.text { row["k"] = .text(kind) }
      if let degrees = weather["temp_c"], degrees.number != nil { row["t"] = degrees }
    }
    if it["pinned"]?.bool == true { row["P"] = .bool(true) }
    if it["edit_conflict"]?.bool == true { row["c"] = .bool(true) }
    if let revision = it["revision"]?.int, revision != 1 { row["r"] = .int(revision) }
    if let source = it["source"]?.text, source != "app" { row["f"] = .text(source) }
    for (name, key) in [("u", "updated_at"), ("C", "created_at"), ("x", "deleted_at")] {
      if let moment = it[key]?.text.flatMap(Moment.init) { row[name] = .int(moment.ms) }
    }
    return row
  }
}

extension Place {
  init?(id: String, row: Row) {
    guard let name = row["n"]?.text else { return nil }
    self.init(id: id, name: name, latitude: row["la"]?.number, longitude: row["ln"]?.number)
  }
  var row: Row {
    ["n": .text(name), "la": .maybe(latitude), "ln": .maybe(longitude)]
  }
}

extension Preferences {
  init(row: Row?) {
    self.init()
    guard let row else { return }
    theme = row["theme"]?.text.flatMap(Theme.init) ?? .system
    locksAfter = row["lock_after_s"]?.int.map { Int($0) }
    place = row["place"]?.bool ?? false
    closerNames = row["place_refine"]?.bool ?? false
    weather = row["weather"]?.bool ?? false
  }
  /// As the server names it, and its value.
  static func field(_ one: Preference) -> (String, JSON) {
    switch one {
    case .theme(let it): ("theme", .text(it.rawValue))
    case .locksAfter(let it): ("lock_after_s", it.map { .int(Int64($0)) } ?? .null)
    case .place(let it): ("place", .bool(it))
    case .closerNames(let it): ("place_refine", .bool(it))
    case .weather(let it): ("weather", .bool(it))
    }
  }
}
