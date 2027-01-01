import Foundation
import Testing
import Wire

@testable import Core

#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

private final class Memory: Vault, @unchecked Sendable {
  private let lock = NSLock()
  private var all: [String: Data] = [:]
  func data(for key: String) -> Data? { lock.withLock { all[key] } }
  func set(_ data: Data?, for key: String) -> Bool {
    lock.withLock { all[key] = data }
    return true
  }
}

/// A phone: its folder and its keychain, which outlive the app.
private struct Phone {
  let folder = FileManager.default.temporaryDirectory.appendingPathComponent("feed-\(UUID())")
  let vault = Memory()
  let server: WorldServer

  @MainActor func app() -> Journal { Journal(in: folder, vault: vault, transport: server) }
  @MainActor func connected() async throws -> Journal {
    let journal = app()
    try await journal.connect(try #require(World.account))
    return journal
  }
  func away() { try? FileManager.default.removeItem(at: folder) }
}

/// Two servers, each at its address.
private struct Both: Transport {
  let old: WorldServer
  let new: WorldServer
  private func at(_ request: URLRequest) -> WorldServer {
    request.url?.host() == "other.example.com" ? new : old
  }
  func answer(_ request: URLRequest) async throws -> Reply { try await at(request).answer(request) }
  func pour(_ request: URLRequest) async throws -> Pouring { try await at(request).pour(request) }
}

/// The line of one phone alone: the answers to what it sends are lost for a while, or those to its pulls are held up.
private final class Lossy: Transport, @unchecked Sendable {
  private let lock = NSLock()
  private var loses = false
  private var holds = false
  private var held = 0
  let server: WorldServer
  init(_ server: WorldServer) { self.server = server }
  func loses(_ now: Bool) { lock.withLock { loses = now } }
  func holds(_ now: Bool) { lock.withLock { holds = now } }
  /// How many pulls are held up.
  var pulls: Int { lock.withLock { held } }
  func answer(_ request: URLRequest) async throws -> Reply {
    let reply = try await server.answer(request)
    if request.url?.path.hasSuffix("sync/pull") == true {
      lock.withLock { held += 1 }
      defer { lock.withLock { held -= 1 } }
      while lock.withLock({ holds }) { try await Task.sleep(for: .milliseconds(5)) }
    }
    if request.httpMethod == "POST", lock.withLock({ loses }) {
      throw URLError(.networkConnectionLost)
    }
    return reply
  }
  func pour(_ request: URLRequest) async throws -> Pouring { try await server.pour(request) }
}

private func eventually(
  _ seconds: Double = 20, isolation: isolated (any Actor)? = #isolation, _ holds: () async -> Bool
) async -> Bool {
  let until = ContinuousClock.now + .seconds(seconds)
  while ContinuousClock.now < until {
    if await holds() { return true }
    try? await Task.sleep(for: .milliseconds(10))
  }
  return false
}

@MainActor private final class Heard {
  var all: [News] = []
  init(_ journal: Journal) { Task { for await one in journal.news { all.append(one) } } }
}

@MainActor @Suite(.serialized) struct SyncTests {
  @Test func theFirstSync() async throws {
    let phone = Phone(server: WorldServer(World.year))
    defer { phone.away() }
    let journal = try await phone.connected()
    #expect(await eventually { journal.isWhole && journal.book.count == World.year.count })
    #expect(journal.front(World.today).lead?.body == World.lead)
    #expect(journal.front(World.today).lead?.place == "Home")
    #expect(journal.bringing == nil && journal.waiting == 0 && journal.isReached)
    #expect(journal.book.older(than: World.today) == World.today - 1)
    #expect(journal.book.months.first?.papers.first?.count == 4)
    await journal.stop()
    // Opened again, with nobody to ask.
    phone.server.fails { $0.isAway = true }
    let again = phone.app()
    await again.opened()
    #expect(again.book.count == World.year.count && again.isWhole)
    #expect(again.book.months == journal.book.months)
    await again.stop()
  }

  @Test func aFirstSyncThatIsCutOffGoesOn() async throws {
    let phone = Phone(server: WorldServer(World.year))
    defer { phone.away() }
    phone.server.fails { $0.takes = .milliseconds(80) }
    let journal = try await phone.connected()
    #expect(await eventually { journal.book.count >= 100 })
    phone.server.fails { $0.isAway = true }
    await journal.stop()
    let there = journal.book.count
    #expect(there < World.year.count && !journal.isWhole)
    phone.server.fails { $0 = .init() }
    let again = phone.app()
    await again.opened()
    #expect(again.book.count >= there)
    #expect(await eventually { again.isWhole && again.book.count == World.year.count })
    await again.stop()
  }

  @Test func printing() async throws {
    let phone = Phone(server: WorldServer(World.board))
    defer { phone.away() }
    let journal = try await phone.connected()
    #expect(await eventually { journal.isWhole })
    journal.draft = Draft(text: "Snow, but only on the cars.")
    let thought = try await journal.print("Snow, but only on the cars.")
    #expect(journal.draft == nil && journal.thought(thought.id) != nil)
    #expect(await eventually { phone.server.bodies.contains("Snow, but only on the cars.") })
    #expect(
      await eventually { journal.waiting == 0 && journal.thought(thought.id)?.waits == false })
    #expect(await eventually { journal.sent == 1 })
    #expect(journal.ledger.taken == 1 && journal.ledger.requests > 2)
    await journal.stop()
  }

  @Test func withNoSignal() async throws {
    let phone = Phone(server: WorldServer(World.board))
    defer { phone.away() }
    let journal = try await phone.connected()
    let heard = Heard(journal)
    #expect(await eventually { journal.isWhole && journal.reached == .fine })
    phone.server.fails { $0.hasNoSignal = true }
    journal.signal(false)
    #expect(await eventually { heard.all.contains(.noSignal) && !journal.isReached })
    var ids: [String] = []
    for n in 0..<5 { ids.append(try await journal.print("Kept \(n).").id) }
    try await journal.correct(ids[0], "Kept, and corrected.")
    journal.lead(ids[1], true)
    journal.throwAway(ids[2])
    await journal.settled()
    #expect(
      journal.thought(ids[0])?.body == "Kept, and corrected."
        && journal.thought(ids[0])?.waits == true)
    #expect(journal.waiting == 8)
    #expect(try await journal.versions(of: ids[0]).map(\.body) == ["Kept 0."])
    await journal.stop()
    // The app ends, and all of it is there.
    let again = phone.app()
    let hears = Heard(again)
    again.signal(false)
    await again.opened()
    again.signal(false)
    #expect(again.waiting == 8 && again.thought(ids[1])?.pinned == true)
    #expect(again.thought(ids[2])?.deletedAt != nil)
    try await Task.sleep(for: .milliseconds(200))
    #expect(!phone.server.bodies.contains("Kept 1."))
    phone.server.fails { $0.hasNoSignal = false }
    again.signal(true)
    #expect(await eventually { again.waiting == 0 })
    #expect(
      phone.server.bodies.filter { $0.hasPrefix("Kept") } == [
        "Kept 1.", "Kept 3.", "Kept 4.", "Kept, and corrected.",
      ])
    #expect(
      phone.server.row(ids[1])?["pinned"] == true && phone.server.row(ids[0])?["revision"] == 2)
    #expect(await eventually { hears.all.contains { if case .back = $0 { true } else { false } } })
    await again.stop()
  }

  /// Each change is done once, however often its answer is lost.
  @Test func answersThatAreLost() async throws {
    let phone = Phone(server: WorldServer(World.board))
    defer { phone.away() }
    let journal = try await phone.connected()
    #expect(await eventually { journal.isWhole })
    phone.server.fails { $0.losesAnswers = true }
    let one = try await journal.print("Said once.")
    try await journal.correct(one.id, "Said once, and better.")
    #expect(await eventually { phone.server.row(one.id)?["revision"] == 2 })
    #expect(journal.waiting > 0)
    phone.server.fails { $0.losesAnswers = false }
    #expect(await journal.tryNow())
    #expect(await eventually { journal.waiting == 0 })
    #expect(phone.server.row(one.id)?["revision"] == 2)
    #expect(phone.server.bodies.filter { $0.hasPrefix("Said once") }.count == 1)
    await journal.stop()
  }

  @Test func twoDevices() async throws {
    let server = WorldServer(World.board)
    let (a, b) = (Phone(server: server), Phone(server: server))
    defer {
      a.away()
      b.away()
    }
    let (mine, other) = (try await a.connected(), try await b.connected())
    #expect(await eventually { mine.isWhole && other.isWhole && server.listeners == 2 })
    let began = ContinuousClock.now
    let thought = try await mine.print("From the other room.")
    #expect(await eventually { other.thought(thought.id) != nil })
    #expect(ContinuousClock.now - began < .seconds(2))
    #expect(other.lit?.ids == [thought.id])
    other.throwAway(thought.id)
    #expect(await eventually { mine.thought(thought.id)?.deletedAt != nil })
    mine.bringBack(thought.id)
    #expect(await eventually { other.thought(thought.id)?.deletedAt == nil })
    mine.purge(thought.id)
    #expect(await eventually { other.thought(thought.id) == nil })
    mine.set(.theme(.night))
    mine.rename(World.placeID("home"), "The flat")
    #expect(
      await eventually {
        other.preferences.theme == .night && other.front(World.today).lead?.place == "The flat"
      })
    await mine.stop()
    await other.stop()
  }

  /// A correction is taken while a pull is under way, and another device corrects it again: that one is seen, now and
  /// after the app was opened again.
  @Test(arguments: [false, true]) func whatAnotherDeviceDidSince(_ isClosed: Bool) async throws {
    let server = WorldServer(World.board)
    let (a, b) = (Phone(server: server), Phone(server: server))
    defer {
      a.away()
      b.away()
    }
    let line = Lossy(server)
    let mine = Journal(in: a.folder, vault: a.vault, transport: line)
    try await mine.connect(try #require(World.account))
    let other = try await b.connected()
    #expect(await eventually { mine.isWhole && other.isWhole && server.listeners == 2 })
    let id = World.board[0].id
    // The server does it, and its answer is lost: it still waits here.
    line.loses(true)
    try await mine.correct(id, "Mine.")
    #expect(await eventually { other.thought(id)?.body == "Mine." })
    // The other's comes, under what waits.
    try await other.correct(id, "The other's.")
    #expect(await eventually { server.row(id)?["body"] == "The other's." })
    #expect(await mine.tryNow())
    #expect(mine.waiting == 1 && mine.thought(id)?.body == "Mine.")
    // Now it is taken, while a pull that began before is under way.
    line.holds(true)
    let asking = Task { await mine.tryNow() }
    #expect(await eventually { line.pulls > 0 })
    line.loses(false)
    #expect(await eventually { mine.waiting == 0 })
    line.holds(isClosed)
    if !isClosed { _ = await asking.value }
    var app = mine
    if isClosed {
      await mine.stop()
      app = a.app()
      await app.opened()
    }
    _ = await app.tryNow()
    #expect(await eventually(8) { app.waiting == 0 && app.thought(id)?.body == "The other's." })
    await app.stop()
    await other.stop()
  }

  /// While a day is read nothing moves it, until *Show* is pressed.
  @Test func whatComesWhileOneReads() async throws {
    let phone = Phone(server: WorldServer(World.board))
    defer { phone.away() }
    let journal = try await phone.connected()
    let heard = Heard(journal)
    #expect(await eventually { journal.isWhole && phone.server.listeners == 1 })
    journal.reading = .paper(World.today)
    let new = World.thought("From the tablet.", World.today, 21 * 60 + 40)
    phone.server.put([new])
    #expect(await eventually { heard.all.contains(.more(new: 1)) })
    #expect(journal.front(World.today).count == 4 && journal.isHeld)
    // What one does oneself is seen all the same.
    let own = try await journal.print("My own.", at: World.now)
    #expect(journal.front(World.today).lead?.id == own.id)
    #expect(!journal.front(World.today).all.contains { $0.id == new.id })
    let lit = journal.lit?.count ?? 0
    journal.letIn()
    #expect(journal.front(World.today).count == 6 && journal.lit?.count == lit + 1)
    #expect(journal.lit?.ids.contains(new.id) == true)
    // A story that is open stays; it was thrown away elsewhere.
    journal.reading = .story(new.id)
    phone.server.change(new.id, ["deleted_at": .text(World.now.text)])
    #expect(await eventually { heard.all.contains(.thrownAway(id: new.id)) })
    #expect(journal.thought(new.id) != nil)
    await journal.stop()
  }

  @Test func changedOnTwoDevices() async throws {
    let phone = Phone(server: WorldServer(World.board))
    defer { phone.away() }
    let journal = try await phone.connected()
    let heard = Heard(journal)
    #expect(await eventually { journal.isWhole })
    let id = World.board[0].id
    phone.server.fails { $0.hasNoSignal = true }
    journal.signal(false)
    try await journal.correct(id, "The kettle sounds like the sea.")
    phone.server.change(id, ["body": "The kettle sounds like a train.", "revision": 2])
    phone.server.fails { $0.hasNoSignal = false }
    journal.signal(true)
    #expect(await eventually { heard.all.contains(.bothKept(id: id)) })
    #expect(
      journal.thought(id)?.conflict == true
        && journal.thought(id)?.body == "The kettle sounds like the sea.")
    #expect(
      try await journal.versions(of: id).contains { $0.body == "The kettle sounds like a train." })
    await journal.stop()
  }

  @Test func whatTheServerWillNotTake() async throws {
    let phone = Phone(server: WorldServer(World.board))
    defer { phone.away() }
    let journal = try await phone.connected()
    let heard = Heard(journal)
    #expect(await eventually { journal.isWhole })
    phone.server.fails { $0.longest = 20 }
    let one = try await journal.print("This is longer than it will take.")
    #expect(await eventually { heard.all.contains(.refused(id: one.id)) })
    #expect(journal.thought(one.id)?.refused == "it is longer than 20,000 letters.")
    #expect(journal.refused == 1 && journal.waiting == 0)
    // It is there after the app ended, too.
    await journal.stop()
    let again = phone.app()
    await again.opened()
    #expect(again.thought(one.id)?.body == "This is longer than it will take.")
    #expect(again.thought(one.id)?.refused != nil)
    // Shorter words take its place.
    try await again.correct(one.id, "Short.")
    #expect(await eventually { phone.server.bodies.contains("Short.") && again.refused == 0 })
    #expect(again.thought(one.id)?.refused == nil)
    // A correction that is not taken stays as it was written, over what the server has.
    try await again.correct(one.id, "Much too long for this server.")
    #expect(await eventually { again.thought(one.id)?.refused != nil })
    #expect(again.thought(one.id)?.body == "Much too long for this server.")
    try await again.correct(one.id, "Short again.")
    #expect(await eventually { phone.server.bodies.contains("Short again.") && again.refused == 0 })
    // One that was never taken is thrown away here, and comes back.
    let two = try await again.print("This one is too long as well.")
    #expect(await eventually { again.thought(two.id)?.refused != nil })
    again.throwAway(two.id)
    await again.settled()
    #expect(again.thought(two.id) == nil && again.refused == 0)
    again.bringBack(two.id)
    await again.settled()
    #expect(again.thought(two.id)?.body == "This one is too long as well.")
    await again.stop()
  }

  @Test func aServerThatIsUnwell() async throws {
    let phone = Phone(server: WorldServer(World.board))
    defer { phone.away() }
    let journal = try await phone.connected()
    let heard = Heard(journal)
    #expect(await eventually { journal.isWhole && phone.server.listeners == 1 })
    phone.server.fails { $0.isAway = true }
    #expect(await eventually { heard.all.contains(.notAnswering) })
    _ = try await journal.print("Said to nobody.")
    #expect(!(await journal.tryNow()))
    for status in [500, 502, 429] {
      phone.server.fails {
        $0.isAway = false
        $0.status = status
      }
      #expect(!(await journal.tryNow()))
      #expect(journal.waiting == 1 && journal.refused == 0)
    }
    phone.server.fails { $0 = .init() }
    #expect(await eventually(40) { journal.waiting == 0 && journal.isReached })
    #expect(await eventually { heard.all.contains { if case .back = $0 { true } else { false } } })
    await journal.stop()
  }

  @Test func aSlowServer() async throws {
    let phone = Phone(server: WorldServer(World.board))
    defer { phone.away() }
    let journal = try await phone.connected()
    #expect(await eventually { journal.isWhole })
    phone.server.fails { $0.takes = .milliseconds(400) }
    let began = ContinuousClock.now
    for n in 0..<10 { _ = try await journal.print("Quick \(n).") }
    #expect(ContinuousClock.now - began < .milliseconds(400))
    #expect(await eventually { journal.waiting == 0 })
    #expect(phone.server.bodies.filter { $0.hasPrefix("Quick") }.count == 10)
    await journal.stop()
  }

  @Test func aTokenThatIsStopped() async throws {
    let phone = Phone(server: WorldServer(World.board))
    defer { phone.away() }
    let journal = try await phone.connected()
    let heard = Heard(journal)
    #expect(await eventually { journal.isWhole && phone.server.listeners == 1 })
    phone.server.stop(token: World.token)
    #expect(await eventually { heard.all.contains(.stopped(waiting: 0)) })
    _ = try await journal.print("Kept for the next token.")
    #expect(journal.waiting == 1 && journal.book.count == World.board.count + 1)
    let other = Account(address: try Address(typed: World.address), token: "fd_FAKEother")
    await #expect(throws: Journal.NotConnected.trouble(.signedOut)) {
      try await journal.connect(other)
    }
    phone.server.add(token: "fd_FAKEother")
    try await journal.connect(other)
    #expect(await eventually { journal.waiting == 0 })
    #expect(phone.server.bodies.contains("Kept for the next token."))
    #expect(Account.kept(in: phone.vault) == other)
    await journal.stop()
  }

  @Test func withThePasscode() async throws {
    let phone = Phone(server: WorldServer(World.board))
    defer { phone.away() }
    let journal = try await phone.connected()
    let asks = try #require(journal.asks)
    #expect(journal.takesProof && journal.server.passcodeLength == 6)
    #expect(try await asks.devices().map(\.name) == ["Kitchen iPad", "Old laptop"])
    #expect(try await asks.tokens().first?.isMine == true)
    await #expect(throws: Trouble.self) { try await asks.passkeys(passcode: "000000") }
    #expect(try await asks.passkeys(passcode: World.passcode).count == 2)
    let made = try await asks.makeToken("Watch", passcode: World.passcode)
    #expect(made.whole?.hasPrefix("fd_") == true)
    try await asks.stop(made.id, passcode: World.passcode)
    try await asks.signOut(asks.devices()[1].id, passcode: World.passcode)
    #expect(try await asks.devices().count == 1)
    try await asks.change(passcode: World.passcode, to: "271828")
    for _ in 0..<4 {
      await #expect(throws: Trouble.self) {
        try await asks.signOutEverywhere(passcode: World.passcode)
      }
    }
    do {
      try await asks.signOutEverywhere(passcode: World.passcode)
      Issue.record("a fifth wrong one went through")
    } catch {
      guard case .wait(let seconds, _) = error else {
        Issue.record("\(error)")
        return
      }
      #expect(seconds == 30)
    }
    #expect(journal.ledger.crossings.allSatisfy { !$0.path.contains(made.id) })
    await journal.stop()
  }

  @Test func connecting() async throws {
    let phone = Phone(server: WorldServer(World.board))
    defer { phone.away() }
    let journal = phone.app()
    let address = try Address(typed: World.address)
    #expect(try await journal.look(at: address).version == "3.0.0")
    phone.server.fails { $0.isNotSetUp = true }
    await #expect(throws: NotThisOne.notSetUp) { try await journal.look(at: address) }
    let setup = journal.setup(address)
    let state = try await setup.state()
    #expect(state.stage == .connect && state.fixed == [.secretKey])
    #expect(try await setup.look(at: .address, [.address: "nope"]).isFine == false)
    #expect(try await setup.connect([.address: "https://db.example.com"]).ok)
    #expect(try await setup.makeTables().changes == 2)
    let account = try await setup.choose(passcode: "123456")
    try await journal.connect(account)
    #expect(await eventually { journal.isWhole && journal.book.count == World.board.count })
    await journal.stop()
  }

  @Test func disconnecting() async throws {
    let phone = Phone(server: WorldServer(World.board))
    defer { phone.away() }
    let journal = try await phone.connected()
    #expect(await eventually { journal.isWhole })
    await #expect(throws: Trouble.self) { try await journal.disconnect(passcode: "999999") }
    #expect(journal.account != nil && journal.book.count == World.board.count)
    try await journal.disconnect(passcode: World.passcode)
    #expect(
      journal.account == nil && journal.book.count == 0 && Account.kept(in: phone.vault) == nil)
    // And somebody else's Feed can come.
    phone.server.add(token: World.token)
    try await journal.connect(try #require(World.account))
    #expect(await eventually { journal.isWhole && journal.book.count == World.board.count })
    await journal.stop()
  }

  private func another(_ journal: String? = "https://other.example.com") -> WorldServer {
    let server = WorldServer([])
    server.fails { $0.journal = journal }
    return server
  }
  /// A phone with a thought that was not sent, and the app closed.
  private func unsent() async throws -> Phone {
    let phone = Phone(server: WorldServer(World.board))
    let journal = try await phone.connected()
    #expect(await eventually { journal.isWhole })
    phone.server.fails { $0.hasNoSignal = true }
    _ = try await journal.print("For the old one only.")
    await journal.stop()
    return phone
  }

  /// A phone that came from a backup: the shelf is there, and its keychain is not.
  @Test func anotherFeedGetsNothingOfTheOldOne() async throws {
    let phone = try await unsent()
    defer { phone.away() }
    for server in [another(), another(nil)] {
      let vault = Memory()
      let journal = Journal(in: phone.folder, vault: vault, transport: server)
      await #expect(throws: Journal.NotConnected.another(waiting: 1)) {
        try await journal.connect(try #require(World.account))
      }
      #expect(journal.account == nil && Account.kept(in: vault) == nil)
      #expect(!(await eventually(0.5) { server.bodies.contains("For the old one only.") }))
      #expect(journal.waiting == 1)
      await journal.stop()
    }
    // The old one, by another name or the same, gets it.
    phone.server.fails { $0.hasNoSignal = false }
    let back = Journal(in: phone.folder, vault: Memory(), transport: phone.server)
    try await back.connect(try #require(World.account))
    #expect(await eventually { phone.server.bodies.contains("For the old one only.") })
    await back.stop()
  }

  @Test func leavingTheOldOne() async throws {
    let phone = try await unsent()
    defer { phone.away() }
    let server = another()
    let journal = Journal(in: phone.folder, vault: Memory(), transport: server)
    journal.draft = Draft(text: "Not printed yet")
    try await journal.connect(try #require(World.account), leaving: true)
    #expect(await eventually { journal.isWhole })
    #expect(journal.book.count == 0 && journal.waiting == 0 && server.bodies.isEmpty)
    #expect(journal.draft?.text == "Not printed yet")
    await journal.stop()
  }

  /// The disk refuses: it stays with the old one, now and after the app was opened again.
  @Test func aPhoneThatCannotBeEmptied() async throws {
    let phone = try await unsent()
    defer { phone.away() }
    let server = another()
    let journal = Journal(
      in: phone.folder, vault: phone.vault, transport: Both(old: phone.server, new: server))
    await journal.opened()
    let old = try #require(journal.account)
    // (where the emptied shelf would be written there is a folder)
    try FileManager.default.createDirectory(
      at: phone.folder.appendingPathComponent("thoughts.shelf.new"),
      withIntermediateDirectories: true)
    let new = Account(address: try Address(typed: "other.example.com"), token: World.token)
    await #expect(throws: Journal.NotConnected.notKept) {
      try await journal.connect(new, leaving: true)
    }
    #expect(journal.account == old && Account.kept(in: phone.vault) == old)
    #expect(journal.waiting == 1 && server.bodies.isEmpty)
    await journal.stop()
    phone.server.fails { $0.hasNoSignal = false }
    let again = phone.app()
    await again.opened()
    #expect(await eventually { phone.server.bodies.contains("For the old one only.") })
    await again.stop()
  }

  /// The disk is full as one connects: it is said, and the same key goes on once there is room.
  @Test func connectingWithoutRoom() async throws {
    let phone = Phone(server: WorldServer(World.board))
    defer { phone.away() }
    let store = phone.folder.appendingPathComponent("thoughts.shelf")
    try FileManager.default.createDirectory(at: store, withIntermediateDirectories: true)
    let journal = phone.app()
    await #expect(throws: Journal.NotConnected.notKept) {
      try await journal.connect(try #require(World.account))
    }
    #expect(journal.isBroken && journal.account == nil && Account.kept(in: phone.vault) == nil)
    try FileManager.default.removeItem(at: store)
    try await journal.connect(try #require(World.account))
    #expect(!journal.isBroken)
    #expect(await eventually { journal.book.count == World.board.count })
    await journal.stop()
  }

  /// iOS began it before the iPhone was unlocked: the keychain says nothing yet.
  @Test func begunBeforeTheFirstUnlock() async throws {
    let phone = Phone(server: WorldServer(World.board))
    defer { phone.away() }
    let first = try await phone.connected()
    #expect(await eventually { first.isWhole })
    await first.stop()
    let vault = Memory()
    let journal = Journal(in: phone.folder, vault: vault, transport: phone.server)
    journal.start()
    #expect(journal.account == nil && !journal.wakes())
    #expect(try #require(World.account).keep(in: vault))
    #expect(journal.wakes())
    await journal.opened()
    #expect(journal.isRead && journal.book.count == World.board.count)
    await journal.stop()
  }

  /// A server that does not say which journal it is makes the phone forget nothing.
  @Test func aServerThatDoesNotSayWhichItIs() async throws {
    let phone = Phone(server: WorldServer(World.board))
    defer { phone.away() }
    let journal = try await phone.connected()
    #expect(await eventually { journal.isWhole })
    phone.server.fails { $0.journal = nil }
    await journal.readServer()
    #expect(journal.server.journal == "https://db.example.com")
    await journal.stop()
  }

  @Test func anExportDoesNotStay() async throws {
    let phone = Phone(server: WorldServer(World.board))
    defer { phone.away() }
    let journal = try await phone.connected()
    #expect(await eventually { journal.isWhole })
    let made = try await journal.export()
    #expect(FileManager.default.fileExists(atPath: made.file.path))
    try await journal.disconnect(passcode: nil)
    #expect(!FileManager.default.fileExists(atPath: made.file.path))
  }

  /// What is printed before the store is read, or while the app ends, is there once.
  @Test func printedBeforeTheStoreIsRead() async throws {
    let phone = Phone(server: WorldServer(World.board))
    defer { phone.away() }
    let first = try await phone.connected()
    #expect(await eventually { first.isWhole })
    await first.stop()
    let journal = phone.app()
    let thought = try await journal.print("Before anything else.")
    let left = Journal.Left("From the share sheet.")
    try await journal.takeIn(tray: [left])
    let same = phone.app()
    await same.opened()
    #expect(same.thought(thought.id)?.body == "Before anything else.")
    try await same.takeIn(tray: [left, left])
    #expect(same.book.all.filter { $0.body == "From the share sheet." }.count == 1)
    #expect(await eventually { same.waiting == 0 })
    // A draft that was printed as the app ended does not come back.
    same.draft = Draft(text: "Before anything else.", id: thought.id)
    await same.stop()
    let last = phone.app()
    #expect(last.draft != nil)
    await last.opened()
    #expect(last.draft == nil)
    await last.stop()
  }

  @Test func drafts() async throws {
    let phone = Phone(server: WorldServer())
    defer { phone.away() }
    let journal = phone.app()
    journal.draft = Draft(text: "Half a", begun: World.now, cursor: 6)
    journal.keep(Draft(text: "Better", revision: 2), for: "a")
    try await Task.sleep(for: .milliseconds(400))
    let again = phone.app()
    #expect(again.draft == journal.draft && again.correction(of: "a")?.text == "Better")
    again.draft = nil
    again.sight(false)
    #expect(phone.app().draft == nil)
  }

  @Test func finding() async throws {
    let phone = Phone(server: WorldServer(World.year))
    defer { phone.away() }
    let journal = try await phone.connected()
    #expect(await eventually { journal.isWhole })
    let found = await journal.find("rain")
    #expect(found.total > 3 && journal.hits(found).first?.thought.body == World.lead)
    let new = try await journal.print("Rain again, and glad of it.")
    #expect(await journal.find("rain").ids.first == new.id)
    journal.throwAway(new.id)
    await journal.settled()
    #expect(await journal.find("rain").ids == found.ids)
    journal.rename(World.placeID("home"), "Number nine")
    await journal.settled()
    #expect(await journal.find("at:number").total == World.year.count { $0.place == "Home" })
    #expect(await journal.backPage(2026, today: World.today).clues.count == 3)
    #expect(
      journal.yearBefore(2026, today: World.today) == 2025
        && journal.yearBefore(2024, today: World.today) == 2026)
    await journal.stop()
  }

  @Test func whereOneIs() async throws {
    let phone = Phone(server: WorldServer(World.board))
    defer { phone.away() }
    let towns = URL(fileURLWithPath: #filePath).resolvingSymlinksInPath()
      .deletingLastPathComponent()
      .appendingPathComponent("../../../apps/web/public/geo/places.bin").standardized
    guard FileManager.default.fileExists(atPath: towns.path) else { return }
    let journal = Journal(
      in: phone.folder, vault: phone.vault, towns: towns, transport: phone.server)
    try await journal.connect(try #require(World.account))
    #expect(await eventually { journal.isWhole })
    #expect(!journal.wantsSpot)
    journal.set(.place(true))
    await journal.settled()
    #expect(journal.wantsSpot)
    // Printed just before iOS says where the phone is: a place of the owner's near by gives its name.
    let one = try await journal.print("Somewhere.")
    await journal.isAt(55.93661, -3.19321, accuracy: 12)
    await journal.settled()
    #expect(journal.whereabouts == "Home" && journal.thought(one.id)?.place == "Home")
    // Somewhere new: a place is made, before the thought that names it.
    await journal.isAt(40.6872, -73.9418, accuracy: 30)
    let two = try await journal.print("Far away.")
    #expect(journal.thought(two.id)?.place?.contains("New York") == true)
    #expect(await eventually { journal.waiting == 0 && journal.refused == 0 })
    #expect(phone.server.row(two.id)?["place_id"]?.text == journal.thought(two.id)?.placeID)
    await journal.stop()
  }

  @Test func outAndIn() async throws {
    let phone = Phone(server: WorldServer(World.board))
    defer { phone.away() }
    let journal = try await phone.connected()
    #expect(await eventually { journal.isWhole })
    let out = try await journal.export()
    #expect(out.thoughts == World.board.count)
    let file = Incoming.File(
      name: out.file.lastPathComponent, data: try Data(contentsOf: out.file), modified: World.now)
    let same = await Incoming.read([file])
    #expect(try await journal.bringIn(same) == .init(added: 0, already: World.board.count))
    let notes = await Incoming.read([
      .init(name: "a.md", data: Data("# 2020-01-02\none\n\ntwo".utf8), modified: World.now)
    ])
    var steps: [Int] = []
    #expect(try await journal.bringIn(notes) { done, _ in steps.append(done) }.added == 2)
    #expect(steps == [0, 2])
    #expect(await eventually { journal.count(on: Day(year: 2020, month: 1, day: 2)) == 2 })
    #expect(try await journal.bringIn(notes).already == 2)
    await journal.stop()
  }

  /// Two phones, each doing what comes to its owner's mind, while the way to the server breaks in every way it can. In
  /// the end all three have the same, and nothing that was printed is missing or there twice.
  @Test(arguments: Array(1...6)) func nothingIsLost(_ seed: UInt32) async throws {
    var state = seed &* 7919
    func next(_ below: Int) -> Int {
      state = state &* 1_103_515_245 &+ 12345
      return Int(state >> 16 & 0x7FFF) % below
    }
    let server = WorldServer(World.board)
    let phones = [Phone(server: server), Phone(server: server)]
    defer { for phone in phones { phone.away() } }
    var apps = [try await phones[0].connected(), try await phones[1].connected()]
    #expect(await eventually { apps.allSatisfy(\.isWhole) })
    var printed: Set<String> = []
    var purged: Set<String> = []
    for step in 0..<120 {
      let at = next(2)
      let app = apps[at]
      let some = app.book.all
      let trash = app.book.trash
      switch next(12) {
      case 0...3: printed.insert(try await app.print("Thought \(seed) \(step).").id)
      case 4, 5: try? await app.correct(some[next(some.count)].id, "Corrected \(step).")
      case 6: app.throwAway(some[next(some.count)].id)
      case 7: if !trash.isEmpty { app.bringBack(trash[next(trash.count)].id) }
      case 8: app.lead(some[next(some.count)].id, next(3) > 0)
      case 9:
        if !trash.isEmpty {
          purged.insert(trash[0].id)
          app.purge(trash[0].id)
        }
      case 10:
        let how = next(6)
        server.fails {
          $0 = .init()
          switch how {
          case 0: $0.isAway = true
          case 1: $0.losesAnswers = true
          case 2: $0.status = 502
          case 3: $0.takes = .milliseconds(60)
          case 4: $0.hasNoLive = true
          default: break
          }
        }
      default:
        // It is closed and opened again.
        await app.settled()
        await app.stop()
        apps[at] = phones[at].app()
        await apps[at].opened()
      }
      if next(4) == 0 { try await Task.sleep(for: .milliseconds(next(40))) }
    }
    server.fails { $0 = .init() }
    for app in apps { await app.settled() }
    for app in apps { _ = await app.tryNow() }
    #expect(await eventually(40) { apps.allSatisfy { $0.waiting == 0 } })
    func words(_ app: Journal) -> [String] { app.book.all.map(\.body).sorted() }
    #expect(
      await eventually { apps.allSatisfy { words($0) == server.bodies } },
      "\(server.bodies.count), \(apps.map { $0.book.count })")
    for app in apps {
      #expect(app.book.trash.count == apps[0].book.trash.count)
      for day in app.book.days {
        #expect(app.front(day).lead?.id == apps[0].front(day).lead?.id)
        #expect(app.book.thoughts(on: day).count(where: \.pinned) <= 1)
      }
    }
    for id in printed.subtracting(purged) { #expect(server.row(id) != nil) }
    for app in apps { await app.stop() }
  }

  @Test func outside() async throws {
    let journal = World.journal()
    let open = journal.outside(isLocked: false, today: World.today)
    #expect(open.count == 4 && open.lead?.words == World.lead && open.squares.count == 365)
    #expect(open.yearAgo[World.today]?.day == Day(year: 2025, month: 12, day: 31))
    #expect(open.count(on: World.today + 1) == 0 && open.squares(on: World.today + 1).count == 1)
    let locked = journal.outside(isLocked: true, today: World.today)
    #expect(locked.lead?.words == "" && locked.lead?.place == nil && locked.count == 4)
    #expect(try JSONDecoder().decode(Outside.self, from: JSONEncoder().encode(open)) == open)
  }

  @Test func contentsThatAreOnlyShown() async throws {
    let journal = World.journal()
    let id = World.board[1].id
    journal.lead(id, true)
    #expect(journal.front(World.today).lead?.id == id)
    journal.throwAway(id)
    #expect(journal.front(World.today).count == 3 && journal.book.trashed == 1)
    journal.bringBack(id)
    try await journal.correct(id, "Zucchini.")
    #expect(journal.thought(id)?.revision == 2)
    #expect(try await journal.versions(of: id).count == 1)
    _ = try await journal.print("One more.", at: World.now)
    #expect(journal.count(on: World.today) == 5)
    #expect(await journal.find("zucchini").total == 1)
    #expect(try await journal.asks?.tokens().count == 3)
  }
}
