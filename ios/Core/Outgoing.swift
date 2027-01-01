import Foundation
import Wire

/// What is on the phone as one zip of plain files, which read without Feed: the same files as the web app writes.
public struct Exported: Sendable {
  public let file: URL
  public let thoughts: Int
  public let drawings: Int
  /// Drawings that are only on the server, and could not be fetched.
  public let missing: Int
}

struct Outgoing: Sendable {
  /// As they stand on the shelf: some things are in them that no page shows.
  let rows: [String: Row]
  let places: [String: String]
  let cards: [String: Row]

  static let format = 1

  /// One of them as its line of `thoughts.jsonl`, in the order the web app has it.
  func line(_ id: String, _ row: Row) -> String {
    let body = row["b"]?.text ?? ""
    func moment(_ key: String) -> JSON { .maybe((row[key] ?? row["w"])?.moment?.text) }
    let card = row["q"]?.text.flatMap { cards[$0] }
    var weather = JSON.null
    if row["k"] != nil || row["t"] != nil {
      weather = ["kind": row["k"] ?? .null, "temp_c": row["t"] ?? .null]
    }
    let fields: [(String, JSON)] = [
      ("format", .int(Int64(Self.format))), ("id", .text(id)), ("body", .text(body)),
      ("written_at", moment("w")), ("tz", row["z"] ?? .null),
      ("local_date", .text(Day(number: Int(row["d"]?.int ?? 0)).text)), ("lat", row["la"] ?? .null),
      ("lng", row["ln"] ?? .null), ("accuracy_m", row["ac"] ?? .null),
      ("place_id", row["p"] ?? .null), ("place", .maybe(row["p"]?.text.flatMap { places[$0] })),
      ("weather", weather), ("reply_to", row["R"] ?? .null), ("prompt_id", row["q"] ?? .null),
      ("prompt", card?["text"] ?? .null), ("prompt_builtin", card?["builtin"] ?? false),
      ("sketch_id", row["s"] ?? .null), ("pinned", row["P"] ?? false),
      ("source", row["f"] ?? "app"), ("revision", row["r"] ?? 1),
      ("tags", .list(Tags.of(body).map(JSON.text))), ("created_at", moment("C")),
      ("updated_at", moment("u")),
    ]
    return "{"
      + fields.map {
        "\"\($0.0)\":" + String(decoding: $0.1.data, as: UTF8.self)
      }.joined(separator: ",") + "}\n"
  }

  /// A day as a page of Markdown, in the order they were written.
  func page(_ day: Day, _ thoughts: [(id: String, row: Row)]) -> String {
    let parts = day.parts
    var lines = ["# \(parts.day) \(Words.months[parts.month - 1]) \(parts.year)", ""]
    for (_, row) in thoughts {
      let minutes = row["w"]?.moment?.wall(in: row["z"]?.text ?? "UTC").minutes ?? 0
      let place = row["p"]?.text.flatMap { places[$0] }
      lines += [
        "## \(Day.padded(minutes / 60, 2)):\(Day.padded(minutes % 60, 2))"
          + (place.map { " · \($0)" } ?? ""), "",
      ]
      if let card = row["q"]?.text.flatMap({ cards[$0]?["text"]?.text }) {
        lines += ["> \(card)", ""]
      }
      if let body = row["b"]?.text, !body.isEmpty { lines += [body, ""] }
      if let id = row["s"]?.text { lines += ["![a sketch](../../sketches/\(id).svg)", ""] }
    }
    var text = lines.joined(separator: "\n")
    while text.last?.isWhitespace == true { text.removeLast() }
    return text + "\n"
  }

  struct Sheet: Sendable {
    let json: Data
    let svg: Data?
  }

  /// `drawing` gives one that an earlier Feed made, or nil where it can't be had.
  @concurrent func write(
    to file: URL, made: Moment = .now(), versions: URL,
    progress: @Sendable (Int, Int) async -> Void,
    drawing: @Sendable (String) async -> Sheet?
  ) async throws -> Exported {
    let live = rows.filter { $0.value["x"]?.int == nil }
    let order = live.map { (id: $0.key, row: $0.value) }.sorted {
      ($0.row["d"]?.int ?? 0, $0.row["w"]?.int ?? 0, $0.id)
        < ($1.row["d"]?.int ?? 0, $1.row["w"]?.int ?? 0, $1.id)
    }
    let beside = file.appendingPathExtension("part")
    defer { try? FileManager.default.removeItem(at: beside) }
    var zip = try Zip.Writer(to: beside, at: made)
    var lines = Data()
    var days: [(Day, [(id: String, row: Row)])] = []
    for (n, one) in order.enumerated() {
      try Task.checkCancellation()
      lines.append(contentsOf: line(one.id, one.row).utf8)
      let day = Day(number: Int(one.row["d"]?.int ?? 0))
      if days.last?.0 == day {
        days[days.count - 1].1.append(one)
      } else {
        days.append((day, [one]))
      }
      if n % 500 == 499 { await progress(n + 1, order.count) }
    }
    var sheets = Data()
    var (drawn, missing) = (0, 0)
    var pictures: [(String, Data)] = []
    for id in Set(order.compactMap { $0.row["s"]?.text }).sorted() {
      try Task.checkCancellation()
      guard let sheet = await drawing(id) else {
        missing += 1
        continue
      }
      drawn += 1
      sheets.append(sheet.json + Data("\n".utf8))
      if let svg = sheet.svg { pictures.append(("sketches/\(id).svg", svg)) }
    }
    var old = Data()
    for one in order where (one.row["r"]?.int ?? 1) > 1 {
      let kept = versions.appendingPathComponent("\(Address.part(one.id)).json")
      guard let data = try? Data(contentsOf: kept),
        let all = try? JSONDecoder().decode([Version].self, from: data)
      else { continue }
      for it in all {
        let json: JSON = [
          "thought_id": .text(one.id), "revision": .int(Int64(it.revision)), "body": .text(it.body),
          "written_at": .text(it.writtenAt.text), "replaced_at": .text(it.until.text),
        ]
        old.append(json.data + Data("\n".utf8))
      }
    }
    var readme = Self.readme(order.count, drawn, made)
    if missing > 0 {
      readme +=
        "\n\(missing) sketches are not here: this iPhone had not fetched their strokes, and the server could not be asked.\n"
    }
    try zip.add("README.txt", Data(readme.utf8))
    try zip.add("thoughts.jsonl", lines)
    try zip.add("revisions.jsonl", old)
    try zip.add("sketches.jsonl", sheets)
    for (name, data) in pictures { try zip.add(name, data) }
    for (day, some) in days {
      try zip.add(
        "thoughts/\(Day.padded(day.year, 4))/\(day.text).md", Data(page(day, some).utf8))
    }
    try zip.end()
    try? FileManager.default.removeItem(at: file)
    try FileManager.default.moveItem(at: beside, to: file)
    await progress(order.count, order.count)
    return Exported(file: file, thoughts: order.count, drawings: drawn, missing: missing)
  }

  private static func readme(_ count: Int, _ drawings: Int, _ made: Moment) -> String {
    """
    Feed: an export of a journal
    ============================

    Made \(made.wall(in: "UTC").day.text). Format \(format). \(count) thoughts, \(drawings) sketches.

    Everything here is plain text, and none of it needs Feed to be read.

    thoughts.jsonl
        One thought on each line, as JSON, day by day in the order they were written (a thought
        is on the day it was where it was written). Thoughts in the trash are not here. Every field Feed
        keeps: id, body, written_at (the moment, in UTC), tz (the time zone it was written in),
        local_date (its date there), lat and lng, place (its name) and place_id, weather,
        reply_to (the id of the thought it answers), prompt (the card it was written under),
        sketch_id, pinned, source, revision, tags, created_at, updated_at.
        This file, with sketches.jsonl, is what Feed imports to get the same journal back.

    revisions.jsonl
        The earlier versions of thoughts that were edited, where this device had them.

    sketches.jsonl
        One sketch on each line: its id, the shape of its sheet, and its strokes as Feed keeps
        them.

    sketches/<id>.svg
        Each sketch as a drawing, on its paper, that any browser or drawing program opens.

    thoughts/<year>/<yyyy-mm-dd>.md
        A page of Markdown for each day: a heading for each thought with its time on the clock
        where it was written and its place, then its words.

    """
  }
}

extension Journal {
  private static var exports: URL {
    FileManager.default.temporaryDirectory.appendingPathComponent("export")
  }
  /// The files are plain text: none stays once it was given on, or after the phone was emptied.
  public static func forgetExports() { try? FileManager.default.removeItem(at: exports) }

  /// Everything as one zip, `feed-2026-12-31.zip`, from what is on the phone; from the server while the first sync is not
  /// over. The file is in the temporary folder: it is whoever asks that gives it on.
  public func export(
    progress: @escaping @MainActor @Sendable (_ done: Int, _ of: Int) -> Void = { _, _ in }
  ) async throws -> Exported {
    let folder = Self.exports
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let file = folder.appendingPathComponent("feed-\(Day.today().text).zip")
    if !isWhole, let asks {
      guard let (data, _) = try await asks.connection.read("export", etag: nil) else {
        throw Trouble.notUnderstood
      }
      try data.write(to: file, options: .atomic)
      return Exported(file: file, thoughts: try await asks.total(), drawings: 0, missing: 0)
    }
    let out = await outgoing()
    let connection = asks?.connection
    return try await out.write(
      to: file, versions: versionsFolder, progress: { done, all in await progress(done, all) },
      drawing: { id in
        let path = "sketches/\(Address.part(id))"
        guard let connection, let json = try? await connection.read(path, etag: nil) else {
          return nil
        }
        return .init(
          json: json.body, svg: try? await connection.read(path, ["format": "svg"], etag: nil)?.body
        )
      })
  }
}
