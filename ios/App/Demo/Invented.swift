#if STEPS
  import Core
  import Foundation
  import Wire

  /// An invented owner's papers, the same each time.
  nonisolated enum Invented {
    static let zone = "Europe/London"
    static let today = Day(year: 2026, month: 12, day: 31)
    /// 9:41 pm.
    static let now = Moment(day: today, minutes: 21 * 60 + 41, in: zone)
    static let account = (try? Address(typed: "feed.example.com")).map {
      Account(address: $0, token: "fd_FAKE8Kq0000000000000000000000000000")
    }

    private static let homes = [
      "Home", "Out", "Bus", "Bakery", "Train", "The Meadows", "Work", "Station",
    ]
    static let places: [Core.Place] = homes.enumerated().map { at, name in
      Core.Place(id: "place-\(at)", name: name, latitude: 51.5 + Double(at) / 100, longitude: -0.1)
    }

    static func thought(
      _ id: String, _ day: Day, _ hour: Int, _ minute: Int, _ body: String, at place: Int? = 0,
      _ weather: Weather? = .clear
    ) -> Thought {
      Thought(
        id: id, body: body, writtenAt: Moment(day: day, minutes: hour * 60 + minute, in: zone),
        zone: zone, place: place.map { homes[$0] }, placeID: place.map { "place-\($0)" },
        weather: weather)
    }

    static let kettle = thought(
      "kettle", today, 21, 36, "The kettle sounds like rain if you are in the other room.")
    /// A drawing of an earlier Feed: two hills and a path.
    static let drawn =
      "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 1000 750\"><path d=\"M100 500Q300 100 500 480 700 120 900 500L880 520Q700 160 500 520 300 140 120 520Z\" fill=\"#1f1c18\"/><path d=\"M200 600Q500 640 800 600L798 616Q500 660 202 616Z\" fill=\"#a33b2a\"/></svg>"

    /// A file to bring in.
    static func file(isGood: Bool) -> Incoming.File {
      isGood
        ? Incoming.File(
          name: "notes.csv",
          data: Data(
            """
            date,text,place
            2024-03-03 08:12,The heron is back at the canal.,Canal
            2024-03-04 19:40,Bread is louder when nobody talks.,Home
            2024-06-28 23:05,The night bus has one green seat.,
            not a date,This one has no day.,Home

            """.utf8), modified: now)
        : Incoming.File(
          name: "picture.zip", data: Data([0x50, 0x4b, 3, 4, 0, 1, 2, 3]), modified: now)
    }

    static let sun = thought(
      "sun", today, 14, 54,
      "A thin white sun, like a coin behind paper. Biscuit stole a sock and brought it back, slightly improved."
    )
    static let todays: [Thought] = [
      kettle, sun,
      thought(
        "shop", today, 14, 26,
        "Walked to the shop that turned out to be shut. Passed a garden that is entirely sunflowers and one gnome.",
        at: 1),
      thought(
        "bus", today, 8, 50, "Missed the bus. A hard bright morning, everything outlined.", at: 2),
    ]
    static let lamps = thought(
      "lamps", today - 2, 16, 10,
      "There is a shop on the corner that sells only lamps, and it is the darkest shop in the street. I went in to ask. The girl at the till says it was the owner’s nephew, who has been to a course. He told them that nobody buys a lamp in a bright room, and since then they switch on one a day, in turn, so that each of them has its moment. Today it was a green one. It looked surprised.",
      at: 1, .cloud)

    private static let said = [
      "Do snails know about each other?",
      "Found the other glove. It was the first glove.",
      "The stairs have a favourite step.",
      "Two pigeons are arguing on the ledge, and one of them is right.",
      "Somebody has left one glove on every bench.",
      "The conductor hums. He does not know that he hums.",
      "Soup again, on purpose.",
      "Scales are boring in the fingers and pleasant in the head.",
      "A dog in a raincoat, embarrassed by it.",
      "The library smells of rain that fell in another year.",
      "Third umbrella this year.",
      "If I were a street I would be a short one.",
      "Three good things: the smell of rain on hot stone, a good pear, the dog’s ears.",
      "The moss garden after rain is a colour I have no pencil for.",
      "Nobody in the whole carriage was looking at the sea.",
    ]
    private static let skies: [Weather] = [
      .clear, .cloud, .rain, .clear, .snow, .fog, .clear, .wind,
    ]

    /// Two years of them: most days have one or two.
    static let older: [Thought] = {
      var all = [
        thought(
          "post", today - 1, 7, 12,
          "Dreamt the old house had been moved one street over, and nobody had told the post.",
          at: 0,
          .snow),
        thought(
          "roof", today - 3, 8, 4, "Rain on the long roof at the station sounds like an audience.",
          at: 7, .rain),
        thought("scales", today - 3, 17, 41, said[7], at: 4, .rain),
        thought("hums", today - 3, 17, 20, said[5], at: 4, .rain),
        thought("glove", today - 365, 8, 10, said[4], at: 1, .cloud), lamps,
      ]
      for back in 4..<760 where back != 365 && back % 7 != 3 && back % 11 != 5 {
        for one in 0...(back % 3 == 0 ? 2 : back % 2) {
          let pick = (back * 7 + one * 5) % said.count
          all.append(
            thought(
              "t\(back)-\(one)", today - back, 8 + (back * 5 + one * 4) % 14, (back * 13) % 60,
              said[pick], at: (back + one * 3) % homes.count, skies[(back + one) % skies.count]))
        }
      }
      return all
    }()
    static var thoughts: [Thought] { todays + older }

    static func shown(_ change: (inout Journal.Shown) -> Void = { _ in }) -> Journal.Shown {
      var it = Journal.Shown()
      it.thoughts = thoughts
      it.places = places
      it.account = account
      it.server = ServerFacts(version: "3.0.0")
      it.preferences.place = true
      it.preferences.locksAfter = 300
      it.whereabouts = "Home"
      it.ledger = ledger
      change(&it)
      return it
    }

    static let ledger: Ledger = {
      var it = Ledger()
      let times = [
        96, 135, 73, 143, 96, 120, 210, 88, 100, 76, 420, 131, 97, 145, 96, 102, 135, 101, 160, 84,
        92, 118, 99, 593,
      ]
      it.crossings = times.enumerated().map { at, time in
        Crossing(
          id: at, at: now.date.addingTimeInterval(Double(at - times.count) * 15),
          method: at % 4 == 0 ? "POST" : "GET",
          path: at % 4 == 0 ? "sync/push" : "sync/pull",
          end: at == 10 ? .none : .answered(200), milliseconds: time, sent: 420, received: 9100)
      }
      it.requests = 214
      it.failed = 1
      it.sent = 18_000
      it.received = 2_100_000
      it.taken = 31
      it.takenAt = now.date.addingTimeInterval(-60)
      it.heard = 14
      it.heardAt = now.date
      it.isLive = true
      it.clock = 0
      return it
    }()
  }

  /// A server that is not there. Its passcode is 123456, and everything that is asked it knows.
  nonisolated struct InventedServer: Transport {
    enum Way: Sendable { case fine, noSignal, badKey, behind, waits, silent }
    var way = Way.fine

    func pour(_ request: URLRequest) async throws -> Pouring { throw URLError(.timedOut) }

    func answer(_ request: URLRequest) async throws -> Reply {
      if way == .noSignal { throw URLError(.notConnectedToInternet) }
      if way == .silent { try await Task.sleep(for: .seconds(3600)) }
      let path = (request.url?.path() ?? "").replacing("/api/v1/", with: "")
      let sent = request.httpBody.flatMap { try? JSONDecoder().decode(JSON.self, from: $0) }
      if let proof = sent?["proof"], proof["passcode"]?.text != "123456" {
        return say(403, "{\"error\":{\"code\":\"wrong_passcode\",\"message\":\"Not that one.\"}}")
      }
      switch (request.httpMethod ?? "GET", path) {
      case ("GET", "instance"):
        return say(
          200,
          "{\"name\":\"Feed\",\"version\":\"3.0.0\",\"api_version\":1,\"configured\":true,\"proof\":[\"passcode\"],\"passcode\":{\"kind\":\"digits\",\"length\":6}}"
        )
      case ("GET", "devices"):
        return say(
          200,
          "{\"devices\":[{\"id\":\"d1\",\"name\":\"Kitchen iPad\",\"last_seen_at\":\"2026-11-30T09:12:00Z\",\"created_at\":\"2026-05-12T09:12:00Z\",\"current\":false},{\"id\":\"d2\",\"name\":\"Old laptop\",\"last_seen_at\":\"2026-11-08T09:12:00Z\",\"created_at\":\"2026-05-12T09:12:00Z\",\"current\":false}]}"
        )
      case ("GET", "tokens"):
        return say(
          200,
          "{\"tokens\":[{\"id\":\"t1\",\"name\":\"This iPhone\",\"hint\":\"fd_8Kq\",\"current\":true},{\"id\":\"t2\",\"name\":\"My Shortcut\",\"hint\":\"fd_x2A\",\"last_used_at\":\"2026-11-30T09:12:00Z\",\"current\":false},{\"id\":\"t3\",\"name\":\"Kitchen button\",\"hint\":\"fd_m0Z\",\"last_used_at\":null,\"current\":false}]}"
        )
      case ("POST", "tokens"):
        return say(
          201,
          "{\"id\":\"t4\",\"name\":\"A Shortcut\",\"hint\":\"fd_FAK\",\"token\":\"fd_FAKE4mZ0000000000000000000000000\",\"current\":false}"
        )
      case ("POST", "auth/passkeys/read"):
        return say(
          200,
          "{\"passkeys\":[{\"id\":\"p1\",\"name\":\"Kitchen iPad\",\"host\":\"feed.example.com\",\"created_at\":\"2026-11-03T09:12:00Z\",\"last_used_at\":\"2026-11-30T09:12:00Z\"},{\"id\":\"p2\",\"name\":\"Old laptop\",\"host\":\"feed.example.com\",\"created_at\":\"2026-05-12T09:12:00Z\",\"last_used_at\":null}]}"
        )
      case ("GET", "connection"):
        return say(
          200,
          "{\"supabase_url\":\"https://db.example.com\",\"reachable\":true,\"answered_ms\":65,\"schema_version\":\(way == .behind ? 13 : 14),\"latest_version\":14,\"updates\":\"\(way == .behind ? "manual" : "connection")\",\"secret_from\":\"file\",\"reset_passcode_set\":false}"
        )
      case ("POST", "connection/test"):
        let bad = way == .badKey
        let checks = ["url", "auth", "rest", "service", "live"].map {
          "{\"id\":\"\($0)\",\"label\":\"\",\"ok\":\(bad && $0 == "service" ? "false" : "true"),\"message\":\"\(bad && $0 == "service" ? "The secret key was refused. Copy it again from your Supabase settings." : "")\"}"
        }
        return say(200, "{\"ok\":\(!bad),\"checks\":[\(checks.joined(separator: ","))]}")
      case ("POST", "setup/migrate"):
        return say(
          200,
          way == .behind
            ? "{\"ok\":false,\"method\":\"manual\",\"applied\":[],\"schema_version\":13,\"latest_version\":14,\"message\":\"\"}"
            : "{\"ok\":true,\"method\":\"connection\",\"applied\":[],\"schema_version\":14,\"latest_version\":14,\"message\":\"\"}"
        )
      case ("GET", "setup/sql"):
        return Reply(
          status: 200, headers: ["content-type": "text/plain"],
          body: Data(
            "create table if not exists fd_thoughts (\n  id uuid primary key,\n  body text not null\n);"
              .utf8))
      case ("GET", "sketches/drawn"):
        return Reply(
          status: 200, headers: ["content-type": "image/svg+xml"], body: Data(Invented.drawn.utf8))
      default: return say(200, "{\"ok\":true}")
      }
    }
    private func say(_ status: Int, _ body: String) -> Reply {
      Reply(status: status, headers: ["content-type": "application/json"], body: Data(body.utf8))
    }
  }

  /// What a step keeps, it keeps in memory.
  nonisolated final class InventedVault: Vault, @unchecked Sendable {
    private let lock = NSLock()
    private var all: [String: Data] = [:]
    func data(for key: String) -> Data? { lock.withLock { all[key] } }
    func set(_ data: Data?, for key: String) -> Bool {
      lock.withLock { all[key] = data }
      return true
    }
  }
  struct InventedFace: Biometry {
    enum Who: Sendable { case known, stranger, looks, none }
    var who = Who.known
    var isThere: Bool { who != .none }
    func knows(_ why: String) async -> Bool {
      if who == .looks { try? await Task.sleep(for: .seconds(3600)) }
      if !Press.isStill { try? await Task.sleep(for: .milliseconds(1300)) }
      return who == .known
    }
  }
#endif
