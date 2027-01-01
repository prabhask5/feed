import Foundation
import Testing
import Wire

@testable import Core

private final class Kept: Vault, @unchecked Sendable {
  private let lock = NSLock()
  private var all: [String: Data] = [:]
  func data(for key: String) -> Data? { lock.withLock { all[key] } }
  func set(_ data: Data?, for key: String) -> Bool {
    lock.withLock { all[key] = data }
    return true
  }
}

/// Against a Feed of the repository's own on this computer, on its local Supabase, never a live one:
///
///     pnpm stack:up, then a build of the server on a new data folder
///     FEED_REAL=http://localhost:3199 FEED_REAL_SUPABASE=http://127.0.0.1:24421 FEED_REAL_ANON=… FEED_REAL_SERVICE=… \
///       swift test --filter RealTests
///
/// One that is not set up yet is set up by it, with the passcode of the repository's other tests.
@MainActor
@Suite(
  .serialized, .enabled(if: ProcessInfo.processInfo.environment["FEED_REAL"] != nil))
struct RealTests {
  private let passcode = "314159"
  private func eventually(_ seconds: Double = 20, _ holds: () async -> Bool) async -> Bool {
    let until = ContinuousClock.now + .seconds(seconds)
    while ContinuousClock.now < until {
      if await holds() { return true }
      try? await Task.sleep(for: .milliseconds(20))
    }
    return false
  }
  private func journal() -> Journal {
    Journal(
      in: FileManager.default.temporaryDirectory.appendingPathComponent("feed-\(UUID())"),
      vault: Kept())
  }

  @Test func all() async throws {
    let env = ProcessInfo.processInfo.environment
    let address = try Address(typed: env["FEED_REAL"] ?? "")
    let (a, b) = (journal(), journal())
    let account: Account
    let setup = a.setup(address)
    if try await setup.state().stage == .complete {
      account = try await setup.token(passcode: passcode)
    } else {
      await #expect(throws: NotThisOne.notSetUp) { try await a.look(at: address) }
      let values: [Setup.Field: String] = [
        .address: env["FEED_REAL_SUPABASE"] ?? "", .publicKey: env["FEED_REAL_ANON"] ?? "",
        .secretKey: env["FEED_REAL_SERVICE"] ?? "",
      ]
      #expect(try await setup.look(at: .address, [.address: "http://127.0.0.1:9"]).isFine == false)
      let connected = try await setup.connect(values)
      #expect(connected.ok && connected.checks.count == 5, "\(connected.checks)")
      let made = try await setup.makeTables()
      #expect(made.isDone, "\(made)")
      account = try await setup.choose(passcode: passcode)
    }
    let facts = try await a.look(at: address)
    #expect(facts.passcodeLength == 6 && !facts.passcodeIsWords && facts.takesProof)
    try await a.connect(account)
    try await b.connect(account)
    #expect(await eventually { a.isWhole && b.isWhole && a.ledger.isLive && b.ledger.isLive })
    let before = a.book.count

    // Printed, told of, corrected, led, thrown away, brought back, deleted.
    let began = ContinuousClock.now
    let one = try await a.print("The kettle sounds like rain. #kettle")
    #expect(await eventually { b.thought(one.id) != nil })
    print("REAL from one device to the other: \(ContinuousClock.now - began)")
    #expect(b.thought(one.id)?.day == one.day && b.thought(one.id)?.minutes == one.minutes)
    try await b.correct(one.id, "The kettle sounds like rain if you are in the other room.")
    #expect(await eventually { a.thought(one.id)?.revision == 2 })
    #expect(
      try await a.versions(of: one.id).map(\.body) == ["The kettle sounds like rain. #kettle"])
    let two = try await a.print("Second.")
    a.lead(one.id, true)
    #expect(await eventually { b.front(one.day).lead?.id == one.id })
    a.lead(two.id, true)
    #expect(
      await eventually { b.front(one.day).lead?.id == two.id && b.thought(one.id)?.pinned == false }
    )
    b.throwAway(two.id)
    #expect(await eventually { a.thought(two.id)?.deletedAt != nil })
    a.bringBack(two.id)
    #expect(await eventually { b.thought(two.id).map { $0.deletedAt == nil } == true })
    a.throwAway(two.id)
    a.purge(two.id)
    #expect(await eventually { b.thought(two.id) == nil })

    // Changed on both while one of them has no signal.
    a.signal(false)
    try await a.correct(one.id, "It sounds like the sea.")
    try await b.correct(one.id, "It sounds like a train.")
    #expect(await eventually { b.waiting == 0 })
    a.signal(true)
    #expect(
      await eventually {
        a.thought(one.id)?.conflict == true && b.thought(one.id)?.conflict == true
      })
    #expect(a.thought(one.id)?.body == b.thought(one.id)?.body)
    let said = try await a.versions(of: one.id).map(\.body) + [a.thought(one.id)?.body ?? ""]
    #expect(said.contains("It sounds like the sea.") && said.contains("It sounds like a train."))

    // Too long for it, and then not.
    let long = try await a.print(String(repeating: "long ", count: 4_001))
    #expect(await eventually { a.thought(long.id)?.refused != nil })
    print("REAL refused: \(a.thought(long.id)?.refused ?? "")")
    try await a.correct(long.id, "Short enough.")
    #expect(await eventually { b.thought(long.id)?.body == "Short enough." && a.refused == 0 })

    // Settings.
    a.set(.theme(.night))
    a.set(.locksAfter(300))
    a.set(.place(true))
    #expect(await eventually { b.preferences.theme == .night && b.preferences.locksAfter == 300 })
    a.set(.theme(.system))
    a.set(.locksAfter(nil))
    #expect(await eventually { b.preferences.theme == .system && b.preferences.locksAfter == nil })

    // What Settings asks.
    let asks = try #require(a.asks)
    let database = try await asks.database()
    #expect(database.isReachable && !database.isBehind)
    #expect(try await asks.test().count == 5)
    #expect(try await asks.update().changes == 0)
    #expect(try await asks.sql().contains("create table"))
    #expect(try await asks.tokens().filter(\.isMine).count == 1)
    do {
      try await asks.signOutEverywhere(passcode: "000000")
      Issue.record("a wrong passcode went through")
    } catch {
      guard case .refused(let no) = error, no.code == "wrong_passcode" else {
        Issue.record("\(error)")
        return
      }
    }
    let token = try await asks.makeToken("Watch", passcode: passcode)
    #expect(token.whole?.hasPrefix("fd_") == true)
    try await asks.stop(token.id, passcode: passcode)
    #expect(try await !asks.tokens().contains { $0.id == token.id })
    _ = try await asks.devices()
    #expect(try await asks.passkeys(passcode: passcode).isEmpty)
    try await asks.change(passcode: passcode, to: "271828")
    try await asks.change(passcode: "271828", to: passcode)

    // A file in, twice, and everything out.
    let day = "19\(Int.random(in: 10...99))-0\(Int.random(in: 1...9))-1\(Int.random(in: 0...9))"
    let file = await Incoming.read([
      .init(name: "a.md", data: Data("# \(day)\none\n\ntwo".utf8), modified: .now())
    ])
    #expect(try await a.bringIn(file) == .init(added: 2, already: 0))
    #expect(try await a.bringIn(file) == .init(added: 0, already: 2))
    #expect(await eventually { b.count(on: Day(day) ?? .today()) == 2 })
    let out = try await a.export()
    #expect(out.thoughts == a.book.count && a.book.count >= before + 4)
    let back = await Incoming.read([
      .init(name: "a.zip", data: try Data(contentsOf: out.file), modified: .now())
    ])
    #expect(back.count == out.thoughts && back.unread == 0)

    // A phone that comes later has the same.
    await b.stop()
    let c = journal()
    try await c.connect(account)
    #expect(await eventually { c.isWhole && c.book.count == a.book.count })
    #expect(c.book.months == a.book.months)
    for thought in a.book.all {
      var mine = thought
      let theirs = c.thought(thought.id)
      mine.updatedAt = theirs?.updatedAt
      #expect(theirs == mine)
    }

    // The token is stopped with the passcode, and the other phone with that token hears of it.
    try await a.disconnect(passcode: passcode)
    #expect(a.account == nil && a.book.count == 0)
    #expect(await eventually { c.reached == .signedOut })
    await c.stop()
  }

  /// How long the first papers take, of however many there are.
  @Test func theFirstPapers() async throws {
    let env = ProcessInfo.processInfo.environment
    let phone = journal()
    let account = try await phone.setup(Address(typed: env["FEED_REAL"] ?? "")).token(
      passcode: passcode)
    let began = ContinuousClock.now
    try await phone.connect(account)
    #expect(await eventually { phone.book.count > 0 })
    print("REAL the first page: \(ContinuousClock.now - began)")
    var of: Set<Int> = []
    #expect(
      await eventually(120) {
        if let all = phone.bringing?.of { of.insert(all) }
        return phone.isWhole
      })
    print("REAL all \(phone.book.count), said to be \(of): \(ContinuousClock.now - began)")
    // What the phone writes as an export is what the server writes.
    func lines(_ zip: Data) throws -> [String: JSON] {
      let files = try Zip.read([UInt8](zip))
      let text = files.first { $0.name == "thoughts.jsonl" }.map {
        String(decoding: $0.data, as: UTF8.self)
      }
      let rows = (text ?? "").split(separator: "\n").compactMap { JSON(parsing: Data($0.utf8)) }
      return Dictionary(uniqueKeysWithValues: rows.map { ($0["id"]?.text ?? "", $0) })
    }
    let asks = try #require(phone.asks)
    let theirs = try await asks.connection.read("export", etag: nil)
    let mine = try lines(Data(contentsOf: try await phone.export().file))
    let other = try lines(theirs?.body ?? Data())
    #expect(mine.count == other.count)
    let differ = mine.keys.filter { mine[$0] != other[$0] }
    #expect(differ.isEmpty, "\(differ.prefix(2).map { (mine[$0], other[$0]) })")
    try await phone.disconnect(passcode: passcode)
  }
}
