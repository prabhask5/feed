import Core
import SwiftUI
import UniformTypeIdentifiers
import Wire

/// Everything out as one zip, and files in as thoughts. Both are done away from the page, which says how far they are.
struct ArchiveScreen: View {
  @Environment(Desk.self) private var desk
  @State private var busy: Busy?
  @State private var progress: (done: Int, of: Int)?
  @State private var saidOut = ""
  @State private var saidIn = ""
  @State private var file: Exported?
  @State private var chooses = false
  @State private var files: [Incoming.File] = []
  @State private var incoming: Incoming?
  @State private var columns: Incoming.Columns?
  @State private var isNotes = false
  @State private var showsProblems = false
  @State private var shakes = 0
  @State private var work: Task<Void, Never>?
  private enum Busy { case export, read, bring }

  private static let kinds: [UTType] =
    [.zip, .json, .commaSeparatedText, .plainText, .text]
    + ["jsonl", "md", "markdown"].compactMap { UTType(filenameExtension: $0) }

  var body: some View {
    Page(printed: true) {
      Title("Bring in and take out")
      Says(
        "One zip of plain files that read without Feed: every thought, with its place and its versions."
      )
      takeOut
      Heading("Bring in")
      if let incoming {
        preview(incoming).transition(.opacity)
      } else {
        Says(
          "An export of Feed, Markdown, plain text, CSV or Day One. You see what is in it first, and the same file twice adds nothing."
        )
        Key("Choose a file", waits: busy == .read) { chooses = true }
          .disabled(busy == .export).shakes(shakes)
        Note(busy == .read ? "Reading it" : saidIn).frame(minHeight: 42, alignment: .topLeading)
      }
    }
    .fileImporter(
      isPresented: $chooses, allowedContentTypes: Self.kinds, allowsMultipleSelection: true
    ) { picked in
      if case .success(let urls) = picked, !urls.isEmpty { open(urls) }
    }
    .onDisappear {
      work?.cancel()
      // (Plain text: it does not stay once it was given on, or not wanted.)
      Journal.forgetExports()
    }
    #if STEPS
      .task {
        guard let shows = desk.shows else { return }
        files = [Invented.file(isGood: shows == "file")]
        await read()
      }
    #endif
  }

  // MARK: Out

  @ViewBuilder private var takeOut: some View {
    if let file, busy != .export {
      // (The file takes the place of the key that made it.)
      ShareLink(item: file.file) { SaveLabel(title: "Save \(file.file.lastPathComponent)") }
        .buttonStyle(Gives())
    } else {
      Key("Export everything", waits: busy == .export) { export() }.disabled(
        busy != nil && busy != .export)
    }
    Note(
      busy == .export
        ? progress.map { "Writing \(Words.figures($0.done)) of \(Words.figures($0.of))" }
          ?? "Working on it"
        : saidOut
    )
    .monospacedDigit()
    .frame(minHeight: 42, alignment: .topLeading)
  }

  private struct SaveLabel: View {
    let title: String
    @Environment(\.paper) private var paper
    var body: some View {
      Text(title).font(Face.ui(17, .bold)).foregroundStyle(paper.on.color)
        .lineLimit(2).multilineTextAlignment(.center)
        .padding(.horizontal, 16)
        .frame(maxWidth: .infinity, minHeight: 54)
        .glassy(paper.spot.color, in: .rect(cornerRadius: 27))
    }
  }

  private func export() {
    guard busy == nil else { return }
    busy = .export
    progress = nil
    saidOut = ""
    work = Task {
      do {
        let made = try await desk.journal.export { progress = ($0, $1) }
        file = made
        saidOut = Self.said(made)
        Haptics.shared.play(.success)
      } catch is Trouble {
        saidOut = "Your server cannot be reached."
        Haptics.shared.play(.error)
      } catch {
        if !Task.isCancelled {
          saidOut = "The file could not be written. There may be no room left."
        }
      }
      busy = nil
      progress = nil
    }
  }
  private static func said(_ made: Exported) -> String {
    var text =
      made.thoughts == 1 && made.drawings == 0
      ? "One thought is in the file." : "\(count(made.thoughts, "thought")) are in the file."
    if made.drawings > 0 {
      text =
        "\(count(made.thoughts, "thought")) and \(count(made.drawings, "old drawing")) are in the file."
    }
    if made.missing > 0 { text += " \(count(made.missing, "drawing")) could not be fetched." }
    return text
  }
  private static func count(_ many: Int, _ what: String) -> String {
    "\(Words.figures(many)) \(what)\(many == 1 ? "" : "s")"
  }

  // MARK: In

  private func open(_ urls: [URL]) {
    guard busy == nil else { return }
    busy = .read
    saidIn = ""
    file = nil
    saidOut = ""
    work = Task {
      let found = await Self.load(urls)
      guard !found.isEmpty else {
        busy = nil
        saidIn = "The file could not be opened."
        shakes += 1
        return Haptics.shared.play(.error)
      }
      files = found
      isNotes = false
      columns = nil
      await read()
    }
  }
  /// Files of other apps are lent: they are read at once, and given back.
  @concurrent private static func load(_ urls: [URL]) async -> [Incoming.File] {
    urls.compactMap { url in
      let isLent = url.startAccessingSecurityScopedResource()
      defer { if isLent { url.stopAccessingSecurityScopedResource() } }
      guard let data = try? Data(contentsOf: url) else { return nil }
      let changed = try? url.resourceValues(forKeys: [.contentModificationDateKey])
      return Incoming.File(
        name: url.lastPathComponent, data: data,
        modified: Moment(changed?.contentModificationDate ?? Date()))
    }
  }
  private func read() async {
    busy = .read
    let found = await Incoming.read(
      files, columns: columns, asNotes: isNotes, zone: TimeZone.current.identifier)
    withAnimation(Springs.room) {
      incoming = found
      columns = found.columns
      showsProblems = found.isEmpty
    }
    busy = nil
  }
  private func again() {
    guard busy == nil else { return }
    work = Task { await read() }
  }
  private func leave() {
    withAnimation(Springs.room) { incoming = nil }
    files = []
    columns = nil
    isNotes = false
  }

  @ViewBuilder private func preview(_ it: Incoming) -> some View {
    Says(it.isEmpty ? "Nothing in it can be brought in." : Self.says(it))
    ForEach(Array(it.samples.enumerated()), id: \.offset) { _, sample in
      Sample(text: sample)
    }
    Plate {
      if let header = it.header, let columns {
        column("Which column is the date?", header, columns.date, needed: true) {
          $0.date = $1 ?? 0
        }
        column("Which column is the text?", header, columns.text, needed: true) {
          $0.text = $1 ?? 0
        }
        column("Which column is the place?", header, columns.place) { $0.place = $1 }
        column("Which column is latitude?", header, columns.latitude) { $0.latitude = $1 }
        column("Which column is longitude?", header, columns.longitude) { $0.longitude = $1 }
      }
      if it.couldBeNotes, !it.isEmpty {
        RowSwitch("One thought in each file", "For a folder of notes", isOn: isNotes) {
          isNotes = $0
          again()
        }
      }
      if it.unread > 0 {
        RowKey(
          "\(Self.count(it.unread, "thing")) could not be read",
          sign: showsProblems ? .down : .right
        ) { withAnimation(Springs.room) { showsProblems.toggle() } }
      }
    }
    .disabled(busy != nil)
    .opacity(it.header == nil && !(it.couldBeNotes && !it.isEmpty) && it.unread == 0 ? 0 : 1)
    if showsProblems {
      ForEach(Array(it.problems.enumerated()), id: \.offset) { _, problem in Note(problem) }
    }
    Note(
      busy == .bring
        ? progress.map { "Bringing in \(Words.figures($0.done)) of \(Words.figures($0.of))" }
          ?? "Working on it"
        : busy == .read ? "Reading it" : saidIn
    )
    .monospacedDigit()
    .frame(minHeight: 36, alignment: .topLeading)
    TwoKeys {
      if it.isEmpty {
        Key("Choose another") { chooses = true }
      } else {
        Key("Bring them in", .main, waits: busy == .bring) { bring(it) }
      }
      Key("Leave it") { leave() }
    }
    .disabled(busy == .read)
    .shakes(shakes)
  }

  private func column(
    _ name: String, _ header: [String], _ chosen: Int?, needed: Bool = false,
    _ set: @escaping (inout Incoming.Columns, Int?) -> Void
  ) -> some View {
    var choices: [(Int, String)] = needed ? [] : [(-1, "None")]
    choices += header.enumerated().map { ($0, $1.isEmpty ? "Column \($0 + 1)" : $1) }
    return RowChoice(name, nil, choices, chosen: chosen ?? -1) { at in
      guard var new = columns else { return }
      set(&new, at < 0 ? nil : at)
      columns = new
      again()
    }
  }

  private func bring(_ it: Incoming) {
    guard busy == nil else { return }
    busy = .bring
    progress = nil
    saidIn = ""
    // (It goes on when the page is left: what was begun is brought in whole.)
    Task {
      do {
        let here = try await desk.journal.bringIn(it) { progress = ($0, $1) }
        Haptics.shared.play(.success)
        saidIn = Self.said(here)
        leave()
      } catch {
        saidIn =
          switch error as? Trouble {
          case .refused(let no)?: no.message
          case .noSignal?: "No signal. Nothing more was brought in. Try it again when there is."
          default:
            "Your server cannot be reached. What came through is there, and the same file again adds only the rest."
          }
        shakes += 1
        Haptics.shared.play(.error)
      }
      busy = nil
      progress = nil
    }
  }
  private static func said(_ here: Journal.BroughtIn) -> String {
    let already =
      "\(Words.figures(here.already)) \(here.already == 1 ? "was" : "were") here already."
    if here.added == 0, here.already > 0 { return "Nothing new: \(already)" }
    return "\(count(here.added, "thought")) brought in\(here.already > 0 ? "; \(already)" : ".")"
  }

  /// "412 thoughts, from 3 March 2019 to 28 June 2021, read as CSV."
  private static func says(_ it: Incoming) -> String {
    let day = { (day: Day) in "\(Words.shortDate(day)) \(day.year)" }
    var when = ""
    if let from = it.from, let to = it.to {
      when = from == to ? ", on \(day(from))" : ", from \(day(from)) to \(day(to))"
    }
    let kind =
      switch it.format {
      case .feed: "an export of Feed"
      case .markdown: "Markdown or plain text"
      case .csv: "CSV"
      case .dayone: "Day One"
      case .notes: "notes, one thought each"
      }
    return "\(count(it.count, "thought"))\(when), read as \(kind)."
  }
}

private struct Sample: View {
  let text: String
  @Environment(\.paper) private var paper
  var body: some View {
    VStack(spacing: 10) {
      paper.line.color.frame(height: 1)
      StoryText(text, 18, leading: 1.34).lineLimit(4)
    }
    .padding(.bottom, 12)
  }
}
