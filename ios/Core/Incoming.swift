import Foundation
import Wire

/// Files that were read, before anything of them is brought in. A thought gets an id made of where it came from and what
/// it says, so that the same file brings nothing the second time. Read as the web app reads them.
public struct Incoming: Sendable {
  public enum Format: String, Sendable {
    case feed, markdown, csv, dayone, notes
  }
  /// A file as it was chosen.
  public struct File: Sendable {
    public let name: String
    public let data: Data
    public let modified: Moment
    public init(name: String, data: Data, modified: Moment) {
      self.name = name
      self.data = data
      self.modified = modified
    }
  }
  /// Which column of a CSV is which.
  public struct Columns: Hashable, Sendable {
    public var date: Int
    public var text: Int
    public var place: Int?
    public var latitude: Int?
    public var longitude: Int?
    public init(
      date: Int, text: Int, place: Int? = nil, latitude: Int? = nil, longitude: Int? = nil
    ) {
      self.date = date
      self.text = text
      self.place = place
      self.latitude = latitude
      self.longitude = longitude
    }
  }

  public let format: Format
  public let count: Int
  /// The first and the last day, each where it was written.
  public let from: Day?
  public let to: Day?
  /// The first line of the first three.
  public let samples: [String]
  /// What could not be read, and why: twenty at most, of `unread`.
  public let problems: [String]
  public let unread: Int
  /// A CSV's first line.
  public let header: [String]?
  public let columns: Columns?
  /// It is text that could as well be one thought in each file.
  public let couldBeNotes: Bool
  public var isEmpty: Bool { count == 0 }

  struct One: Sendable {
    var id: String?
    var body: String
    var writtenAt: Moment
    var zone: String
    var place: String?
    var latitude: Double?
    var longitude: Double?
    /// Everything a Feed export says of it.
    var from: [String: JSON]?
  }
  struct Sheet: Sendable {
    let id: String
    let json: JSON
  }
  /// What was found, before it is counted.
  struct Found: Sendable {
    var format: Format
    var thoughts: [One] = []
    var drawings: [Sheet] = []
    var problems: [String] = []
  }
  let found: Found

  /// Reads them, off the main thread. `columns` and `asNotes` are what the owner said otherwise.
  @concurrent public static func read(
    _ files: [File], columns: Columns? = nil, asNotes: Bool = false,
    zone: String = TimeZone.current.identifier
  ) async -> Incoming {
    Incoming(files, columns: columns, asNotes: asNotes, zone: zone)
  }

  init(_ chosen: [File], columns given: Columns? = nil, asNotes: Bool = false, zone: String) {
    // A zip is its files: Feed's own export, or a folder of text.
    var files: [(name: String, text: String, modified: Moment)] = []
    var broken: [String] = []
    for file in chosen {
      if file.name.lowercased().hasSuffix(".zip") {
        do {
          for (name, data) in try Zip.read([UInt8](file.data)) where !name.hasPrefix("__MACOSX/") {
            files.append((name, Self.text(data), file.modified))
          }
        } catch { broken.append("\(file.name) is damaged, or no zip file.") }
      } else {
        files.append((file.name, Self.text(file.data), file.modified))
      }
    }
    func named(_ name: String) -> String? {
      files.first { $0.name == name || $0.name.hasSuffix("/" + name) }?.text
    }
    func first(_ ending: String) -> String? {
      files.first { $0.name.lowercased().hasSuffix(ending) }?.text
    }
    var found: Found
    var header: [String]?
    var columns: Columns?
    var isText = false
    if let own = named("thoughts.jsonl") ?? first(".jsonl") {
      found = Self.feed(own, named("sketches.jsonl") ?? "")
    } else if let csv = first(".csv") {
      let rows = Self.rows(csv)
      header = rows.first
      columns = given ?? header.flatMap(Self.guess)
      found = Self.csv(rows, columns, zone)
    } else if let json = first(".json") {
      found = Self.dayOne(json, zone)
    } else {
      isText = true
      found = Found(format: asNotes ? .notes : .markdown)
      let texts = files.filter { file in
        [".md", ".markdown", ".txt"].contains { file.name.lowercased().hasSuffix($0) }
      }.sorted { $0.name.utf16.lexicographicallyPrecedes($1.name.utf16) }
      for file in texts {
        let inName = Self.date(in: file.name)
        let day = inName ?? file.modified.wall(in: zone).day
        let more =
          asNotes
          ? Self.note(file.text, day, zone, inName == nil ? file.modified : nil)
          : Self.markdown(file.text, day, zone, file.modified)
        found.thoughts += more.thoughts
        found.problems += more.problems.map { texts.count > 1 ? "\(file.name): \($0)" : $0 }
      }
      if texts.isEmpty, broken.isEmpty {
        let name = chosen.first?.name ?? "This"
        found.problems.append(
          "\(name): Feed reads .zip, .json, .csv, .md and .txt, and this is none of them.")
      }
    }
    found.problems = broken + found.problems
    // What the server would refuse is said now, and left out.
    let fits = found.thoughts.filter { $0.body.utf16.count <= 20_000 }
    if fits.count < found.thoughts.count {
      found.problems.append(
        "\(found.thoughts.count - fits.count) are longer than 20,000 letters, and are left out.")
    }
    found.thoughts = fits

    self.found = found
    format = found.format
    count = fits.count
    let first = fits.min { $0.writtenAt < $1.writtenAt }
    let last = fits.max { $0.writtenAt < $1.writtenAt }
    from = first.map { $0.writtenAt.wall(in: $0.zone).day }
    to = last.map { $0.writtenAt.wall(in: $0.zone).day }
    samples = fits.prefix(3).map { one in
      let line = one.body.split(separator: "\n", omittingEmptySubsequences: false).first ?? ""
      guard line.utf16.count > 80 else { return String(line) }
      let cut = line.prefix(79)
      let end = cut.lastIndex(where: \.isWhitespace) ?? cut.endIndex
      return cut[..<end].trimmingCharacters(in: .whitespaces) + "…"
    }
    unread = found.problems.count
    problems = Array(found.problems.prefix(20))
    self.header = header
    self.columns = columns
    couldBeNotes = isText
  }

  private static func text(_ bytes: some Collection<UInt8>) -> String {
    let text = String(decoding: bytes, as: UTF8.self)
    return text.unicodeScalars.first == "\u{FEFF}" ? String(text.unicodeScalars.dropFirst()) : text
  }
  private static func date(in name: String) -> Day? {
    guard let found = name.firstMatch(of: /(\d{4})-(\d{2})-(\d{2})/) else { return nil }
    return Day(String(found.0))
  }

  // MARK: Feed's own

  static func feed(_ thoughts: String, _ drawings: String) -> Found {
    var out = Found(format: .feed)
    for (n, line) in lines(thoughts) {
      guard let row = JSON(parsing: Data(line.utf8))?.object, let id = row["id"]?.text,
        let at = row["written_at"]?.text.flatMap(Moment.init), let zone = row["tz"]?.text
      else {
        out.problems.append("Line \(n + 1) of thoughts.jsonl could not be read.")
        continue
      }
      out.thoughts.append(
        One(
          id: id, body: row["body"]?.text ?? "", writtenAt: at, zone: zone,
          place: row["place"]?.text, latitude: row["lat"]?.number, longitude: row["lng"]?.number,
          from: row))
    }
    for (n, line) in lines(drawings) {
      guard let row = JSON(parsing: Data(line.utf8)), let id = row["id"]?.text,
        row["data"]?.text != nil
      else {
        out.problems.append("Line \(n + 1) of sketches.jsonl could not be read.")
        continue
      }
      out.drawings.append(Sheet(id: id, json: row))
    }
    return out
  }
  private static func lines(_ text: String) -> [(Int, Substring)] {
    text.split(omittingEmptySubsequences: false) { $0 == "\n" || $0 == "\r\n" }.enumerated()
      .filter { !$0.element.allSatisfy(\.isWhitespace) }.map { ($0.offset, $0.element) }
  }

  // MARK: Markdown and plain text

  /// `9:41 pm`, `21:41`, `9.41`, `9pm`: in minutes after midnight.
  static func time(_ text: some StringProtocol) -> Int? {
    let text = text.trimmingCharacters(in: .whitespaces).lowercased()
    guard let found = text.wholeMatch(of: /(\d{1,2})(?:[:.](\d{2}))?\s*([ap])?\.?m?\.?/),
      var hour = Int(found.1), let minute = found.2.map({ Int($0) }) ?? 0
    else { return nil }
    if found.3 == "p", hour < 12 { hour += 12 }
    if found.3 == "a", hour == 12 { hour = 0 }
    return hour < 24 && minute < 60 ? hour * 60 + minute : nil
  }
  /// `2019-3-14`, as a heading may say it.
  private static func loose(_ text: some StringProtocol) -> Day? {
    let parts = text.split(separator: "-", omittingEmptySubsequences: false)
    guard parts.count == 3, parts[0].count == 4, (1...2).contains(parts[1].count),
      (1...2).contains(parts[2].count),
      parts.allSatisfy({ $0.utf8.allSatisfy { (0x30...0x39).contains($0) } }),
      let year = Int(parts[0]), let month = Int(parts[1]), let day = Int(parts[2]),
      (1...12).contains(month), (1...Day.days(in: month, of: year)).contains(day)
    else { return nil }
    return Day(year: year, month: month, day: day)
  }

  /// A heading that is a date begins a day, one that is a time a thought at that time, and the paragraphs under them are
  /// thoughts. `date:` in front matter names the day of a file that has no date heading. Paragraphs without a time get
  /// noon and the minutes after it; on the day the file was changed never later than that.
  static func markdown(_ text: String, _ fileDay: Day, _ zone: String, _ modified: Moment?) -> Found
  {
    var out = Found(format: .markdown)
    var lines = text.replacingOccurrences(of: "\r\n", with: "\n")
      .replacingOccurrences(of: "\r", with: "\n")
      .split(separator: "\n", omittingEmptySubsequences: false)[...]
    var day = fileDay
    if lines.first == "---", let end = lines.dropFirst().firstIndex(of: "---") {
      for line in lines[1..<end] {
        if let found = line.prefixMatch(of: /date:\s*["']?(\d{4}-\d{1,2}-\d{1,2})/) {
          if let named = loose(found.1) { day = named }
          break
        }
      }
      lines = lines[(end + 1)...]
    }
    var time: Int?
    var untimed = 0
    var today: [Int] = []
    var paragraph: [Substring] = []
    func flush() {
      let words = paragraph.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
      paragraph = []
      guard !words.isEmpty else { return }
      let minutes = time ?? 12 * 60 + untimed % 60
      if time == nil { untimed += 1 }
      if time == nil, let modified, day == modified.wall(in: zone).day {
        today.append(out.thoughts.count)
      }
      out.thoughts.append(
        One(body: words, writtenAt: Moment(day: day, minutes: minutes, in: zone), zone: zone))
      // A time heads one thought; what follows it under the same heading comes a minute later.
      if let was = time { time = was / 60 * 60 + min(59, was % 60 + 1) }
    }
    for line in lines {
      if let title = heading(line) {
        flush()
        if let named = loose(title) {
          (day, time, untimed) = (named, nil, 0)
        } else if let at = Self.time(title) {
          time = at
        } else {
          // Any other heading is words: it begins a thought of its own.
          paragraph.append(title)
        }
      } else if line.allSatisfy(\.isWhitespace) {
        flush()
      } else {
        paragraph.append(line)
      }
    }
    flush()
    if let modified, let last = today.last {
      let late = out.thoughts[last].writtenAt.ms - modified.ms
      if late > 0 {
        for at in today {
          out.thoughts[at].writtenAt = Moment(ms: out.thoughts[at].writtenAt.ms - late)
        }
      }
    }
    return out
  }
  private static func heading(_ line: Substring) -> Substring? {
    let signs = line.prefix { $0 == "#" }.count
    guard (1...6).contains(signs), line.dropFirst(signs).first?.isWhitespace == true else {
      return nil
    }
    var title = line.dropFirst(signs).drop(while: \.isWhitespace)
    while title.last == "#" { title.removeLast() }
    while title.last?.isWhitespace == true { title.removeLast() }
    return title
  }

  /// One note is one thought.
  static func note(_ text: String, _ day: Day, _ zone: String, _ modified: Moment?) -> Found {
    var out = Found(format: .notes)
    let words = text.replacingOccurrences(of: "\r\n", with: "\n")
      .replacingOccurrences(of: "\r", with: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
    if words.isEmpty {
      out.problems.append("The note is empty.")
    } else {
      out.thoughts.append(
        One(
          body: words, writtenAt: modified ?? Moment(day: day, minutes: 720, in: zone), zone: zone))
    }
    return out
  }

  // MARK: CSV

  /// Quoted fields may hold commas, line breaks and doubled quotes.
  static func rows(_ text: String) -> [[String]] {
    let all = Array(
      text.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
        .utf8)
    var rows: [[String]] = []
    var row: [String] = []
    var field: [UInt8] = []
    var isQuoted = false
    func cell() {
      row.append(String(decoding: field, as: UTF8.self))
      field = []
    }
    func end() {
      cell()
      if row.contains(where: { !$0.allSatisfy(\.isWhitespace) }) { rows.append(row) }
      row = []
    }
    var at = 0
    while at < all.count {
      let c = all[at]
      if isQuoted {
        if c == 0x22, at + 1 < all.count, all[at + 1] == 0x22 {
          field.append(c)
          at += 1
        } else if c == 0x22 {
          isQuoted = false
        } else {
          field.append(c)
        }
      } else if c == 0x22, field.isEmpty {
        isQuoted = true
      } else if c == 0x2C {
        cell()
      } else if c == 0x0A {
        end()
      } else {
        field.append(c)
      }
      at += 1
    }
    if !field.isEmpty || !row.isEmpty { end() }
    return rows
  }

  static func guess(_ header: [String]) -> Columns? {
    func find(_ names: String...) -> Int? {
      header.firstIndex { names.contains($0.trimmingCharacters(in: .whitespaces).lowercased()) }
    }
    guard let date = find("date", "datetime", "time", "when", "written_at", "created", "timestamp"),
      let text = find("text", "body", "thought", "entry", "note", "content")
    else { return nil }
    return Columns(
      date: date, text: text, place: find("place", "location", "where"),
      latitude: find("lat", "latitude"), longitude: find("lng", "lon", "long", "longitude"))
  }

  /// A date as files write them, with or without a time and a zone. Without one it is what the clock showed in `zone`.
  static func moment(_ text: String, _ zone: String) -> Moment? {
    let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard
      let found = text.wholeMatch(
        of:
          /(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?\s*(Z|[+-]\d{2}:?\d{2})?/
      ), let day = loose("\(found.1)-\(found.2)-\(found.3)")
    else { return nil }
    let minutes = (found.4.flatMap { Int($0) } ?? 12) * 60 + (found.5.flatMap { Int($0) } ?? 0)
    guard minutes < 24 * 60 else { return nil }
    guard let offset = found.7 else { return Moment(day: day, minutes: minutes, in: zone) }
    if found.4 == nil { return Moment(day.text + "T00:00:00" + offset) }
    return Moment(text.replacingOccurrences(of: " ", with: "T"))
  }

  static func csv(_ rows: [[String]], _ columns: Columns?, _ zone: String) -> Found {
    var out = Found(format: .csv)
    guard let columns, rows.count > 0 else {
      out.problems.append("The file needs a column for the date and a column for the text.")
      return out
    }
    for (n, row) in rows.dropFirst().enumerated() {
      func cell(_ at: Int?) -> String? {
        guard let at, row.indices.contains(at) else { return nil }
        let text = row[at].trimmingCharacters(in: .whitespacesAndNewlines)
        return text.isEmpty ? nil : text
      }
      guard let when = cell(columns.date).flatMap({ moment($0, zone) }) else {
        out.problems.append("Row \(n + 2) has no date that can be read.")
        continue
      }
      guard let words = cell(columns.text) else {
        out.problems.append("Row \(n + 2) has no text.")
        continue
      }
      out.thoughts.append(
        One(
          body: words, writtenAt: when, zone: zone, place: cell(columns.place),
          latitude: cell(columns.latitude).flatMap(Double.init),
          longitude: cell(columns.longitude).flatMap(Double.init)))
    }
    return out
  }

  // MARK: Day One

  static func dayOne(_ text: String, _ zone: String) -> Found {
    var out = Found(format: .dayone)
    guard let json = JSON(parsing: Data(text.utf8)), json.object != nil else {
      out.problems.append("The file is not Day One’s JSON.")
      return out
    }
    for (n, entry) in (json["entries"]?.list ?? []).enumerated() {
      guard let when = entry["creationDate"]?.text.flatMap(Moment.init) else {
        out.problems.append("Entry \(n + 1) has no date.")
        continue
      }
      // Its Markdown's punctuation is escaped; the words are wanted as they were written.
      var words = ""
      var after = false
      for letter in entry["text"]?.text ?? "" {
        if after {
          if !".!()-[]#*_`>+".contains(letter) { words.append("\\") }
          after = false
          if letter == "\\" {
            after = true
            continue
          }
        } else if letter == "\\" {
          after = true
          continue
        }
        words.append(letter)
      }
      if after { words.append("\\") }
      words = words.trimmingCharacters(in: .whitespacesAndNewlines)
      guard !words.isEmpty else {
        out.problems.append("Entry \(n + 1) has no text.")
        continue
      }
      let spot = entry["location"]
      var names: [String] = []
      for name in [spot?["placeName"]?.text, spot?["localityName"]?.text] {
        if let name, !name.isEmpty, !names.contains(name) { names.append(name) }
      }
      let named = entry["timeZone"]?.text?.replacingOccurrences(of: "\\/", with: "/") ?? ""
      out.thoughts.append(
        One(
          body: words, writtenAt: when, zone: named.isEmpty ? zone : named,
          place: names.isEmpty ? nil : names.joined(separator: ", "),
          latitude: spot?["latitude"]?.number, longitude: spot?["longitude"]?.number))
    }
    return out
  }

  // MARK: Ready to be sent

  /// Made from the kind of file, its moment and its words. A UUID in shape; its version is 8 ("made by the app").
  static func id(_ format: Format, _ thought: One) -> String {
    var bytes = Array(
      SHA256.of("feed import\n\(format.rawValue)\n\(thought.writtenAt.ms)\n\(thought.body)")
        .prefix(16))
    bytes[6] = bytes[6] & 0x0F | 0x80
    bytes[8] = bytes[8] & 0x3F | 0x80
    return UUID7.text(bytes)
  }

  /// In parts the server takes, each as an export of Feed, which has an id for every thought: a thought comes before
  /// those that answer it.
  func parts(most: Int = 500, bytes: Int = 4_000_000) -> [(
    count: Int, text: String, drawings: String
  )] {
    let all = found.thoughts.map { one in
      var it = one
      it.id = one.id ?? Self.id(format, one)
      return it
    }.sorted { $0.writtenAt < $1.writtenAt }
    let sheets = Dictionary(found.drawings.map { ($0.id, $0.json) }, uniquingKeysWith: { $1 })
    var out: [(count: Int, text: String, drawings: String)] = []
    var part = (count: 0, text: "", drawings: "")
    for one in all {
      var line: [String: JSON] = one.from ?? ["source": .text("import:\(format.rawValue)")]
      line["id"] = .maybe(one.id)
      line["body"] = .text(one.body)
      line["written_at"] = .text(one.writtenAt.text)
      line["tz"] = .text(one.zone)
      line["place"] = .maybe(one.place)
      line["lat"] = .maybe(one.latitude)
      line["lng"] = .maybe(one.longitude)
      let text = String(decoding: JSON.object(line).data, as: UTF8.self) + "\n"
      var drawing = ""
      if let id = one.from?["sketch_id"]?.text, let sheet = sheets[id] {
        drawing = String(decoding: sheet.data, as: UTF8.self) + "\n"
      }
      let size = part.text.utf8.count + part.drawings.utf8.count
      if part.count == most || part.count > 0 && size + text.utf8.count + drawing.utf8.count > bytes
      {
        out.append(part)
        part = (0, "", "")
      }
      part.count += 1
      part.text += text
      part.drawings += drawing
    }
    if part.count > 0 { out.append(part) }
    return out
  }
}

extension Journal {
  public struct BroughtIn: Hashable, Sendable {
    public var added = 0
    public var already = 0
    public var problems: [String] = []
  }
  /// Brings them in through the server, part by part. One that failed half way can be asked again: what is there already
  /// is not added twice.
  public func bringIn(
    _ incoming: Incoming, progress: @MainActor (_ done: Int, _ of: Int) -> Void = { _, _ in }
  ) async throws(Trouble) -> BroughtIn {
    guard let asks else { throw .signedOut }
    let parts = await Task.detached { incoming.parts() }.value
    var out = BroughtIn()
    var done = 0
    progress(0, incoming.count)
    for part in parts {
      let some = try await asks.bringIn(part.text, drawings: part.drawings)
      out.added += some.added
      out.already += some.already
      out.problems += some.problems
      done += part.count
      progress(done, incoming.count)
    }
    _ = await tryNow()
    return out
  }
}

extension Server {
  func bringIn(_ text: String, drawings: String) async throws(Trouble) -> Journal.BroughtIn {
    var body: [String: JSON] = [
      "format": "feed", "text": .text(text), "tz": .text(TimeZone.current.identifier),
    ]
    if !drawings.isEmpty { body["sketches"] = .text(drawings) }
    let answer = try await connection.act("POST", "import", body: JSON.object(body).data)
    guard let json = JSON(parsing: answer), let added = json["added"]?.int,
      let already = json["already"]?.int
    else { throw .notUnderstood }
    return .init(
      added: Int(added), already: Int(already),
      problems: json["problems"]?.list?.compactMap(\.text) ?? [])
  }
}
