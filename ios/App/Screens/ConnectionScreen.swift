import Core
import Standards
import SwiftUI
import UIKit
import Wire

/// What goes between this iPhone and its Feed: looked at once a second, and only while it is seen.
struct ConnectionScreen: View {
  @Environment(Desk.self) private var desk
  @State private var told: Database?
  /// The server was asked, and did not say.
  @State private var isAway = false
  @State private var devices: Int?
  @State private var checks: [Check] = []
  @State private var said = ""
  @State private var busy: Busy?
  @State private var sql: String?
  @State private var shakes = 0
  @State private var room: Int?
  private enum Busy { case test, tables }

  var body: some View {
    TimelineView(.periodic(from: .now, by: 1)) { now in
      let wire = desk.journal.ledger
      Page(printed: true) {
        head(wire, now.date)
        here
        there(wire)
        deeds(wire)
      }
    }
    .task(id: desk.journal.isReached) { await read() }
    .task { room = await desk.journal.room() }
    #if STEPS
      .task {
        if desk.shows == "test" { test() }
        if desk.shows == "sql" { update() }
      }
    #endif
  }

  @ViewBuilder private func head(_ wire: Ledger, _ now: Date) -> some View {
    Title("Connection")
    Says("\(state(wire)) This is what goes between this phone and your Feed.")
    HStack {
      Text("This iPhone")
      Spacer(minLength: 12)
      Text(desk.journal.account?.address.name ?? "").lineLimit(1).truncationMode(.middle)
    }
    .font(Face.ui(15)).padding(.top, 4).padding(.bottom, 6)
    InkRule(off: !desk.journal.isReached, sent: wire.requests)
    Dials(wire: wire, now: now, told: told, isAway: isAway)
    Heading("How long it takes")
    Times(crossings: wire.crossings)
    Note(times(wire))
    Tally(wire: wire)
    Heading("The tape")
    Tape(crossings: wire.crossings)
  }

  @ViewBuilder private var here: some View {
    let journal = desk.journal
    Heading("On this iPhone")
    Plate {
      Fact("Thoughts", Words.figures(journal.book.count))
      Fact("Places", Words.figures(journal.book.places.count))
      Fact("Thrown away", Words.figures(journal.book.trashed))
      Fact("Refused by your server", Words.figures(journal.refused))
      Fact("Room it takes", room.map(Tally.bytes) ?? "…")
    }
  }

  @ViewBuilder private func there(_ wire: Ledger) -> some View {
    Heading("Your server")
    Plate {
      Fact("Its Supabase", told.map { URL(string: $0.address)?.host() ?? $0.address } ?? unknown)
      Fact("Its tables", tables)
      Fact(
        "Kept up to date",
        told.map { $0.updates == .manual ? "By you, by hand" : "By itself" } ?? unknown)
      Fact(
        "The key to its keys",
        told.map { $0.keyIsSet ? "APP_SECRET" : "A file beside them" } ?? unknown)
      Fact("This phone’s clock", clock(wire))
    }
    if told?.resetsPasscode == true {
      Note(
        "`RESET_PASSCODE` is still set. Take it out of the server’s environment, or the web app’s passcode is cleared the next time it starts.",
        alarm: true)
    }
  }

  @ViewBuilder private func deeds(_ wire: Ledger) -> some View {
    Checks(lines: Checks.connection, checks: checks).padding(.vertical, 12)
    // (Room is kept for what is said, so that nothing under it moves.)
    Note(busy == .test ? "Asking it" : busy == .tables ? "Looking at the tables" : said)
      .frame(minHeight: 58, alignment: .topLeading)
    TwoKeys {
      Key("Test it", waits: busy == .test) { test() }.disabled(busy == .tables)
      Key(
        sql == nil ? "Update the tables" : "Check again", told?.isBehind == true ? .main : .plain,
        waits: busy == .tables
      ) { update() }.disabled(busy == .test)
    }
    .shakes(shakes)
    Key("Copy a report") {
      desk.copy(report(wire), says: "The report is copied. It has no keys in it.")
    }
    .padding(.top, 10)
    if let sql {
      Coupon(sql: sql, says: "Run all of it in your Supabase’s SQL editor, and check again.")
        .padding(.top, 18).transition(.opacity)
    }
    let wrongs = wire.crossings.filter { !$0.isFine }
    if !wrongs.isEmpty {
      Heading("What went wrong")
      Plate {
        ForEach(wrongs.suffix(8).reversed()) { one in
          Fact(one.path, "\(Tape.clock(one.at)), \(one.said)")
        }
      }
    }
  }

  // MARK: What is so

  /// That all is well, or the first thing that is not.
  private func state(_ wire: Ledger) -> String {
    let journal = desk.journal
    if !journal.hasSignal {
      return "No signal. What you write is kept here, and sent when there is."
    }
    if isAway || !journal.isReached { return "Your server does not answer." }
    guard let told else { return "Having a look." }
    if !told.isReachable { return "Your Supabase does not answer." }
    if told.resetsPasscode { return "RESET_PASSCODE is still set on your server." }
    if told.isBehind { return "The tables are older than this Feed. Update them below." }
    if journal.refused > 0 {
      return journal.refused == 1
        ? "Your server refused one change."
        : "Your server refused \(Words.figures(journal.refused)) changes."
    }
    if !wire.isLive { return "Live updates are not heard. Feed asks by itself instead." }
    return "All is well."
  }
  private var unknown: String { isAway ? "Not known" : "…" }
  private var tables: String {
    guard let told else { return unknown }
    guard let schema = told.schema else { return "Not known" }
    return told.isBehind ? "Version \(schema) of \(told.newest)" : "Version \(schema), the newest"
  }
  private func clock(_ wire: Ledger) -> String {
    guard let off = wire.clock else { return unknown }
    if abs(off) <= 2 { return "As your server’s" }
    return "\(Words.figures(abs(off))) s \(off > 0 ? "behind" : "ahead")"
  }
  private func times(_ wire: Ledger) -> String {
    let times = wire.times
    guard let least = times.min(), let most = times.max() else {
      return "A column for each answer, as it comes."
    }
    return times.count == 1
      ? "The one so far took \(least) ms." : "From \(least) to \(most) ms, the last \(times.count)."
  }

  // MARK: What is asked

  private func read() async {
    guard let server = desk.journal.asks else {
      isAway = true
      return
    }
    do {
      told = try await server.database()
      isAway = false
      devices = try? await server.devices().count
    } catch { isAway = true }
  }

  private func fails(_ words: String) {
    said = words
    shakes += 1
    Haptics.shared.play(.error)
  }

  private func test() {
    guard busy == nil else { return }
    busy = .test
    said = ""
    checks = []
    Task {
      defer { busy = nil }
      guard let server = desk.journal.asks, let found = try? await server.test() else {
        return fails("Your server cannot be reached.")
      }
      for one in found {
        if !Press.isStill { try? await Task.sleep(for: .milliseconds(110)) }
        withAnimation(.spring(response: 0.26, dampingFraction: 0.7)) { checks.append(one) }
        if one.isFine {
          Haptics.shared.play(.thud)
          Sounds.shared.play(.stamp)
        }
      }
      if let wrong = found.first(where: { !$0.isFine }) {
        fails(wrong.message)
      } else {
        said = "All of it works."
      }
      await read()
    }
  }

  private func update() {
    guard busy == nil else { return }
    busy = .tables
    said = ""
    checks = []
    Task {
      defer { busy = nil }
      guard let server = desk.journal.asks, let made = try? await server.update() else {
        return fails("Your server cannot be reached.")
      }
      if made.isDone {
        withAnimation(Springs.room) { sql = nil }
        said =
          switch made.changes {
          case 0: "The tables were up to date already."
          case 1: "One change was made to the tables."
          default: "\(Words.figures(made.changes)) changes were made to the tables."
          }
      } else if made.isByHand {
        let again = sql != nil
        if let text = try? await server.sql() { withAnimation(Springs.room) { sql = text } }
        if again {
          fails(made.message)
        } else {
          said = "Your server has no way in to do it by itself."
        }
      } else {
        fails(made.message)
      }
      await read()
    }
  }

  /// Everything of this page for whoever is asked for help: no key, no thought, no place.
  private func report(_ wire: Ledger) -> String {
    let journal = desk.journal
    let database =
      told.map { $0.isReachable ? "in \($0.milliseconds ?? 0) ms" : "no answer" } ?? "?"
    let tables =
      told.map { "version \($0.schema.map { String($0) } ?? "?") of \($0.newest)" } ?? "?"
    let usual = wire.usual.map { "in \($0) ms, usually" } ?? "nothing asked yet"
    var lines = [
      state(wire),
      "Feed for iPhone: \(Standards.version) (\(Standards.build))",
      "Feed on the server: \(journal.server.version)",
      "When: \(Moment.now().text)",
      "Device: iOS \(UIDevice.current.systemVersion)",
      "Your Feed: \(usual)",
      "Database: \(database)",
      "Tables: \(tables)",
      "Updated: \(told?.updates.rawValue ?? "?")",
      "Live updates: \(wire.isLive ? "on, \(wire.heard) heard" : "off")",
      "Requests: \(wire.requests), \(wire.failed) failed",
      "Thoughts: \(journal.book.count)",
      "Waiting: \(journal.waiting)",
      "Refused: \(journal.refused)",
      "Devices: \(devices.map { String($0) } ?? "?")",
    ]
    let wrongs = wire.crossings.filter { !$0.isFine }
    if !wrongs.isEmpty {
      lines.append("What went wrong:")
      lines += wrongs.map { "\(Moment($0.at).text) \($0.path): \($0.said)" }
    }
    return lines.joined(separator: "\n")
  }
}
