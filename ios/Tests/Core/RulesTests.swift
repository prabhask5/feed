import Foundation
import Testing
import Wire

@testable import Core

/// What the web app makes of the same things (`golden.mjs`).
private let golden: JSON = {
  let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
    .appendingPathComponent("golden.jsonl")
  return (try? Data(contentsOf: file)).flatMap { JSON(parsing: $0) } ?? .null
}()
private func all(_ key: String) -> [JSON] { golden[key]?.list ?? [] }
extension JSON {
  fileprivate subscript(_ at: Int) -> JSON { list?[at] ?? .null }
  fileprivate var texts: [String] { list?.compactMap(\.text) ?? [] }
  fileprivate var whole: Int { Int(number ?? .nan) }
}

private func made(_ it: JSON) -> Thought {
  Thought(
    id: it["id"]?.text ?? "", body: it["body"]?.text ?? "",
    writtenAt: Moment(ms: it["at"]?.int ?? 0), zone: it["tz"]?.text ?? "", place: it["place"]?.text,
    latitude: it["lat"]?.number, longitude: it["lng"]?.number,
    weather: it["weather"]?.text.flatMap { Weather(rawValue: $0) },
    pinned: it["pinned"]?.bool ?? false, drawing: it["sketch"]?.text,
    isReply: it["reply"]?.bool ?? false)
}
private let thoughts: [Thought] = all("thoughts").map(made)

@Suite struct RulesTests {
  @Test func theWebsAnswersAreThere() {
    #expect(thoughts.count == 900)
    for (thought, it) in zip(thoughts, all("thoughts")) {
      #expect(thought.day.text == it["day"]?.text)
    }
  }

  @Test func words() {
    for it in all("words") {
      let text = it["text"]?.text ?? ""
      #expect(Fold.words(text) == it["tokens"]?.texts, "\(text)")
      #expect(Tags.of(text) == it["tags"]?.texts, "\(text)")
      let spans = Fold.spans(text)
      #expect(spans.map(\.word) == it["spans"]?.list?.compactMap { $0[0].text }, "\(text)")
      #expect(
        spans.map { String(text[$0.range]) } == it["spans"]?.list?.compactMap { $0[1].text },
        "\(text)")
    }
  }

  @Test func headlines() {
    for it in all("split") {
      let text = it["text"]?.text ?? ""
      let (headline, story) = Headline.split(text)
      #expect(headline == it["headline"]?.text)
      #expect(story == it["story"]?.text)
      #expect(Headline.size(text) == it["size"]?.number)
    }
  }

  @Test func questions() {
    let index = Index(thoughts)
    let places = Dictionary(uniqueKeysWithValues: thoughts.enumerated().map { ($1.id, $0) })
    for it in all("queries") {
      let text = it["text"]?.text ?? ""
      let query = Query(text)
      #expect(query.clauses.count == it["terms"]?.list?.count, "\(text): \(query.clauses)")
      #expect(index.ids(query).map { places[$0] } == it["ids"]?.list?.map(\.whole), "\(text)")
      let marks = thoughts.prefix(30).map { thought in
        query.marks(in: thought.body).map { String(thought.body[$0]) }.joined(separator: "/")
      }
      #expect(marks == it["marks"]?.texts, "\(text)")
    }
  }

  /// Added one by one, changed and taken away, it answers as one that was made at once.
  @Test func anIndexThatChanges() {
    var some = thoughts
    var index = Index(Array(some.prefix(600)))
    for thought in some.suffix(300).shuffled() { index.add(thought) }
    for at in stride(from: 0, to: 900, by: 7) {
      some[at].body = some[(at * 31 + 5) % 900].body
      index.add(some[at])
    }
    for at in stride(from: 899, to: 0, by: -11) { index.remove(some.remove(at: at).id) }
    let fresh = Index(some)
    #expect(index.count == some.count && index.waste > 0)
    for it in all("queries") {
      let query = Query(it["text"]?.text ?? "")
      #expect(index.ids(query) == fresh.ids(query))
    }
  }

  @Test func whatIsShownOfALongOne() {
    let text =
      String(repeating: "one two three ", count: 30) + "needle "
      + String(repeating: "four five ", count: 40)
    let hit = Hit(
      Thought(id: "a", body: text, writtenAt: World.now, zone: "UTC"), for: Query("needle"))
    #expect(hit.marks.map { String(hit.excerpt[$0]) } == ["needle"])
    #expect(hit.excerpt.hasPrefix("… ") && hit.excerpt.hasSuffix(" …") && hit.excerpt.count < 280)
  }

  @Test func zones() {
    for it in all("zones") {
      let (at, zone) = (Moment(ms: it["at"]?.int ?? 0), it["tz"]?.text ?? "")
      let wall = at.wall(in: zone)
      #expect(
        wall.day.text == it["day"]?.text && wall.minutes == it["minutes"]?.whole, "\(at) \(zone)")
      #expect(Moment(day: wall.day, minutes: wall.minutes, in: zone).ms == it["back"]?.int)
      #expect(Moment(day: wall.day, minutes: 150, in: zone).ms == it["noon"]?.int)
      #expect(Moment(at.text) == at)
    }
    #expect(Moment("2026-12-31 19:12:00.123456+00")?.text == "2026-12-31T19:12:00.123Z")
    #expect(Moment("2026-12-31T19:12:00+05:30")?.text == "2026-12-31T13:42:00.000Z")
    #expect(Moment("2026-12-31") == nil && Moment("2026-02-30T00:00:00Z") == nil)
  }

  @Test func howItIsSaid() {
    for it in all("dates") {
      let day = Day(it["day"]?.text ?? "") ?? World.today
      #expect(Words.date(day) == it["long"]?.text && day.weekday == it["weekday"]?.whole)
      #expect(abs(Words.moonPhase(day) - (it["moon"]?.number ?? 9)) < 1e-9)
      #expect(Words.moon(day) == it["moonName"]?.text)
    }
    let first = Day(year: 2026, month: 1, day: 1)
    #expect((0..<60).map { Words.moon(first + $0) } == golden["moons"]?.texts)
    for it in all("clocks") { #expect(Words.clock(it[0].whole) == it[1].text) }
    for it in all("where") { #expect(Words.at(it[0].text ?? "") == it[1].text) }
    #expect(Words.figures(1_234_567) == "1,234,567" && Words.number(12) == "Twelve")
    #expect(Words.thoughts(0) == "No thoughts" && Words.thoughts(1) == "One thought")
    #expect(Words.beneath(World.today - 1, today: World.today) == "Yesterday, Wednesday")
    #expect(Words.near(Day(year: 2025, month: 11, day: 3), today: World.today) == "3 November 2025")
  }

  @Test func pictures() {
    for (n, it) in all("scenes").enumerated() {
      let weather = ["clear", "cloud", "rain", "snow", "storm", "fog", "wind", ""][n % 8]
      let scene = Scene(
        day: World.today, minutes: 61 * n, place: it["place"]?.text,
        weather: Weather(rawValue: weather))
      #expect(scene.ground.rawValue == it["ground"]?.text, "\(it["place"] ?? .null)")
      #expect(scene.sky.rawValue == it["sky"]?.text)
      #expect(abs(scene.hour - (it["hour"]?.number ?? -1)) < 1e-9)
      #expect(scene.seed == it["seed"]?.text)
    }
  }

  @Test func theSun() {
    for it in all("sun") {
      let found = Sun.on(
        Day(it[0].text ?? "") ?? World.today, latitude: it[1].number ?? 0,
        longitude: it[2].number ?? 0)
      switch found {
      case .staysUp: #expect(it[3]["kind"]?.text == "up")
      case .staysDown: #expect(it[3]["kind"]?.text == "down")
      case .rises(let up, let down):
        #expect(up.ms == it[3]["sunrise"]?.int && down.ms == it[3]["sunset"]?.int)
      }
    }
    #expect(thoughts.map(Sun.isNight) == all("night").map { $0.bool ?? false })
  }

  @Test func aDayIsLaidOut() {
    var book = Book()
    book.take(thoughts)
    #expect(book.count == 900)
    for it in all("layouts") {
      let ids = Set(it["ids"]?.texts ?? [])
      let front = Book.front(
        World.today, thoughts.filter { ids.contains($0.id) }.sorted(by: Book.isBefore))
      #expect(front.lead?.id == it["lead"]?.text)
      #expect(Columns.set(front.columns).map { $0.map(\.id) } == it["columns"]?.list?.map(\.texts))
      #expect(front.brief.map(\.id) == it["brief"]?.texts)
    }
  }

  @Test func theBackPage() {
    for it in all("backPages") {
      let year = it["year"]?.whole ?? 0
      let page = BackPage(
        year: year, thoughts: thoughts.filter { $0.day.year == year },
        today: Day(it["today"]?.text ?? "") ?? World.today)
      #expect(page.thoughts == it["thoughts"]?.whole && page.written == it["written"]?.whole)
      #expect(String(page.squares.map { $0 ? "#" : "." }) == it["squares"]?.text)
      #expect(page.clues.map(\.answer) == it["clues"]?.list?.compactMap { $0["answer"]?.text })
      #expect(page.clues.map(\.note) == it["clues"]?.list?.compactMap { $0["note"]?.text })
      #expect(page.clues.map(\.clue) == it["clues"]?.list?.compactMap { $0["clue"]?.text })
    }
    #expect(BackPage.boxed(21) == "TWENTY ONE" && BackPage.boxed(40) == "FORTY")
  }

  @Test func towns() throws {
    // (Beside the repository's own file, where this runs in it: a copy of the tests alone has none.)
    var at = URL(fileURLWithPath: #filePath).resolvingSymlinksInPath()
    var file: URL?
    for _ in 0..<8 {
      at.deleteLastPathComponent()
      for name in ["apps/web/public/geo/places.bin", "feed/apps/web/public/geo/places.bin"] {
        let there = at.appendingPathComponent(name)
        if file == nil, FileManager.default.fileExists(atPath: there.path) { file = there }
      }
    }
    guard
      let file = file
        ?? ProcessInfo.processInfo.environment["FEED_TOWNS"].map(URL.init(fileURLWithPath:))
    else { return }
    let towns = try Towns(packed: Data(contentsOf: file))
    for it in all("spots") {
      #expect(towns.name(it[0].number ?? 0, it[1].number ?? 0) == it[2].text, "\(it)")
    }
    #expect(throws: Inflate.Wrong.self) {
      try Towns(packed: Data("nothing of the kind, and long".utf8))
    }
  }

  // MARK: Files

  private func same(_ found: Incoming.Found, _ it: JSON) {
    #expect(found.problems.count == it["problems"]?.whole, "\(found.problems)")
    let there = it["thoughts"]?.list ?? []
    #expect(found.thoughts.map(\.body) == there.compactMap { $0["body"]?.text })
    #expect(found.thoughts.map(\.writtenAt.ms) == there.compactMap { $0["writtenAt"]?.int })
    #expect(found.thoughts.map(\.zone) == there.compactMap { $0["tz"]?.text })
    #expect(found.thoughts.map(\.place) == there.map { $0["place"]?.text })
    #expect(found.thoughts.map(\.latitude) == there.map { $0["lat"]?.number })
    #expect(found.thoughts.map(\.longitude) == there.map { $0["lng"]?.number })
  }
  private let zone = "America/New_York"

  @Test func otherPeoplesFiles() {
    let modified = Moment("2022-02-02T14:00:00Z")
    for it in all("markdown") {
      same(
        Incoming.markdown(
          it["text"]?.text ?? "", Day(year: 2022, month: 2, day: 2), zone, modified), it)
    }
    for it in all("csv") {
      let rows = Incoming.rows(it["text"]?.text ?? "")
      same(Incoming.csv(rows, rows.first.flatMap(Incoming.guess), zone), it)
    }
    same(Incoming.dayOne(golden["dayone"]?["text"]?.text ?? "", zone), golden["dayone"] ?? .null)
    same(
      Incoming.note(" a note\r\nof two lines ", Day(year: 2020, month: 5, day: 5), zone, nil),
      golden["note"] ?? .null)
    let feed = Incoming.feed(golden["feed"]?["text"]?.text ?? "", "")
    #expect(feed.thoughts.count == 40 && feed.problems.count == golden["feed"]?["problems"]?.whole)
    // (The web app makes the 1st of March of it: here it is no date.)
    #expect(Incoming.moment("2024-02-30", zone) == nil)
    for it in all("ids") {
      let one = Incoming.One(
        body: it[1].text ?? "", writtenAt: Moment(ms: it[2].int ?? 0), zone: "UTC")
      #expect(Incoming.id(Incoming.Format(rawValue: it[0].text ?? "") ?? .feed, one) == it[3].text)
    }
  }

  @Test func whatAFileIsSaidToBe() async {
    func file(_ name: String, _ text: String) -> Incoming.File {
      .init(name: name, data: Data(text.utf8), modified: World.now)
    }
    let wrong = await Incoming.read([file("holiday.pages", "x")])
    #expect(wrong.isEmpty)
    #expect(
      wrong.problems == [
        "holiday.pages: Feed reads .zip, .json, .csv, .md and .txt, and this is none of them."
      ])
    let broken = await Incoming.read([file("a.zip", "no zip")])
    #expect(broken.isEmpty && broken.problems.count == 1)
    let notes = await Incoming.read(
      [file("2020-01-02 b.txt", "one\n\ntwo"), file("a.md", "three")], asNotes: true)
    #expect(notes.count == 2 && notes.couldBeNotes && notes.from?.text == "2020-01-02")
    let long = await Incoming.read([file("a.txt", String(repeating: "x", count: 20_001))])
    #expect(long.isEmpty && long.unread == 1)
    let csv = await Incoming.read([file("a.csv", "x,y\n2020-01-01,hello")])
    #expect(csv.isEmpty && csv.header == ["x", "y"] && csv.columns == nil)
    let told = await Incoming.read(
      [file("a.csv", "x,y\n2020-01-01,hello")], columns: .init(date: 0, text: 1))
    #expect(told.count == 1 && told.samples == ["hello"])
  }

  /// The same file as the web app writes, letter by letter but for the order nobody promised.
  @Test func anExport() async throws {
    let lines = all("exported")
    var rows: [String: Row] = [:]
    for it in lines {
      let json = try #require(JSON(parsing: Data((it["line"]?.text ?? "").utf8)))
      let row = try #require(Page.thought(json))
      rows[json["id"]?.text ?? ""] = row
    }
    let places = Dictionary(
      thoughts.compactMap { $0.place.map { ("p" + $0, $0) } }, uniquingKeysWith: { $1 })
    let out = Outgoing(
      rows: rows, places: places,
      cards: ["c1": ["text": "What did you walk past?", "builtin": true]])
    for it in lines {
      let wanted = try #require(JSON(parsing: Data((it["line"]?.text ?? "").utf8)))
      let id = wanted["id"]?.text ?? ""
      let made = try #require(JSON(parsing: Data(out.line(id, rows[id] ?? [:]).utf8)))
      #expect(made == wanted)
    }
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: folder) }
    let file = folder.appendingPathComponent("feed.zip")
    let exported = try await out.write(
      to: file, versions: folder, progress: { _, _ in }, drawing: { _ in nil })
    #expect(exported.thoughts == lines.count)
    let all = try Zip.read([UInt8](Data(contentsOf: file)))
    let pages = Dictionary(
      uniqueKeysWithValues: all.map { ($0.name, String(decoding: $0.data, as: UTF8.self)) })
    for it in golden["pages"]?.list ?? [] {
      let day = it[0].text ?? ""
      #expect(pages["thoughts/\(day.prefix(4))/\(day).md"] == it[1].text)
    }
    // And back again, as the same thoughts.
    let back = await Incoming.read([
      .init(name: "feed.zip", data: try Data(contentsOf: file), modified: World.now)
    ])
    #expect(back.count == lines.count && back.format == .feed && back.unread == 0)
    #if os(Linux)
      // What the system has can read it, and what the system packed is read here.
      let python = URL(fileURLWithPath: "/usr/bin/python3")
      guard FileManager.default.isExecutableFile(atPath: python.path) else { return }
      let packed = folder.appendingPathComponent("packed.zip")
      let process = Process()
      process.executableURL = python
      process.arguments = [
        "-I", "-c",
        "import sys,zipfile\na=zipfile.ZipFile(sys.argv[1]);assert a.testzip() is None\nb=zipfile.ZipFile(sys.argv[2],'w',zipfile.ZIP_DEFLATED)\nfor n in a.namelist(): b.writestr(n,a.read(n))",
        file.path, packed.path,
      ]
      try process.run()
      process.waitUntilExit()
      #expect(process.terminationStatus == 0)
      let again = try Zip.read([UInt8](Data(contentsOf: packed)))
      #expect(again.map(\.data) == all.map(\.data))
    #endif
  }

  @Test func dates() {
    for number in stride(from: -800_000, to: 200_000, by: 377) {
      let day = Day(number: number)
      let parts = day.parts
      #expect(Day(year: parts.year, month: parts.month, day: parts.day) == day)
    }
    #expect(Day("2026-02-29") == nil && Day("2026-1-01") == nil && Day("2024-02-29") != nil)
    #expect(Counted.date("Thu, 31 Dec 2026 19:12:00 GMT")?.timeIntervalSince1970 == 1_798_744_320)
  }

  @Test func ids() {
    let id = UUID7.make(World.now)
    #expect(id.count == 36 && UUID(uuidString: id) != nil)
    #expect(UUID7.make(Moment(ms: World.now.ms + 1)) > id)
  }
}
