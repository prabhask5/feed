import Foundation
import Wire

/// Where a thought is written: what iOS said, and the name the phone gave it.
public struct Spot: Hashable, Codable, Sendable {
  public let latitude: Double
  public let longitude: Double
  /// In metres.
  public let accuracy: Double?
  public let name: String
  public init(latitude: Double, longitude: Double, accuracy: Double? = nil, name: String) {
    self.latitude = latitude
    self.longitude = longitude
    self.accuracy = accuracy
    self.name = name
  }
  /// Thoughts written within this many metres of a place are written there.
  static let near = 150.0
}

/// Something the owner does to what is kept.
enum Deed: Sendable {
  case print(id: String, String, at: Moment, zone: String, Spot?)
  case correct(id: String, String, from: Int?)
  case lead(id: String, Bool)
  case throwAway(id: String)
  case bringBack(id: String)
  case purge(id: String)
  case locate(id: String, Spot)
  case rename(place: String, String)
  case forget(place: String)
  case set(Preference)
}

enum DeedWrong: Error { case gone, empty }

/// What a deed comes to: changes for the shelf, in order, and which of those the server refused are settled by it.
struct Doing {
  var changes: [Change] = []
  var settles: [String] = []

  /// The server's limits are its own: what it refuses says so on the story.
  init(
    _ deed: Deed, in book: Book, refused: [Holding.Refused] = [], now: Moment = .now()
  ) throws {
    switch deed {
    case .print(let id, let text, let at, let zone, let spot):
      guard !book.has(id) else { return }
      let thought = Thought(id: id, body: text, writtenAt: at, zone: zone, updatedAt: now)
      create(at: spot.map { place($0, in: book, now) }, spot, thought, now)

    case .correct(let id, let text, let from):
      let thought = try Self.there(id, book)
      let mine = refused.filter { $0.touches(id) }
      settles = mine.map(\.change.id)
      if mine.contains(where: \.isCreate) {
        // The server never had it: this is no correction there, it is the thought as it reads now.
        var new = thought
        new.body = text
        new.updatedAt = now
        create(at: thought.placeID, nil, new, now)
      } else {
        guard text != thought.body || !mine.isEmpty else { return }
        add(
          "thought.edit", id,
          [
            // (of one that was refused: what that one was begun from)
            "base_revision": mine.last?.change.body["base_revision"]
              ?? .int(Int64(min(from ?? thought.revision, thought.revision))),
            "changes": ["body": .text(text)],
          ],
          ["b": .text(text), "r": .int(Int64(thought.revision + 1)), "u": .int(now.ms)], now)
      }

    case .lead(let id, let leads):
      let thought = try Self.there(id, book)
      guard !refused.contains(where: { $0.touches(id) && $0.isCreate }) else { return }
      if leads {
        for other in book.thoughts(on: thought.day) where other.pinned && other.id != id {
          add("thought.pin", other.id, ["pinned": false], ["P": false], now)
        }
      }
      if thought.pinned != leads {
        add("thought.pin", id, ["pinned": .bool(leads)], ["P": .bool(leads)], now)
      }

    case .throwAway(let id):
      _ = try Self.there(id, book)
      let mine = refused.filter { $0.touches(id) }
      settles = mine.map(\.change.id)
      if !mine.contains(where: \.isCreate) {
        add("thought.delete", id, [:], ["x": .int(now.ms)], now)
      }
    case .bringBack(let id):
      _ = try Self.there(id, book)
      add("thought.restore", id, [:], ["x": .null], now)
    case .purge(let id):
      add("thought.purge", id, [:], nil, now)

    case .locate(let id, let spot):
      let thought = try Self.there(id, book)
      guard thought.latitude == nil, thought.placeID == nil else { return }
      let place = place(spot, in: book, now)
      let (latitude, longitude) = (Self.round5(spot.latitude), Self.round5(spot.longitude))
      add(
        "thought.locate", id,
        [
          "lat": .double(latitude), "lng": .double(longitude),
          "accuracy_m": .maybe(spot.accuracy), "place_id": .text(place),
        ],
        [
          "la": .double(latitude), "ln": .double(longitude), "ac": .maybe(spot.accuracy),
          "p": .text(place),
        ], now, needs: place)

    case .rename(let id, let name):
      let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
      guard !name.isEmpty else { throw DeedWrong.empty }
      guard let place = book.place(id) else { throw DeedWrong.gone }
      guard place.name != name else { return }
      add("place.rename", id, ["name": .text(name)], ["n": .text(name)], now, in: Table.places)
    case .forget(let id):
      guard book.place(id) != nil else { throw DeedWrong.gone }
      // (Where its thoughts were written goes too: the server says so of each in the next pull.)
      add("place.clear", id, [:], ["la": .null, "ln": .null], now, in: Table.places)

    case .set(let one):
      let (name, value) = Preferences.field(one)
      add(
        "settings.set", nil, ["changes": .object([name: value])], [name: value], now,
        in: Table.settings, row: Table.all)
    }
  }

  private static func there(_ id: String, _ book: Book) throws -> Thought {
    guard let thought = book.thought(id) else { throw DeedWrong.gone }
    return thought
  }
  /// Coordinates are kept to about a metre.
  static func round5(_ number: Double) -> Double { (number * 1e5).rounded() / 1e5 }

  private mutating func add(
    _ kind: String, _ id: String?, _ more: [String: JSON], _ fields: Row?, _ now: Moment,
    in table: String = Table.thoughts, row: String? = nil, needs place: String? = nil
  ) {
    let op = UUID7.make(now)
    var body = more
    body["op_id"] = .text(op)
    body["kind"] = .text(kind)
    if let id { body["id"] = .text(id) }
    var touches = [Change.Touch(table, row ?? id ?? Table.all, fields)]
    if let place { touches.append(.init(Table.places, place, [:])) }
    changes.append(
      Change(id: op, kind: kind, body: .object(body), touches: touches, at: now.date))
  }

  private mutating func create(at place: String?, _ spot: Spot?, _ new: Thought, _ now: Moment) {
    var thought = new
    thought.placeID = place
    if let spot {
      thought.latitude = Self.round5(spot.latitude)
      thought.longitude = Self.round5(spot.longitude)
      thought.accuracy = spot.accuracy
    }
    var body: [String: JSON] = [
      "id": .text(thought.id), "body": .text(thought.body),
      "written_at": .text(thought.writtenAt.text),
      "tz": .text(thought.zone), "source": "app",
    ]
    if let latitude = thought.latitude, let longitude = thought.longitude {
      body["lat"] = .double(latitude)
      body["lng"] = .double(longitude)
      body["accuracy_m"] = .maybe(thought.accuracy)
    }
    if let place { body["place_id"] = .text(place) }
    if thought.pinned { body["pinned"] = true }
    let op = UUID7.make(now)
    var touches = [Change.Touch(Table.thoughts, thought.id, thought.row)]
    if let place { touches.append(.init(Table.places, place, [:])) }
    changes.append(
      Change(
        id: op, kind: "thought.create",
        body: ["op_id": .text(op), "kind": "thought.create", "thought": .object(body)],
        touches: touches, at: now.date))
  }

  /// The owner's place a spot is at, the nearest there is; or a new one, which goes before what is written there.
  private mutating func place(_ spot: Spot, in book: Book, _ now: Moment) -> String {
    if let near = book.nearest(spot.latitude, spot.longitude) { return near.id }
    let place = Place(
      id: UUID7.make(now), name: spot.name, latitude: Self.round5(spot.latitude),
      longitude: Self.round5(spot.longitude))
    let op = UUID7.make(now)
    let sent: JSON = [
      "id": .text(place.id), "name": .text(place.name), "lat": .maybe(place.latitude),
      "lng": .maybe(place.longitude), "source": "device",
    ]
    changes.append(
      Change(
        id: op, kind: "place.create",
        body: ["op_id": .text(op), "kind": "place.create", "place": sent],
        touches: [.init(Table.places, place.id, place.row)], at: now.date))
    return place.id
  }
}

extension Book {
  /// The owner's place a spot is at.
  func nearest(_ latitude: Double, _ longitude: Double) -> Place? {
    var found: (place: Place, metres: Double)?
    for place in allPlaces {
      guard let a = place.latitude, let b = place.longitude else { continue }
      let metres = Earth.kilometres(latitude, longitude, a, b) * 1000
      if metres <= found?.metres ?? Spot.near { found = (place, metres) }
    }
    return found?.place
  }
}

extension Holding.Refused {
  var isCreate: Bool { change.kind == "thought.create" }
  /// Words of the owner's are in it: it is kept, and shown where they stand.
  var hasWords: Bool { isCreate || change.kind == "thought.edit" }
  func touches(_ thought: String) -> Bool {
    change.touches.contains { $0.table == Table.thoughts && $0.row == thought }
  }
}
