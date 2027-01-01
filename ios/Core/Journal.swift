import Foundation
import Observation
import Wire

/// Everything the pages show and do. Reading is at once, from memory; what one does is on the phone for good first, and
/// goes to the server when it can.
///
///     let journal = Journal(in: folder, vault: Standards.shared, towns: list)
///     journal.start()
@MainActor @Observable
public final class Journal {
  // MARK: What there is to show

  public private(set) var book = Book()
  /// The store was read once: what is there is on the pages.
  public private(set) var isRead = false
  /// All of the server's thoughts are here: the first sync is over.
  public private(set) var isWhole = false
  /// The first papers on their way.
  public private(set) var bringing: Bringing?
  public private(set) var preferences = Preferences()
  /// How many changes are not sent yet.
  public private(set) var waiting = 0
  public private(set) var refused = 0
  public private(set) var account: Account?
  public private(set) var server = ServerFacts()
  /// iOS has a network.
  public private(set) var hasSignal = true
  public private(set) var reached = Reach.State.unknown
  /// The server answered last, or nobody knows yet: nothing is said of it.
  public var isReached: Bool { reached != .noSignal && reached != .notAnswering }
  /// How many changes were sent since the app began: ink runs along the rule for each.
  public private(set) var sent = 0
  /// Came from elsewhere and is to have a light around it. Another number: another light.
  public private(set) var lit: Lit?
  public struct Lit: Equatable, Sendable {
    public let count: Int
    public let ids: Set<String>
  }
  /// The index for finding is being made, and how many are in it.
  public private(set) var indexed: Int?
  public var isIndexing: Bool { indexed != nil }
  /// Where one is, by name, as the quiet line says it.
  public private(set) var whereabouts: String?

  /// What Feed says by itself. One listener.
  @ObservationIgnored public let news: AsyncStream<News>
  @ObservationIgnored private let say: AsyncStream<News>.Continuation

  /// What is being read: nothing from elsewhere moves it.
  @ObservationIgnored public var reading = Reading.nothing {
    didSet { if reading != oldValue { letIn(light: false) } }
  }
  /// The page that is read, as it was before something came.
  private var held: [Day: [Thought]] = [:]
  @ObservationIgnored private var heldIDs: Set<String> = []

  // MARK: Its parts

  @ObservationIgnored private let folder: URL
  @ObservationIgnored private let vault: any Vault
  @ObservationIgnored private let counted: Counted
  @ObservationIgnored private let towns: URL?
  @ObservationIgnored private var keeper: Keeper?
  @ObservationIgnored private var opening: Task<Void, Never>?
  @ObservationIgnored private var named: Towns?
  @ObservationIgnored private var spot: (at: Date, Spot)?
  @ObservationIgnored private var stamped: [(id: String, at: Date)] = []
  /// Contents that are only shown: a step, a test, a preview. Nothing is written and nobody is asked.
  @ObservationIgnored private let isShown: Bool
  @ObservationIgnored private var shownVersions: [String: [Version]] = [:]

  /// `folder` is Feed's own and goes with `disconnect`. `towns`: the file with the names of places.
  public init(
    in folder: URL, vault: some Vault, towns: URL? = nil, transport: any Transport = Network()
  ) {
    (news, say) = AsyncStream.makeStream()
    self.folder = folder
    self.vault = vault
    self.towns = towns
    counted = Counted(transport)
    isShown = false
    account = Account.kept(in: vault)
    server = Self.facts(in: folder) ?? ServerFacts()
    drafts = Drafts(in: folder)
  }

  /// Contents made for a step or a picture.
  public struct Shown: Sendable {
    public var thoughts: [Thought] = []
    public var places: [Place] = []
    public var preferences = Preferences()
    public var account: Account?
    public var server = ServerFacts(version: "3.0.0")
    public var hasSignal = true
    public var reached = Reach.State.fine
    public var bringing: Bringing?
    public var draft: Draft?
    public var corrections: [String: Draft] = [:]
    public var versions: [String: [Version]] = [:]
    public var ledger = Ledger()
    public var whereabouts: String?
    /// How many changes wait. Nil: as many as thoughts say so of themselves.
    public var waiting: Int?
    /// The store could not be opened; or a newer app wrote it, with so many changes that wait.
    public var isBroken = false
    public var isTooOld: Int?
    public init() {}
  }
  /// `transport` answers for the server: what Settings asks for goes there.
  public init(showing it: Shown, transport: any Transport) {
    (news, say) = AsyncStream.makeStream()
    folder = FileManager.default.temporaryDirectory.appendingPathComponent(
      "feed-shown-\(UUID().uuidString)")
    vault = NoVault()
    towns = nil
    counted = Counted(transport)
    counted.write { $0 = it.ledger }
    isShown = true
    drafts = Drafts(in: nil)
    drafts.page = it.draft
    drafts.corrections = it.corrections
    shownVersions = it.versions
    account = it.account
    server = it.server
    hasSignal = it.hasSignal
    reached = it.hasSignal ? it.reached : .noSignal
    bringing = it.bringing
    preferences = it.preferences
    whereabouts = it.whereabouts
    book.take(places: it.places)
    book.take(
      it.thoughts.map { thought in
        var one = thought
        if let id = thought.placeID { one.place = book.place(id)?.name ?? thought.place }
        return one
      })
    waiting = it.waiting ?? it.thoughts.count(where: \.waits)
    refused = it.thoughts.count { $0.refused != nil }
    isRead = true
    isWhole = it.bringing == nil
    isBroken = it.isBroken
    isTooOld = it.isTooOld
  }

  /// Reads what is there, and goes on with the server. It comes back at once.
  public func start() {
    guard !isShown, account != nil, opening == nil else { return }
    opening = Task { await open() }
  }

  /// iOS can begin the app before the iPhone was unlocked for the first time: then neither the account nor the store could
  /// be read. Asked as the app comes to the front. Whether there is an account that was not known before.
  @discardableResult public func wakes() -> Bool {
    guard !isShown else { return false }
    let found = account == nil ? Account.kept(in: vault) : nil
    if let found {
      account = found
      server = Self.facts(in: folder) ?? server
    }
    start()
    return found != nil
  }

  /// The same without an account: then nobody is asked.
  private func read() async {
    if opening == nil { opening = Task { await open() } }
    await opening?.value
  }

  /// For whoever has to wait for it: an intent, a test.
  public func opened() async {
    start()
    await opening?.value
  }

  private var store: URL { folder.appendingPathComponent("thoughts.shelf") }

  private func open() async {
    Self.forgetExports()
    do {
      try Files.makeFolder(folder)
      let shelf = try await Self.shelf(at: store)
      let keeper = Keeper(shelf, counted) { [weak self] told in await self?.took(told) }
      await keeper.open()
      self.keeper = keeper
      if isBroken { isBroken = false }
      await takeInHeld()
      isRead = true
      if let account { await keeper.goOn(connection(account)) }
    } catch Shelf.Wrong.newer(let waiting, _) {
      // (A newer Feed wrote it, and this one was put back.)
      isTooOld = waiting.count
    } catch {
      isBroken = true
    }
  }
  /// The store was written by a newer version of the app, with so many changes that are not sent. Update the app, or
  /// `startAnew()`.
  public private(set) var isTooOld: Int?
  /// The store could not be opened at all: the disk is full, say. `start()` tries again.
  public private(set) var isBroken = false { didSet { if isBroken { opening = nil } } }

  @concurrent private static func shelf(at file: URL) async throws -> Shelf {
    try Shelf.open(at: file)
  }
  /// Goes on without the newer file, which stays beside and comes back with the newer app.
  public func startAnew() throws {
    try Shelf.putAside(at: store)
    isTooOld = nil
    opening = nil
    start()
  }

  private func connection(_ account: Account) -> Connection {
    Connection(address: account.address, token: account.token, transport: counted)
  }

  private func took(_ told: Told) {
    switch told {
    case .kept(let kept, let moved): took(kept, moved)
    case .reach(let state): if reached != state { reached = state }
    case .news(let news): say.yield(news)
    case .sent(let many): sent += many
    case .indexing(let many): indexed = many
    }
  }

  private func took(_ kept: Kept, _ moved: Moved) {
    hold(kept.book, moved)
    book = kept.book
    if preferences != kept.preferences { preferences = kept.preferences }
    if waiting != kept.waiting { waiting = kept.waiting }
    if refused != kept.refused { refused = kept.refused }
    if bringing != kept.bringing { bringing = kept.bringing }
    if isWhole != kept.isWhole { isWhole = kept.isWhole }
    newest = kept.newest
    for day in held.keys where moved.isNothing {
      // One's own deeds are seen on a page that is held, too.
      held[day] = held[day]?.compactMap { heldIDs.contains($0.id) ? $0 : book.thought($0.id) }
        .filter { $0.deletedAt == nil }
      let known = Set(held[day]?.map(\.id) ?? [])
      let own = book.thoughts(on: day).filter { !known.contains($0.id) && !heldIDs.contains($0.id) }
      if !own.isEmpty { held[day] = ((held[day] ?? []) + own).sorted(by: Book.isBefore) }
    }
  }
  /// The newest thought that waits to be sent.
  public private(set) var newest: String?

  /// What came from elsewhere moves nothing that is being read.
  private func hold(_ new: Book, _ moved: Moved) {
    guard !moved.isNothing else { return }
    let all = moved.new.union(moved.changed)
    switch reading {
    case .story(let id):
      if moved.thrown.contains(id) { say.yield(.thrownAway(id: id)) }
      if !all.isEmpty { light(all) }
    case .paper(let day):
      let was = held[day] ?? book.thoughts(on: day)
      let now = new.thoughts(on: day)
      let touched = all.union(moved.thrown)
      let here = Set(was.map(\.id)).union(now.map(\.id)).intersection(touched)
      if here.isEmpty || was.isEmpty {
        if !all.isEmpty { light(all) }
      } else {
        held[day] = was
        heldIDs.formUnion(here)
        say.yield(.more(new: heldIDs.subtracting(was.map(\.id)).intersection(now.map(\.id)).count))
        light(all.subtracting(here))
      }
    default: if !all.isEmpty { light(all) }
    }
  }
  private func light(_ ids: Set<String>) {
    guard !ids.isEmpty else { return }
    lit = Lit(count: (lit?.count ?? 0) + 1, ids: ids)
  }
  /// *Show*: what came takes its place, with a light around it.
  public func letIn() { letIn(light: true) }
  private func letIn(light: Bool) {
    guard !held.isEmpty else { return }
    held = [:]
    if light { self.light(heldIDs) }
    heldIDs = []
  }
  /// Something from elsewhere waits behind a message.
  public var isHeld: Bool { !held.isEmpty }

  // MARK: Reading

  public func front(_ day: Day) -> Front { Book.front(day, held[day] ?? book.thoughts(on: day)) }
  public func thought(_ id: String) -> Thought? { book.thought(id) }
  public func count(on day: Day) -> Int { held[day]?.count ?? book.thoughts(on: day).count }

  /// What answers a question, newest first. The first time it makes the index (`isIndexing`).
  public func find(_ question: String) async -> Found {
    if let keeper { return await keeper.find(question) }
    let all = book.all
    return await Task.detached {
      let query = Query(question)
      return Found(
        question: question, ids: query.isEmpty ? [] : Index(all).ids(query), query: query)
    }.value
  }
  /// Some of them, with what to mark. One that is gone since is left out.
  public func hits(_ found: Found, from: Int = 0, count: Int = 40) -> [Hit] {
    found.ids.dropFirst(from).prefix(count).compactMap { id in
      book.thought(id).flatMap { $0.deletedAt == nil ? Hit($0, for: found.query) : nil }
    }
  }
  /// The index, before one asks.
  public func readyToFind() async { await keeper?.ready() }

  /// A year as a crossword, and its three clues of today.
  public func backPage(_ year: Int, today: Day = .today()) async -> BackPage {
    let book = book
    return await Task.detached {
      BackPage(year: year, thoughts: book.thoughts(in: year), today: today)
    }.value
  }
  /// The nearest earlier year with thoughts, and round again to this one.
  public func yearBefore(_ year: Int, today: Day = .today()) -> Int {
    book.older(than: Day(year: year, month: 1, day: 1))?.year ?? today.year
  }

  /// What a thought said before, the oldest first. From the phone where it is, else from the server, and then kept.
  public func versions(of id: String) async throws(Trouble) -> [Version] {
    guard let thought = book.thought(id) else { return [] }
    if isShown { return shownVersions[id] ?? [] }
    let file = versionsFolder.appendingPathComponent("\(Address.part(id)).json")
    let kept =
      (try? Data(contentsOf: file)).flatMap {
        try? JSONDecoder().decode([Version].self, from: $0)
      } ?? []
    // (as many as it has been corrected, and one more for what was written elsewhere)
    if !kept.isEmpty, kept.count >= thought.revision - 1, !thought.conflict || thought.waits {
      return kept
    }
    guard let account else { return kept }
    do {
      let (body, _) =
        try await connection(account).read(
          "thoughts/\(Address.part(id))/revisions", etag: nil) ?? (Data(), nil)
      guard let list = JSON(parsing: body)?["revisions"]?.list else { throw Trouble.notUnderstood }
      let found = list.compactMap { one -> Version? in
        guard let revision = one["revision"]?.int, let text = one["body"]?.text,
          let at = one["written_at"]?.text.flatMap(Moment.init),
          let until = one["replaced_at"]?.text.flatMap(Moment.init)
        else { return nil }
        return Version(revision: Int(revision), body: text, writtenAt: at, until: until)
      }
      Files.write(found, to: file)
      return found
    } catch {
      if kept.isEmpty { throw error as? Trouble ?? .notUnderstood }
      return kept
    }
  }

  /// A drawing of an earlier Feed, as SVG: kept for good once it was fetched. Nil while it is only on the server.
  public func drawing(_ id: String) async -> Data? {
    let file = folder.appendingPathComponent("drawings/\(Address.part(id)).svg")
    if let data = try? Data(contentsOf: file) { return data }
    guard let account,
      let found = try? await connection(account).read(
        "sketches/\(Address.part(id))", ["format": "svg"], etag: nil)
    else { return nil }
    if !isShown { Files.write(found.body, to: file) }
    return found.body
  }

  // MARK: Doing

  /// It is on the phone for good when this comes back, and the draft is gone with it. Fails only where nothing can be
  /// written any more: the words are still the draft then.
  @discardableResult
  public func print(_ text: String, at now: Moment = .now()) async throws -> Thought {
    let id = drafts.page?.id ?? UUID7.make(now)
    let zone = TimeZone.current.identifier
    let spot = spotNow()
    if let keeper {
      try await keeper.act(.print(id: id, text, at: now, zone: zone, spot))
    } else if isShown {
      try act(.print(id: id, text, at: now, zone: zone, spot))
    } else {
      // The store is still being read: a file of its own, which it takes in.
      try Files.keep(
        Printed(id: id, text: text, at: now, zone: zone, spot: spot),
        to: folder.appendingPathComponent("printed/\(id).json"))
    }
    if spot == nil, preferences.place { stamped.append((id, now.date)) }
    drafts.page = nil
    return book.thought(id) ?? Thought(id: id, body: text, writtenAt: now, zone: zone, waits: true)
  }
  struct Printed: Codable, Sendable {
    let id: String
    let text: String
    let at: Moment
    let zone: String
    let spot: Spot?
  }
  private func takeInHeld() async {
    let all = folder.appendingPathComponent("printed")
    let names = (try? FileManager.default.contentsOfDirectory(atPath: all.path)) ?? []
    for name in names.sorted() where name.hasSuffix(".json") {
      let file = all.appendingPathComponent(name)
      guard let data = try? Data(contentsOf: file),
        let it = try? JSONDecoder().decode(Printed.self, from: data), let keeper
      else { continue }
      do {
        try await keeper.act(.print(id: it.id, it.text, at: it.at, zone: it.zone, it.spot))
        try? FileManager.default.removeItem(at: file)
      } catch { continue }  // (it stays, for the next time)
    }
    // A draft that was printed as the app ended.
    if let id = drafts.page?.id, book.has(id) { drafts.page = nil }
  }
  /// What the share sheet and Siri left for the app.
  public func takeIn(tray: [Left]) async throws {
    for one in tray {
      if let keeper {
        try await keeper.act(.print(id: one.id, one.text, at: one.at, zone: one.zone, nil))
      } else if !isShown {
        try Files.keep(
          Printed(id: one.id, text: one.text, at: one.at, zone: one.zone, spot: nil),
          to: folder.appendingPathComponent("printed/\(one.id).json"))
      }
    }
  }
  /// A thought that was printed outside the app. Taken in twice it is there once.
  public struct Left: Codable, Hashable, Sendable {
    public let id: String
    public let text: String
    public let at: Moment
    public let zone: String
    public init(_ text: String, at: Moment = .now(), zone: String = TimeZone.current.identifier) {
      id = UUID7.make(at)
      self.text = text
      self.at = at
      self.zone = zone
    }
  }

  /// `revision`: the one it was begun from. Comes back when it is on the phone.
  public func correct(_ id: String, _ text: String, from revision: Int? = nil) async throws {
    if let was = book.thought(id), was.body != text, was.refused == nil, !isShown {
      // What it said is kept here, too, so that it is there with no signal.
      let file = versionsFolder.appendingPathComponent("\(Address.part(id)).json")
      var all =
        (try? Data(contentsOf: file)).flatMap {
          try? JSONDecoder().decode([Version].self, from: $0)
        } ?? []
      if all.count == was.revision - 1 {
        all.append(
          Version(revision: was.revision, body: was.body, writtenAt: was.writtenAt, until: .now()))
        Files.write(all, to: file)
      }
    } else if isShown, let was = book.thought(id) {
      shownVersions[id, default: []].append(
        Version(revision: was.revision, body: was.body, writtenAt: was.writtenAt, until: .now()))
    }
    if let keeper {
      try await keeper.act(.correct(id: id, text, from: revision))
    } else if isShown {
      try act(.correct(id: id, text, from: revision))
    }
    drafts.corrections[id] = nil
  }

  /// It leads its day; or no longer, and the newest does.
  public func lead(_ id: String, _ leads: Bool) { does(.lead(id: id, leads)) }
  /// Kept for thirty days.
  public func throwAway(_ id: String) { does(.throwAway(id: id)) }
  public func bringBack(_ id: String) { does(.bringBack(id: id)) }
  /// For good.
  public func purge(_ id: String) { does(.purge(id: id)) }
  public func rename(_ place: String, _ name: String) { does(.rename(place: place, name)) }
  /// Where it is is forgotten. Its name stays.
  public func forget(_ place: String) { does(.forget(place: place)) }
  public func set(_ one: Preference) {
    if case .place(false) = one {
      spot = nil
      whereabouts = nil
    }
    does(.set(one))
  }

  @ObservationIgnored private var doing: Task<Void, Never>?
  /// One after another, in the order they were pressed.
  private func does(_ deed: Deed) {
    if isShown {
      try? act(deed)
      return
    }
    let before = doing
    doing = Task {
      await before?.value
      do { try await keeper?.act(deed) } catch is DeedWrong {} catch { isFull += 1 }
    }
  }
  /// How often something could not be written down, because there is no room left: *No room left.*
  public private(set) var isFull = 0
  /// Once everything that was pressed is on the phone.
  public func settled() async { await doing?.value }

  /// The same, on contents that are only shown.
  private func act(_ deed: Deed) throws {
    let doing = try Doing(deed, in: book)
    for touch in doing.changes.flatMap(\.touches) where touch.fields?.isEmpty != true {
      switch touch.table {
      case Table.thoughts:
        guard let fields = touch.fields else {
          book.take([], gone: [touch.row])
          continue
        }
        let old = book.thought(touch.row)
        guard
          var new = Thought(id: touch.row, row: (old?.row ?? [:]).merging(fields) { $1 })
        else { continue }
        new.place = new.placeID.flatMap { book.place($0)?.name } ?? old?.place
        new.waits = !isReached
        new.isReply = old?.isReply ?? false
        book.take([new])
      case Table.places:
        let old = book.place(touch.row)
        if let fields = touch.fields,
          let new = Place(id: touch.row, row: (old?.row ?? [:]).merging(fields) { $1 })
        {
          book.take(places: [new])
        }
      default:
        if case .set(let one) = deed { preferences.take(one) }
      }
    }
    if isReached { sent += doing.changes.count } else { waiting += doing.changes.count }
  }

  /// What an export is made of.
  func outgoing() async -> Outgoing {
    if let keeper { return await keeper.outgoing() }
    return Outgoing(
      rows: Dictionary(uniqueKeysWithValues: book.all.map { ($0.id, $0.row) }),
      places: Dictionary(uniqueKeysWithValues: book.places.map { ($0.id, $0.name) }), cards: [:])
  }
  var versionsFolder: URL { folder.appendingPathComponent("versions") }

  // MARK: Drafts

  @ObservationIgnored private let drafts: Drafts
  /// What is on the blank page and not printed. Set at each letter; written 250 ms after the last.
  public var draft: Draft? {
    get { drafts.page }
    set { drafts.page = newValue }
  }
  /// A correction that was begun.
  public func correction(of id: String) -> Draft? { drafts.corrections[id] }
  public func keep(_ draft: Draft?, for id: String) { drafts.corrections[id] = draft }

  // MARK: Where one is

  /// iOS said where the phone is. Ask it when a page to write on comes, for as long as `preferences.place` is on and it
  /// was switched on here; a fix of the last ten minutes is good.
  public func isAt(_ latitude: Double, _ longitude: Double, accuracy: Double?, at: Date = Date())
    async
  {
    let towns = towns
    if named == nil, let towns {
      named = await Task.detached {
        (try? Data(contentsOf: towns)).flatMap { try? Towns(packed: $0) }
      }
      .value
    }
    guard let named else { return }
    let name = await Task.detached { named.name(latitude, longitude) }.value
    let new = Spot(latitude: latitude, longitude: longitude, accuracy: accuracy, name: name)
    spot = (at, new)
    whereabouts = book.nearest(latitude, longitude)?.name ?? name
    // Those that were printed up to thirty seconds before it are completed by it, and no others.
    let now = Date()
    for one in stamped where now.timeIntervalSince(one.at) <= 30 && now >= one.at {
      does(.locate(id: one.id, new))
    }
    stamped = []
  }
  /// Whether iOS is to be asked now.
  public var wantsSpot: Bool {
    preferences.place && (spot.map { Date().timeIntervalSince($0.at) > 300 } ?? true)
  }
  private func spotNow() -> Spot? {
    guard preferences.place, let spot, Date().timeIntervalSince(spot.at) <= 600 else { return nil }
    return spot.1
  }

  // MARK: The server

  /// What Settings asks for.
  public var asks: Server? { account.map { Server(connection($0)) } }
  public var takesProof: Bool { server.takesProof }

  /// Whether a Feed is there, and how far it is. The token never goes along.
  public func look(at address: Address) async throws(NotThisOne) -> ServerFacts {
    var limits = Connection.Limits()
    limits.read = .seconds(10)
    let connection = Connection(
      address: address, token: nil, transport: counted, limits: limits)
    _ = try await connection.instance(of: "Feed")
    do { return try await Server(connection).facts() } catch { throw .trouble(error) }
  }
  public func setup(_ address: Address) -> Setup {
    Setup(connection: Connection(address: address, token: nil, transport: counted))
  }

  public enum NotConnected: Error, Equatable, Sendable {
    case trouble(Trouble)
    /// It is another journal than the one on the phone, where so many changes wait for the old one: `leaving: true` lets
    /// them go.
    case another(waiting: Int)
    /// The phone could not keep it: its keychain or its disk refused.
    case notKept
  }
  /// Takes this account: the first page of its thoughts is the answer. What is on the phone stays when it is the same
  /// journal, as after a token was stopped. What was written for one journal never goes to another: which one it is, is
  /// known before anything is sent, and a phone that cannot be emptied keeps the account it had.
  public func connect(_ new: Account, leaving: Bool = false) async throws(NotConnected) {
    if isShown {
      account = new
      return
    }
    let facts: ServerFacts
    do {
      _ = try await connection(new).read("sync/pull", ["limit": "1"], etag: nil)
      facts = try await Server(connection(new)).facts()
    } catch { throw .trouble(error) }
    // (Without an account the shelf may still have thoughts: a phone that came from a backup has no keychain. It is only
    // read here, and goes on with no server.)
    await read()
    await settled()
    guard keeper != nil else { throw .notKept }
    if server.journal == nil || server.journal != facts.journal {
      let unsent = unsent
      if unsent > 0, !leaving { throw .another(waiting: unsent) }
      // (what is on the blank page was given to no journal yet)
      let page = drafts.page
      do { try await empty() } catch {
        await goBack()
        throw .notKept
      }
      drafts.page = page
    }
    guard new.keep(in: vault) else {
      await goBack()
      throw .notKept
    }
    account = new
    server = facts
    Files.write(facts, to: folder.appendingPathComponent("server.json"))
    if let keeper { await keeper.goOn(connection(new)) } else { await opened() }
    if keeper == nil { throw .notKept }
  }
  /// The shelf as it is, with the account there was.
  private func goBack() async {
    await letGo()
    if account != nil { Files.write(server, to: folder.appendingPathComponent("server.json")) }
    await read()
  }

  private static func facts(in folder: URL) -> ServerFacts? {
    (try? Data(contentsOf: folder.appendingPathComponent("server.json"))).flatMap {
      try? JSONDecoder().decode(ServerFacts.self, from: $0)
    }
  }
  /// What the server says of itself now: it may be newer than it was.
  public func readServer() async {
    guard let asks, var facts = try? await asks.facts() else { return }
    // (one that does not say which journal it is, is no other for that)
    if facts.journal == nil { facts.journal = server.journal }
    if facts != server { server = facts }
    if !isShown { Files.write(facts, to: folder.appendingPathComponent("server.json")) }
  }

  /// Takes everything of Feed's off the phone. With the web app's passcode the token is stopped first, and where that
  /// fails nothing is done; without it the token goes on working.
  public func disconnect(passcode: String?) async throws(Trouble) {
    if let passcode, let asks {
      do {
        try await asks.signOut(passcode: passcode)
      } catch Trouble.signedOut {
        // (it is stopped already)
      } catch { throw error }
    }
    if isShown {
      account = nil
      return
    }
    do { try await empty() } catch {
      await goBack()
      throw .notKept
    }
    Account.forget(in: vault)
    account = nil
    server = ServerFacts()
  }

  /// What would be lost if the phone was emptied now: changes that wait or were refused, and corrections that were begun.
  public var unsent: Int { waiting + refused + drafts.corrections.count }

  private func empty() async throws {
    try await keeper?.leave()
    Self.forgetExports()
    keeper = nil
    opening = nil
    (book, held, heldIDs) = (Book(), [:], [])
    (waiting, refused, bringing, newest, isWhole, isRead) = (0, 0, nil, nil, false, false)
    preferences = Preferences()
    drafts.forget()
    for name in ["versions", "drawings", "printed", "server.json"] {
      try? FileManager.default.removeItem(at: folder.appendingPathComponent(name))
    }
  }

  // MARK: Signal and sight

  /// iOS says whether there is a network.
  public func signal(_ has: Bool) {
    hasSignal = has
    if isShown {
      reached = has ? .fine : .noSignal
      return
    }
    Task { await keeper?.signal(has) }
  }
  /// The app is in front, or left: what is written goes to the disk at once then.
  public func sight(_ inFront: Bool) {
    if !inFront { drafts.write() }
    Task { await keeper?.sight(inFront) }
  }
  /// *Try now*: whether the server answers.
  public func tryNow() async -> Bool { isShown ? isReached : await keeper?.tryNow() ?? false }
  /// In the background: sends what waits, and brings what is new.
  public func refresh() async {
    await opened()
    await keeper?.refresh()
  }
  /// What goes over the wire, now. Looked at once a second, only while it is seen.
  public var ledger: Ledger { counted.now }
  /// How much room the store takes, in bytes.
  public func room() async -> Int {
    let folder = folder
    return await Task.detached { Files.size(of: folder) }.value
  }
  /// For a test: the app ends. Whatever still runs of it lets go of the store first, as when a process ends.
  func stop() async {
    drafts.write()
    await letGo()
  }
  private func letGo() async {
    await keeper?.stop()
    weak let store = keeper?.shelf
    (keeper, opening) = (nil, nil)
    for _ in 0..<1000 where store != nil { try? await Task.sleep(for: .milliseconds(5)) }
    assert(store == nil, "the store is still held")
  }
}

extension Preferences {
  mutating func take(_ one: Preference) {
    switch one {
    case .theme(let it): theme = it
    case .locksAfter(let it): locksAfter = it
    case .place(let it): place = it
    case .closerNames(let it): closerNames = it
    case .weather(let it): weather = it
    }
  }
}

private struct NoVault: Vault {
  func data(for key: String) -> Data? { nil }
  func set(_ data: Data?, for key: String) -> Bool { true }
}
