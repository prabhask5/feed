import Core
import Foundation
import Synchronization
import Wire

#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

// An invented life, and a Feed that keeps it: for the steps of the app, and for the tests of Core. Nothing in it is
// anybody's. The app's copy of this file stands inside `#if STEPS`.

enum World {
  /// Thursday, 31 December 2026, and it is 9:41 in the evening.
  static let today = Day(year: 2026, month: 12, day: 31)
  static let zone = "Europe/London"
  static let now = Moment(day: today, minutes: 21 * 60 + 41, in: zone)
  static let passcode = "314159"
  static let token = "fd_FAKE8Kq000000000000000000000000"
  static let address = "feed.example.com"
  static let lead = "The kettle sounds like rain if you are in the other room."

  static let long =
    "There is a shop on the corner that sells only lamps, and it is the darkest shop in the street. I went in to ask. The girl at the till says it was the owner’s nephew, who has been to a course.\n\nHe told them that nobody buys a lamp in a bright room. So now they turn everything off at eleven, and one by one people come in with their hands out in front of them, and they buy the first thing that glows.\n\nI bought a small green one. It is on now. I think that he was right, and I think that he should be stopped."

  /// Ids that are the same each time, in the order of their moments.
  static func id(_ at: Moment, _ n: Int) -> String {
    let hex = { (number: Int64, width: Int) -> String in
      let digits = String(number, radix: 16)
      return String(repeating: "0", count: max(0, width - digits.count)) + digits
    }
    let time = hex(at.ms, 12)
    return "\(time.prefix(8))-\(time.suffix(4))-7000-8000-\(hex(Int64(n), 12))"
  }
  static func thought(
    _ text: String, _ day: Day, _ minutes: Int, _ place: String? = "home",
    _ weather: Weather? = .clear, n: Int = 0
  ) -> Thought {
    let at = Moment(day: day, minutes: minutes, in: zone)
    let there = place.flatMap { name in places.first { $0.id == placeID(name) } }
    return Thought(
      id: id(at, n), body: text, writtenAt: at, zone: zone, place: there?.name, placeID: there?.id,
      weather: weather, temperature: weather == nil ? nil : 4, updatedAt: at)
  }
  static func placeID(_ key: String) -> String {
    let all = ["home", "train", "out", "bakery", "work", "station", "meadows", "wall", "bus"]
    return id(Moment(ms: 1_546_300_800_000), 1 + (all.firstIndex(of: key) ?? 90))
  }
  static let places: [Place] = [
    Place(id: placeID("home"), name: "Home", latitude: 55.9366, longitude: -3.1932),
    Place(id: placeID("train"), name: "Train"),
    Place(id: placeID("out"), name: "Out"),
    Place(id: placeID("bakery"), name: "Bakery", latitude: 55.9402, longitude: -3.1871),
    Place(id: placeID("work"), name: "Work", latitude: 55.9533, longitude: -3.1883),
    Place(id: placeID("station"), name: "Station", latitude: 55.952, longitude: -3.189),
    Place(id: placeID("meadows"), name: "The Meadows", latitude: 55.9412, longitude: -3.1914),
    Place(id: placeID("wall"), name: "Harbour wall", latitude: 55.9811, longitude: -3.1945),
    Place(id: placeID("bus"), name: "Bus"),
  ]

  /// The days of the board, as they are drawn there.
  static let board: [Thought] = {
    let (wed, mon, sun) = (today - 1, today - 3, today - 4)
    return [
      thought(lead, today, 21 * 60 + 36),
      thought(
        "A thin white sun, like a coin behind paper. Biscuit stole a sock and brought it back, slightly improved.",
        today, 14 * 60 + 54),
      thought(
        "Walked to the shop that turned out to be shut. Passed a garden that is entirely sunflowers and one gnome.",
        today, 14 * 60 + 26, "out"),
      thought(
        "Missed the bus. A hard bright morning, everything outlined.", today, 8 * 60 + 50, "bus"),
      thought(
        "Dreamt the old house had been moved one street over, and nobody had told the post.", wed,
        7 * 60 + 12, "home", .snow),
      thought(
        "Scales are boring in the fingers and pleasant in the head.", mon, 17 * 60 + 41, "train",
        .rain),
      thought(
        "The conductor hums. He does not know that he hums.", mon, 17 * 60 + 20, "train", .rain),
      thought("Somebody has left one glove on every bench.", mon, 13 * 60 + 10, "out", .rain),
      thought("Soup again, on purpose.", mon, 12 * 60 + 32, "work", .rain),
      thought(
        "Rain on the long roof at the station sounds like an audience.", mon, 8 * 60 + 4, "station",
        .rain),
      thought(
        "Drew for the book until the light went, then for myself.", sun, 16 * 60 + 2, "home", .cloud
      ),
      thought("The bakery has a new bell. #bread", sun, 9 * 60 + 15, "bakery", .cloud),
      thought("A ladder left against nothing.", sun, 8 * 60 + 40, "out", .cloud),
    ]
  }()

  /// A day with more than a page has room for.
  static let full: [Thought] = [
    "Bread.", "The lift smells of oranges every Tuesday and nobody will say why.",
    "Two pigeons are arguing on the ledge.", "If a map had smells I would never be lost.",
    "The barber agreed with himself twice.", "A dog in a raincoat, very sure of its rights.",
    "Learned the word petrichor again.",
    "Someone practises the trumpet at six, but only the sad half.",
    "The moon was up at noon, like someone who came early.", "Third umbrella this year.",
    "Names for a boat I do not have: Lettuce, Postcard, Wednesday.",
    "The new neighbour waters the pavement.",
  ].enumerated().map { n, text in
    thought(text, today, 20 * 60 - n * 47, n % 3 == 0 ? "home" : "out", .cloud, n: n)
  }

  private static let lines = [
    "Dark by four. Everything else can wait.",
    "Made noodles in broth from the bones I had been saving.",
    "Overheard on the bus: he apologised to the cat first.",
    "Frost on the inside of the window this morning.", "Bad drawing day. Kept the page anyway.",
    "Woke to that muffled quiet that means snow.",
    "Mum said keep the receipt, in life generally.",
    "Sent the illustrations off. Now the pleasant part.",
    "Three good things: the smell of rain on hot stone, a good pear, the dog’s ears.",
    "Read three chapters instead of doing the sensible thing. Rain that would be snow if it tried a little harder.",
    "The moss garden after rain is a colour I have no pencil for.",
    "Lost an hour, found a scarf.", "The bus driver waved first.",
    "Every key I own is for a door I left.", "The tram sings on the corner, always the same note.",
    "Someone has planted beans along the railway.", "The library smells of other people’s coats.",
    "A heron, standing like a question nobody asked.",
    "Practised the piece slowly. It is better slowly.",
    "The piano in the window is for sale again.",
    "Bought plums. Ate the plums. No plums.",
    "The sea was so flat this morning it looked ironed.",
  ]
  private static let skies: [Weather] = [.clear, .cloud, .rain, .clear, .wind, .cloud, .fog, .snow]
  private static let spots = [
    "home", "home", "home", "train", "out", "bakery", "work", "meadows", "wall",
  ]

  /// The year, and a little of those before it.
  static let year: [Thought] = {
    var out = board
    var state: UInt32 = 7
    func next(_ below: Int) -> Int {
      state = state &* 1_103_515_245 &+ 12345
      return Int(state >> 16 & 0x7FFF) % below
    }
    let first = Day(year: 2026, month: 1, day: 1)
    for number in first.number..<(today.number - 5) {
      let day = Day(number: number)
      // (one week in summer kept quiet)
      if next(8) == 0 || day.month == 7 && (8...16).contains(day.dayOfMonth) { continue }
      let sky = skies[next(8)]
      for n in 0..<(1 + next(3) / 2 * next(4)) {
        out.append(
          thought(
            lines[next(lines.count)], day, 7 * 60 + next(15 * 60), spots[next(spots.count)], sky,
            n: n))
      }
    }
    let ago = Day(year: 2025, month: 12, day: 31)
    out.append(
      thought(
        "Fireworks, and the dog under the table with my shoe.", ago, 23 * 60 + 40, "home", .cloud))
    for n in 0..<40 {
      out.append(
        thought(
          lines[next(lines.count)], Day(year: 2025, month: 3, day: 1) + n * 7, 600 + n, "home",
          .cloud))
    }
    for n in 0..<4 {
      out.append(
        thought(lines[n], Day(year: 2024, month: 5, day: 3) + n * 30, 900, "out", .clear))
    }
    return out
  }()

  static let account = try? Account(address: Address(typed: address), token: token)

  /// What a journal is made of for a step: `World.journal { $0.hasSignal = false }`.
  @MainActor static func journal(
    _ thoughts: [Thought] = year, server: WorldServer = WorldServer(),
    _ change: (inout Journal.Shown) -> Void = { _ in }
  ) -> Journal {
    var shown = Journal.Shown()
    shown.thoughts = thoughts
    shown.places = places
    shown.account = account
    shown.preferences.place = true
    shown.preferences.weather = true
    shown.preferences.locksAfter = 300
    shown.whereabouts = "Home"
    shown.ledger = ledger
    change(&shown)
    return Journal(showing: shown, transport: server)
  }

  /// What went over the wire, for the pictures of Connection.
  static let ledger: Ledger = {
    var out = Ledger()
    let times = [
      96, 104, 88, 593, 120, 97, 91, 240, 99, 86, 73, 110, 130, 95, 101, 312, 92, 89, 97, 105, 84,
      90, 118, 96,
    ]
    let paths = ["sync/pull", "sync/push", "connection", "sync/pull", "live", "sync/pull"]
    for (n, time) in times.enumerated() {
      let push = n % 6 == 1
      out.crossings.append(
        Crossing(
          id: n, at: now.date.addingTimeInterval(Double(n - 24) * 31),
          method: push ? "POST" : "GET",
          path: paths[n % 6], end: n == 9 ? .none : .answered(200), milliseconds: time,
          sent: push ? 412 : 0, received: 2048))
    }
    (out.requests, out.failed, out.sent, out.received) = (214, 1, 18_432, 2_202_009)
    (out.taken, out.takenAt) = (31, now.date.addingTimeInterval(-60))
    (out.heard, out.heardAt) = (14, now.date.addingTimeInterval(-10))
    (out.isLive, out.clock) = (true, 0)
    return out
  }()
}

/// A Feed in memory, which keeps to the real one's rules as far as an app can see them. Two journals that talk to one of
/// these are two devices.
final class WorldServer: Transport {
  struct Faults: Sendable {
    /// The phone has no network.
    var hasNoSignal = false
    /// Nothing answers.
    var isAway = false
    /// It does what it is asked, and the answer is lost on the way.
    var losesAnswers = false
    /// Every answer takes this long.
    var takes = Duration.zero
    /// Whatever is asked is answered with this.
    var status: Int?
    /// Operations it will not take, and why.
    var refuses: [String: String] = [:]
    /// Thoughts longer than this it refuses.
    var longest = 20_000
    /// The stream can't be had.
    var hasNoLive = false
    /// An older one, without the passcode beside a token.
    var isOld = false
    var tablesAreBehind = false
    var secretIsWrong = false
    var isNotSetUp = false
    /// Which journal it says it is.
    var journal: String? = "https://db.example.com"
  }
  fileprivate struct State {
    var thoughts: [String: [String: JSON]] = [:]
    var places: [String: [String: JSON]] = [:]
    var settings: [String: JSON] = [:]
    var gone: [(table: String, id: String, seq: Int64)] = []
    var versions: [String: [JSON]] = [:]
    var done: Set<String> = []
    var seq: Int64 = 0
    var tokens: [[String: JSON]] = []
    var known: Set<String> = [World.token]
    var devices: [[String: JSON]] = []
    var passkeys: [[String: JSON]] = []
    var passcode = World.passcode
    var tries = 0
    var faults = Faults()
    var asked: [String] = []
    var taps: [Int: AsyncThrowingStream<Data, any Error>.Continuation] = [:]
  }
  private let state = Mutex(State())

  init(_ thoughts: [Thought] = [], places: [Place] = World.places) {
    state.withLock { it in
      for place in places { it.keep(place) }
      for thought in thoughts.sorted(by: { $0.writtenAt < $1.writtenAt }) { it.keep(thought) }
      let now = World.now
      func token(_ n: Int, _ name: String, _ hint: String, _ used: Moment?) -> [String: JSON] {
        [
          "id": .text(World.id(now, n)), "name": .text(name), "hint": .text(hint),
          "last_used_at": used.map { .text($0.text) } ?? .null,
          "created_at": .text(Moment(ms: now.ms - 30 * 86_400_000).text),
        ]
      }
      let (day, hour): (Int64, Int64) = (86_400_000, 3_600_000)
      it.tokens = [
        token(1, "This iPhone", "fd_8Kq", now),
        token(2, "My Shortcut", "fd_x2A", Moment(ms: now.ms - 2 * hour)),
        token(3, "Kitchen button", "fd_m0Z", nil),
      ]
      for (n, name, ago) in [(4, "Kitchen iPad", day), (5, "Old laptop", 23 * day)] {
        it.devices.append([
          "id": .text(World.id(now, n)), "name": .text(name), "kind": "web", "current": false,
          "last_seen_at": .text(Moment(ms: now.ms - ago).text),
          "created_at": .text(Moment(ms: now.ms - 58 * day).text),
        ])
        it.passkeys.append([
          "id": .text("key-\(n)"), "name": .text(name), "host": .text(World.address),
          "created_at": .text(Moment(ms: now.ms - 58 * day).text),
          "last_used_at": .text(Moment(ms: now.ms - ago).text),
        ])
      }
    }
  }

  // MARK: What a test does with it

  func fails(_ change: @Sendable (inout Faults) -> Void) {
    let hangsUp = state.withLock { it in
      change(&it.faults)
      let faults = it.faults
      guard faults.isAway || faults.hasNoSignal || faults.hasNoLive else {
        return [AsyncThrowingStream<Data, any Error>.Continuation]()
      }
      defer { it.taps = [:] }
      return Array(it.taps.values)
    }
    for tap in hangsUp { tap.finish(throwing: URLError(.networkConnectionLost)) }
  }
  func stop(token: String) {
    let all = state.withLock { it in
      it.known.remove(token)
      defer { it.taps = [:] }
      return Array(it.taps.values)
    }
    for tap in all { tap.finish() }
  }
  func add(token: String) { state.withLock { _ = $0.known.insert(token) } }
  var asked: [String] { state.withLock { $0.asked } }
  /// How many listen on the live line.
  var listeners: Int { state.withLock { $0.taps.count } }
  var bodies: [String] {
    state.withLock { it in
      it.thoughts.values.filter { $0["deleted_at"]?.isNull != false }.compactMap {
        $0["body"]?.text
      }
      .sorted()
    }
  }
  func row(_ id: String) -> [String: JSON]? { state.withLock { $0.thoughts[id] } }
  func placeNames() -> [String] {
    state.withLock { $0.places.values.compactMap { $0["name"]?.text } }
  }
  func setting(_ name: String) -> JSON? { state.withLock { $0.settings[name] } }
  /// Something from elsewhere, that is told of.
  func put(_ thoughts: [Thought]) {
    state.withLock { it in for thought in thoughts { it.keep(thought) } }
    tell()
  }
  func change(_ id: String, _ fields: [String: JSON]) {
    state.withLock { it in
      it.seq += 1
      it.thoughts[id]?.merge(fields) { $1 }
      it.thoughts[id]?["seq"] = .int(it.seq)
    }
    tell()
  }

  private func tell() {
    let (seq, taps) = state.withLock { ($0.seq, Array($0.taps.values)) }
    for tap in taps { tap.yield(Data("event: change\ndata: {\"seq\":\(seq)}\n\n".utf8)) }
  }

  // MARK: Transport

  func answer(_ request: URLRequest) async throws -> Reply {
    let faults = state.withLock { it in
      it.asked.append("\(request.httpMethod ?? "GET") \(Self.path(request))")
      return it.faults
    }
    if faults.hasNoSignal { throw URLError(.notConnectedToInternet) }
    if faults.takes > .zero { try await Task.sleep(for: faults.takes) }
    if faults.isAway { throw URLError(.cannotConnectToHost) }
    if let status = faults.status {
      return Self.no(status, status == 429 ? "rate_limited" : "upstream_error", "Not now.")
    }
    let seq = state.withLock { $0.seq }
    let reply = state.withLock { $0.answer(request) }
    if state.withLock({ $0.seq }) != seq { tell() }
    if faults.losesAnswers { throw URLError(.networkConnectionLost) }
    return reply
  }

  func pour(_ request: URLRequest) async throws -> Pouring {
    let (pieces, tap) = AsyncThrowingStream<Data, any Error>.makeStream()
    guard Self.path(request) == "live" else {
      let reply = try await answer(request)
      tap.yield(reply.body)
      tap.finish()
      return Pouring(head: reply, pieces: pieces)
    }
    let (faults, isKnown, seq) = state.withLock { it in
      it.asked.append("GET live")
      return (it.faults, it.knows(request), it.seq)
    }
    if faults.hasNoSignal { throw URLError(.notConnectedToInternet) }
    if faults.isAway || faults.hasNoLive { throw URLError(.cannotConnectToHost) }
    guard isKnown else {
      tap.yield(Self.no(401, "unauthorized", "This token is not known.").body)
      tap.finish()
      return Pouring(
        head: Reply(status: 401, headers: ["content-type": "application/json"]), pieces: pieces)
    }
    tap.yield(Data("event: ready\ndata: {\"seq\":\(seq)}\n\n".utf8))
    let key = Int.random(in: 0...Int.max)
    state.withLock { $0.taps[key] = tap }
    tap.onTermination = { [weak self] _ in self?.state.withLock { $0.taps[key] = nil } }
    return Pouring(
      head: Reply(status: 200, headers: ["content-type": "text/event-stream"]), pieces: pieces)
  }

  fileprivate static func path(_ request: URLRequest) -> String {
    (request.url?.path ?? "").replacingOccurrences(of: "/api/v1/", with: "")
  }
  fileprivate static func yes(_ json: JSON) -> Reply {
    Reply(status: 200, headers: ["content-type": "application/json"], body: json.data)
  }
  fileprivate static func no(_ status: Int, _ code: String, _ message: String, after: Int? = nil)
    -> Reply
  {
    var headers = ["content-type": "application/json"]
    if let after { headers["retry-after"] = String(after) }
    return Reply(
      status: status, headers: headers,
      body: JSON.object(["error": ["code": .text(code), "message": .text(message)]]).data)
  }
}

extension WorldServer.State {
  fileprivate mutating func keep(_ thought: Thought) {
    seq += 1
    func number(_ it: Double?) -> JSON { it.map(JSON.double) ?? .null }
    func text(_ it: String?) -> JSON { it.map(JSON.text) ?? .null }
    thoughts[thought.id] = [
      "id": .text(thought.id), "body": .text(thought.body),
      "written_at": .text(thought.writtenAt.text), "tz": .text(thought.zone),
      "local_date": .text(thought.day.text), "lat": number(thought.latitude),
      "lng": number(thought.longitude), "accuracy_m": number(thought.accuracy),
      "place_id": text(thought.placeID),
      "weather": thought.weather.map {
        ["kind": .text($0.rawValue), "temp_c": number(thought.temperature)]
      } ?? .null,
      "sketch_id": text(thought.drawing), "edit_conflict": .bool(thought.conflict),
      "pinned": .bool(thought.pinned), "source": "app", "revision": .int(Int64(thought.revision)),
      "tags": .list(Tags.of(thought.body).map(JSON.text)),
      "created_at": .text(thought.writtenAt.text),
      "updated_at": .text((thought.updatedAt ?? thought.writtenAt).text),
      "deleted_at": text(thought.deletedAt?.text), "reply_to": .null, "prompt_id": .null,
      "seq": .int(seq),
    ]
  }
  fileprivate mutating func keep(_ place: Place) {
    seq += 1
    places[place.id] = [
      "id": .text(place.id), "name": .text(place.name),
      "lat": place.latitude.map(JSON.double) ?? .null,
      "lng": place.longitude.map(JSON.double) ?? .null, "source": "device", "seq": .int(seq),
    ]
  }

  fileprivate func knows(_ request: URLRequest) -> Bool {
    let said = request.value(forHTTPHeaderField: "Authorization") ?? ""
    return said.hasPrefix("Bearer ") && known.contains(String(said.dropFirst(7)))
  }

  /// What is wrong with the passcode that came along, if anything.
  private mutating func wrong(_ body: JSON?) -> Reply? {
    guard let passcode = body?["proof"]?["passcode"]?.text else {
      return WorldServer.no(403, "needs_proof", "This needs the passcode.")
    }
    if tries >= 5 { return WorldServer.no(429, "wait", "Too many tries.", after: 24) }
    guard passcode == self.passcode else {
      tries += 1
      return tries >= 5
        ? WorldServer.no(429, "wait", "Too many tries.", after: 30)
        : WorldServer.no(403, "wrong_passcode", "Not that one.")
    }
    tries = 0
    return nil
  }

  fileprivate mutating func answer(_ request: URLRequest) -> Reply {
    let path = WorldServer.path(request)
    let method = request.httpMethod ?? "GET"
    let body = request.httpBody.flatMap { JSON(parsing: $0) }
    let query = Dictionary(
      (URLComponents(url: request.url ?? URL(fileURLWithPath: "/"), resolvingAgainstBaseURL: false)?
        .queryItems ?? []).map { ($0.name, $0.value ?? "") }, uniquingKeysWith: { $1 })
    let ok: JSON = ["ok": true]

    if path == "instance" {
      var facts: [String: JSON] = [
        "name": "Feed", "version": "3.0.0", "api_version": 1,
        "configured": .bool(!faults.isNotSetUp),
        "stage": faults.isNotSetUp ? "connect" : "complete",
        "passcode": ["kind": "digits", "length": .int(Int64(passcode.count))],
        "supabase_url": faults.journal.map { .text($0) } ?? .null, "anon_key": "FAKE",
        "limits": [
          "thought_characters": 20000, "ops_per_push": 100, "rows_per_pull": 2000,
          "import_bytes": 20_000_000,
        ],
      ]
      if !faults.isOld { facts["proof"] = ["passcode"] }
      return WorldServer.yes(.object(facts))
    }
    if faults.isNotSetUp { return setUp(path, body) }
    guard knows(request) else {
      return WorldServer.no(401, "unauthorized", "This token is not known.")
    }
    let parts = path.split(separator: "/").map(String.init)
    switch (method, parts.first ?? "", parts.dropFirst().first) {
    case ("GET", "sync", "pull"): return pull(query)
    case ("POST", "sync", "push"):
      return WorldServer.yes(["results": .list((body?["ops"]?.list ?? []).map { apply($0) })])
    case ("GET", "search", _):
      return WorldServer.yes([
        "total": .int(Int64(thoughts.values.count { $0["deleted_at"]?.isNull != false }))
      ])
    case ("GET", "thoughts", let id?):
      return WorldServer.yes(["revisions": .list(versions[id] ?? [])])
    case ("GET", "sketches", _):
      let svg =
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 1000 750\"><rect width=\"100%\" height=\"100%\" fill=\"#f3efe5\"/><path d=\"M100 500Q300 100 500 480 700 120 900 500L880 520Q700 160 500 520 300 140 120 520Z\" fill=\"#1f1c18\"/><path d=\"M200 600Q500 640 800 600L800 612Q500 652 200 612Z\" fill=\"#b23a2a\"/></svg>"
      return query["format"] == "svg"
        ? Reply(status: 200, headers: ["content-type": "image/svg+xml"], body: Data(svg.utf8))
        : WorldServer.yes(["id": .maybeText(parts.last), "aspect": "landscape", "data": "1AAA="])
    case ("GET", "connection", nil):
      return WorldServer.yes([
        "supabase_url": "https://db.example.com", "reachable": true, "answered_ms": 65,
        "schema_version": faults.tablesAreBehind ? 13 : 14, "latest_version": 14,
        "updates": "pg-meta", "secret_from": "file", "reset_passcode_set": false,
      ])
    case ("POST", "connection", "test"):
      let bad = faults.secretIsWrong
      let checks = ["url", "auth", "rest", "service", "live"].map { id -> JSON in
        let isBad = bad && (id == "service" || id == "live")
        return [
          "id": .text(id), "label": .text(id), "ok": .bool(!isBad),
          "message": isBad
            ? "The secret key was refused. Copy it again from your Supabase settings." : "Fine.",
        ]
      }
      return WorldServer.yes(["ok": .bool(!bad), "checks": .list(checks)])
    case ("POST", "setup", "migrate"):
      let was = faults.tablesAreBehind
      faults.tablesAreBehind = false
      return WorldServer.yes([
        "ok": true, "method": "pg-meta", "applied": was ? [14] : [], "schema_version": 14,
        "latest_version": 14, "message": "",
      ])
    case ("GET", "setup", "sql"):
      return Reply(
        status: 200, headers: ["content-type": "text/plain"],
        body: Data("create table if not exists fd_thoughts (\n  id uuid primary key\n);\n".utf8))
    case ("GET", "devices", _): return WorldServer.yes(["devices": .list(devices.map(JSON.object))])
    case ("GET", "tokens", _):
      let all = tokens.enumerated().map { n, token -> JSON in
        n == 0 ? .object(token.merging(["current": true]) { $1 }) : .object(token)
      }
      return WorldServer.yes(["tokens": .list(all)])
    case ("POST", "import", _): return bringIn(body)
    case ("DELETE", _, _), ("POST", "tokens", _), ("POST", "auth", _):
      if faults.isOld { return WorldServer.no(403, "forbidden", "That is a browser’s alone.") }
      if let wrong = wrong(body) { return wrong }
      let last = parts.last ?? ""
      switch (method, parts[0], last) {
      case ("DELETE", "devices", _): devices.removeAll { $0["id"]?.text == last }
      case ("DELETE", "tokens", _): tokens.removeAll { $0["id"]?.text == last }
      case ("DELETE", "auth", _): passkeys.removeAll { $0["id"]?.text == last }
      case ("POST", "tokens", _):
        let new: [String: JSON] = [
          "id": .text(World.id(World.now, 10 + tokens.count)), "name": body?["name"] ?? "",
          "hint": "fd_FAK", "last_used_at": .null, "created_at": .text(World.now.text),
        ]
        tokens.append(new)
        known.insert("fd_FAKE4mZ0")
        return WorldServer.yes(.object(new.merging(["token": "fd_FAKE4mZ0"]) { $1 }))
      case (_, _, "read"): return WorldServer.yes(["passkeys": .list(passkeys.map(JSON.object))])
      case (_, _, "signout-everywhere"): devices = []
      case (_, _, "signout"):
        let said = request.value(forHTTPHeaderField: "Authorization") ?? ""
        known.remove(String(said.dropFirst(7)))
      case (_, _, "change"):
        guard let new = body?["passcode"]?.text, new == body?["confirm"]?.text else {
          return WorldServer.no(400, "bad_request", "That was another one.")
        }
        passcode = new
      default: return WorldServer.no(404, "not_found", "There is no such thing.")
      }
      return WorldServer.yes(ok)
    default: return WorldServer.no(404, "not_found", "There is no such thing.")
    }
  }

  private mutating func setUp(_ path: String, _ body: JSON?) -> Reply {
    let state: JSON = [
      "stage": "connect", "from_env": ["supabase_url": false, "service_role_key": true],
    ]
    switch path {
    case "setup/state": return WorldServer.yes(state)
    case "setup/check":
      let text = body?["supabase_url"]?.text ?? ""
      let isFine = body?["field"]?.text != "supabase_url" || text.hasPrefix("https://")
      return WorldServer.yes([
        "ok": .bool(isFine), "message": isFine ? "It answers." : "Nothing answers there.",
      ])
    case "setup/connect":
      return WorldServer.yes([
        "ok": true, "state": state,
        "checks": .list(
          ["url", "auth", "rest", "service", "live"].map {
            ["id": .text($0), "label": .text($0), "ok": true, "message": "Fine."]
          }),
      ])
    case "setup/migrate":
      return WorldServer.yes([
        "ok": true, "method": "pg-meta", "applied": [1, 2], "schema_version": 14,
        "latest_version": 14, "message": "",
      ])
    case "setup/passcode":
      passcode = body?["passcode"]?.text ?? passcode
      return WorldServer.yes(["ok": true])
    case "auth/passcode":
      guard body?["passcode"]?.text == passcode else {
        return WorldServer.no(401, "unauthorized", "Not that one.")
      }
      return WorldServer.yes(["access_token": "FAKE-session"])
    case "tokens":
      known.insert(World.token)
      faults.isNotSetUp = false
      return WorldServer.yes(["id": "1", "name": "This iPhone", "token": .text(World.token)])
    default: return WorldServer.no(503, "not_configured", "Feed has not been set up yet.")
    }
  }

  private func pull(_ query: [String: String]) -> Reply {
    let limit = Int(query["limit"] ?? "") ?? 500
    let all = Array(thoughts.values)
    if let since = query["since"].flatMap({ Int64($0) }) {
      var changes: [(seq: Int64, kind: String, row: JSON)] = []
      for row in all where row["seq"]?.int ?? 0 > since {
        changes.append((row["seq"]?.int ?? 0, "thoughts", .object(row)))
      }
      for row in places.values where row["seq"]?.int ?? 0 > since {
        changes.append((row["seq"]?.int ?? 0, "places", .object(row)))
      }
      if let at = settings["seq"]?.int, at > since {
        changes.append((at, "settings", .object(settings)))
      }
      for one in gone where one.seq > since {
        changes.append(
          (
            one.seq, "tombstones",
            ["table": .text(one.table), "id": .text(one.id), "seq": .int(one.seq)]
          ))
      }
      changes.sort { $0.seq < $1.seq }
      let page = changes.prefix(limit)
      var answer: [String: JSON] = ["more": .bool(changes.count > limit)]
      for kind in ["thoughts", "places", "settings", "tombstones"] {
        answer[kind] = .list(page.filter { $0.kind == kind }.map(\.row))
      }
      answer["seq"] = .int(page.last?.seq ?? max(since, seq))
      return WorldServer.yes(.object(answer))
    }
    let order = all.sorted {
      ($0["written_at"]?.text ?? "", $0["id"]?.text ?? "")
        > ($1["written_at"]?.text ?? "", $1["id"]?.text ?? "")
    }
    var rest = order[...]
    if let at = query["before_written_at"], let id = query["before_id"] {
      rest = rest.drop { ($0["written_at"]?.text ?? "", $0["id"]?.text ?? "") >= (at, id) }
    }
    let page = rest.prefix(limit)
    var answer: [String: JSON] = [
      "more": .bool(rest.count > limit), "thoughts": .list(page.map(JSON.object)),
    ]
    if query["before_id"] == nil {
      answer["seq"] = .int(seq)
      answer["places"] = .list(places.values.map(JSON.object))
      answer["settings"] = settings.isEmpty ? [] : .list([.object(settings)])
    }
    if rest.count > limit, let last = page.last {
      answer["next"] = [
        "before_written_at": last["written_at"] ?? .null, "before_id": last["id"] ?? .null,
      ]
    }
    return WorldServer.yes(.object(answer))
  }

  /// The rules of `fd_apply_ops`, as far as an app meets them.
  private mutating func apply(_ op: JSON) -> JSON {
    let opID = op["op_id"]?.text ?? ""
    func says(_ status: String, _ message: String? = nil) -> JSON {
      var out: [String: JSON] = ["op_id": .text(opID), "status": .text(status)]
      if let message {
        out["code"] = "refused"
        out["message"] = .text(message)
      }
      return .object(out)
    }
    if done.contains(opID) { return says("replayed") }
    let kind = op["kind"]?.text ?? ""
    if let why = faults.refuses[kind] { return says("refused", why) }
    let id = op["id"]?.text ?? ""
    seq += 1
    func touch(_ fields: [String: JSON]) -> Bool {
      guard thoughts[id] != nil else { return false }
      thoughts[id]?.merge(fields) { $1 }
      thoughts[id]?["seq"] = .int(seq)
      thoughts[id]?["updated_at"] = .text(Moment.now().text)
      return true
    }
    switch kind {
    case "thought.create":
      guard let sent = op["thought"]?.object, let new = sent["id"]?.text,
        let text = sent["body"]?.text,
        let at = sent["written_at"]?.text.flatMap(Moment.init), let zone = sent["tz"]?.text
      else { return says("refused", "it is not a thought.") }
      if text.utf16.count > faults.longest {
        return says("refused", "it is longer than 20,000 letters.")
      }
      if let place = sent["place_id"]?.text, places[place] == nil {
        return says("refused", "its place is not known.")
      }
      if thoughts[new] == nil {
        seq -= 1
        keep(
          Thought(
            id: new, body: text, writtenAt: at, zone: zone, placeID: sent["place_id"]?.text,
            latitude: sent["lat"]?.number, longitude: sent["lng"]?.number,
            pinned: sent["pinned"]?.bool ?? false))
      }
    case "thought.edit":
      guard let row = thoughts[id] else { return says("refused", "it is not there.") }
      let (was, base) = (row["revision"]?.int ?? 1, op["base_revision"]?.int ?? 1)
      let old = row["body"]?.text ?? ""
      let new = op["changes"]?["body"]?.text ?? old
      if new.utf16.count > faults.longest {
        return says("refused", "it is longer than 20,000 letters.")
      }
      versions[id, default: []].append([
        "revision": .int(was), "body": .text(old), "written_at": row["written_at"] ?? .null,
        "replaced_at": .text(Moment.now().text),
      ])
      _ = touch([
        "body": .text(new), "revision": .int(was + 1),
        "edit_conflict": .bool(base < was || row["edit_conflict"]?.bool == true),
      ])
    case "thought.pin":
      let leads = op["pinned"] ?? false
      if leads == true {
        for (other, row) in thoughts
        where other != id && row["local_date"] == thoughts[id]?["local_date"]
          && row["pinned"] == true
        {
          thoughts[other]?["pinned"] = false
          thoughts[other]?["seq"] = .int(seq)
        }
      }
      if !touch(["pinned": leads]) { return says("refused", "it is not there.") }
    case "thought.delete":
      if !touch(["deleted_at": .text(Moment.now().text)]) {
        return says("refused", "it is not there.")
      }
    case "thought.restore":
      if !touch(["deleted_at": .null]) { return says("refused", "it is not there.") }
    case "thought.purge":
      thoughts[id] = nil
      gone.append(("fd_thoughts", id, seq))
    case "thought.locate":
      guard let place = op["place_id"]?.text, places[place] != nil else {
        return says("refused", "its place is not known.")
      }
      _ = touch(["lat": op["lat"] ?? .null, "lng": op["lng"] ?? .null, "place_id": .text(place)])
    case "place.create":
      guard let new = op["place"]?.object, let id = new["id"]?.text else {
        return says("refused", "it is not a place.")
      }
      if places[id] == nil { places[id] = new.merging(["seq": .int(seq)]) { $1 } }
    case "place.rename":
      places[id]?.merge(["name": op["name"] ?? "", "seq": .int(seq)]) { $1 }
    case "place.clear":
      places[id]?.merge(["lat": .null, "lng": .null, "seq": .int(seq)]) { $1 }
    case "settings.set":
      settings.merge(op["changes"]?.object ?? [:]) { $1 }
      settings["seq"] = .int(seq)
    default: return says("refused", "it is not known.")
    }
    done.insert(opID)
    return says("applied")
  }

  private mutating func bringIn(_ body: JSON?) -> Reply {
    var (added, already): (Int64, Int64) = (0, 0)
    for line in (body?["text"]?.text ?? "").split(separator: "\n") {
      guard let row = JSON(parsing: Data(line.utf8)), let id = row["id"]?.text,
        let at = row["written_at"]?.text.flatMap(Moment.init), let zone = row["tz"]?.text
      else { continue }
      if thoughts[id] != nil {
        already += 1
        continue
      }
      added += 1
      keep(Thought(id: id, body: row["body"]?.text ?? "", writtenAt: at, zone: zone))
    }
    return WorldServer.yes(["added": .int(added), "already": .int(already), "problems": []])
  }
}

extension JSON {
  fileprivate static func maybeText(_ text: String?) -> JSON { text.map(JSON.text) ?? .null }
}
