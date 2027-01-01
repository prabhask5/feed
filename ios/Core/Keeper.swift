import Foundation
import Wire

/// What the pages are given when something is another: a whole, never a half.
struct Kept: Sendable {
  var book = Book()
  var preferences = Preferences()
  /// Changes that are not sent yet, and those the server would not take.
  var waiting = 0
  var refused = 0
  /// The newest thought that waits.
  var newest: String?
  var bringing: Bringing?
  /// Everything there is is here: the first sync is over.
  var isWhole = false
}

/// What came from elsewhere, and is not what one did here.
struct Moved: Sendable, Equatable {
  var new: Set<String> = []
  var changed: Set<String> = []
  var thrown: Set<String> = []
  var both: Set<String> = []
  var isNothing: Bool { new.isEmpty && changed.isEmpty && thrown.isEmpty && both.isEmpty }
}

enum Told: Sendable {
  case kept(Kept, Moved)
  case reach(Reach.State)
  case news(News)
  /// So many changes were taken: ink runs along the rule.
  case sent(Int)
  case indexing(Int?)
}

/// Keeps the thoughts on the phone and in step with the server, off the main thread: the shelf, what is sent, the live
/// line, and the book that is made of them. One for each account.
actor Keeper {
  typealias Tell = @Sendable (Told) async -> Void

  let shelf: Shelf
  private let counted: Counted
  private let tell: Tell
  private var connection: Connection?
  private var outbox: Outbox?
  private var live: Live?
  private var listening: [Task<Void, Never>] = []

  private(set) var book = Book()
  private var preferences = Preferences()
  private var waiting: [Change] = []
  private var refused: [Holding.Refused] = []
  /// Sent, and not seen in a pull yet: which thoughts they are about. What was done here is shown over the server's word
  /// until then, so one that is forgotten here too early hides for good what another device did since.
  private var landed: Set<String> = []
  /// What had landed before the app was opened is known to the shelf alone: the first pull reads all that it changes.
  private var isFresh = true
  private var marks: Row = [:]
  /// Thrown away before the server ever had them: for Undo.
  private var thrownHere: [String: Change] = [:]
  private var bringing: Bringing?

  private var index: Index?
  private var indexing: Task<Index, Never>?
  private var unindexed: Set<String> = []

  private var reach = Reach()
  private var hasSignal = true
  private var sentSince = 0
  private var isStopped = false
  private var isOver = false
  private var saidRefused: Set<String> = []
  private var saidBoth: Set<String> = []

  init(_ shelf: Shelf, _ counted: Counted, tell: @escaping Tell) {
    self.shelf = shelf
    self.counted = counted
    self.tell = tell
  }

  /// The form of a row. Another one: everything is asked for anew.
  private static let form: Int64 = 1

  // MARK: One after another

  private var isBusy = false
  private var line: [CheckedContinuation<Void, Never>] = []
  /// What changes the book is done one after another, or an older state of the shelf could come after a newer one.
  private func inTurn<T: Sendable>(_ work: () async throws -> T) async rethrows -> T {
    if isBusy {
      await withCheckedContinuation { line.append($0) }
    }
    isBusy = true
    defer {
      if line.isEmpty { isBusy = false } else { line.removeFirst().resume() }
    }
    return try await work()
  }

  // MARK: Reading

  /// Everything that is on the phone.
  func open() async {
    await inTurn {
      let now = await shelf.now
      take(now)
      marks = now.marks
      saidRefused = Set(refused.map(\.change.id))
      var all: [Thought] = []
      let rows = now.rows(Table.thoughts)
      all.reserveCapacity(rows.count)
      for (id, row) in rows { if let thought = Thought(id: id, row: row) { all.append(thought) } }
      var new = Book()
      new.take(places: now.rows(Table.places).compactMap { Place(id: $0, row: $1) })
      new.take(dressed(all, new))
      let lost = refused.flatMap { one in
        one.hasWords ? one.change.touches.filter { $0.table == Table.thoughts }.map(\.row) : []
      }
      book = new
      if !lost.isEmpty { read(Set(lost), now) }
      await say()
    }
  }

  private func take(_ now: Holding) {
    waiting = now.waiting
    refused = now.refused
    preferences = Preferences(row: now.rows(Table.settings)[Table.all])
  }

  /// With the names of their places, and what is to be said of them.
  private func dressed(_ thoughts: [Thought], _ book: Book) -> [Thought] {
    var waits: Set<String> = []
    for change in waiting {
      for touch in change.touches where touch.table == Table.thoughts { waits.insert(touch.row) }
    }
    return thoughts.map { thought in
      var it = thought
      it.place = thought.placeID.flatMap { book.place($0)?.name }
      it.waits = waits.contains(thought.id)
      it.refused = refused.last { $0.hasWords && $0.touches(thought.id) }.map {
        $0.message.contains("fd_thoughts_body_chk")
          ? "it is longer than 20,000 letters." : $0.message
      }
      return it
    }
  }

  /// Reads these again. What the server would not take stays as the owner wrote it.
  private func read(_ ids: Set<String>, _ now: Holding) {
    guard !ids.isEmpty else { return }
    let rows = now.rows(Table.thoughts)
    var new: [Thought] = []
    var gone: [String] = []
    for id in ids {
      var row = rows[id]
      for one in refused where one.hasWords && one.touches(id) {
        for touch in one.change.touches where touch.table == Table.thoughts && touch.row == id {
          if let fields = touch.fields { row = (row ?? [:]).merging(fields) { $1 } }
        }
      }
      // (and over that what was done since)
      if row != nil, refused.contains(where: { $0.touches(id) }) {
        for change in now.waiting {
          for touch in change.touches where touch.table == Table.thoughts && touch.row == id {
            row = touch.fields.map { (row ?? [:]).merging($0) { $1 } }
          }
        }
      }
      if let row, let thought = Thought(id: id, row: row) {
        new.append(thought)
      } else {
        gone.append(id)
      }
    }
    let dressed = dressed(new, book)
    book.take(dressed, gone: gone)
    if index != nil {
      for thought in dressed { index?.add(thought) }
      for id in gone { index?.remove(id) }
      if index?.waste ?? 0 > 0.5 { index = nil }
    } else {
      unindexed.formUnion(ids)
    }
  }

  private func say(_ moved: Moved = Moved()) async {
    let newest = waiting.last { $0.kind == "thought.create" }?.touches.first?.row
    await tell(
      .kept(
        Kept(
          book: book, preferences: preferences, waiting: waiting.count, refused: refused.count,
          newest: newest, bringing: bringing, isWhole: marks["whole"]?.bool == true), moved))
  }

  // MARK: Doing

  /// It is on the phone for good when this comes back.
  func act(_ deed: Deed) async throws {
    try await inTurn {
      var doing: Doing
      if case .bringBack(let id) = deed, let change = thrownHere.removeValue(forKey: id) {
        // The server never had it: it is printed anew.
        doing = Doing(again: change)
      } else {
        doing = try Doing(deed, in: book, refused: refused)
        if case .throwAway(let id) = deed,
          let never = refused.last(where: { $0.isCreate && $0.touches(id) })
        {
          thrownHere[id] = Doing(again: never.change, as: book.thought(id)).changes.first
        }
      }
      for change in doing.changes { try await shelf.did(change) }
      for id in doing.settles { try await shelf.seen(refused: id) }
      let now = await shelf.now
      let old = refused.filter { doing.settles.contains($0.change.id) }.map(\.change)
      await absorb(now, doing.changes + old)
    }
    await sendNow()
  }

  /// The shelf is another: what these touch, and whatever the outbox settled meanwhile, is read again and told.
  private func absorb(
    _ now: Holding, _ changes: [Change] = [], thoughts more: Set<String> = [],
    places also: [String] = [],
    moved: () -> Moved = { Moved() }
  ) async {
    let left = Set(now.waiting.map(\.id))
    let no = Set(now.refused.map(\.change.id))
    let gone = waiting.filter { !left.contains($0.id) }
    let taken = gone.filter { !no.contains($0.id) }
    take(now)
    for touch in taken.flatMap(\.touches) where touch.table == Table.thoughts {
      landed.insert(touch.row)
    }
    var thoughts = more
    var places = also
    for touch in (changes + gone).flatMap(\.touches) where touch.fields?.isEmpty != true {
      switch touch.table {
      case Table.thoughts: thoughts.insert(touch.row)
      case Table.places: places.append(touch.row)
      default: break
      }
    }
    if !places.isEmpty {
      let rows = now.rows(Table.places)
      let new = Set(places).compactMap { id in rows[id].flatMap { Place(id: id, row: $0) } }
      // (the index has the names of places on its thoughts)
      if new.contains(where: { new in book.place(new.id).map { $0.name != new.name } ?? false }) {
        index = nil
        indexing?.cancel()
        indexing = nil
      }
      book.take(places: new, gone: places.filter { rows[$0] == nil })
    }
    read(thoughts, now)
    await say(moved())
    if !taken.isEmpty {
      sentSince += taken.count
      counted.write {
        $0.taken += taken.count
        $0.takenAt = Date()
      }
      await tell(.sent(taken.count))
    }
    for one in refused where saidRefused.insert(one.change.id).inserted {
      if one.hasWords, let id = one.change.touches.first(where: { $0.table == Table.thoughts })?.row
      {
        await tell(.news(.refused(id: id)))
      } else {
        // None of the owner's words are in it: what is here goes back to what the server has.
        try? await shelf.seen(refused: one.change.id)
      }
    }
  }

  // MARK: Going on with a server

  func goOn(_ connection: Connection) async {
    guard !isOver else { return }
    self.connection = connection
    isStopped = false
    reach = Reach()
    if !hasSignal { _ = reach.signal(false, now: Date()) }
    for task in listening { task.cancel() }
    listening = []
    await live?.stop()
    let outbox = await shelf.outbox(
      most: 100, send: { [weak self] in try await self?.send($0) ?? [:] },
      drained: { [weak self] in await self?.pull($0) })
    self.outbox = outbox
    var rules = Live.Rules(lookWithout: .seconds(2))
    rules.lookAnyway = .seconds(30)
    let live = Live(connection, rules: rules)
    self.live = live
    let words = await live.words()
    let states = await outbox.states()
    let changes = await shelf.changes()
    listening = [
      Task { [weak self] in for await word in words { await self?.heard(word) } },
      Task { [weak self] in
        for await state in states where state.doing == .signedOut { await self?.stopped() }
      },
      Task { [weak self] in for await _ in changes { await self?.settled() } },
    ]
    await outbox.signedIn()
  }

  private func sendNow() async { if !isOver { await outbox?.now() } }

  private func send(_ changes: [Change]) async throws -> [String: Outbox.Answer] {
    guard let connection, hasSignal else { throw Trouble.noSignal }
    let body = JSON.object(["ops": .list(changes.map(\.body))]).data
    let answer = try await connection.act("POST", "sync/push", body: body)
    guard let results = JSON(parsing: answer)?["results"]?.list else { throw Trouble.notUnderstood }
    var out: [String: Outbox.Answer] = [:]
    for one in results {
      guard let id = one["op_id"]?.text else { continue }
      switch one["status"]?.text {
      case "applied", "replayed": out[id] = .taken
      case "refused":
        out[id] = .refused(
          .init(status: 422, code: one["code"]?.text ?? "", message: one["message"]?.text ?? ""))
      default: continue
      }
    }
    return out
  }

  /// The outbox wrote down what became of some.
  private func settled() async {
    await inTurn {
      let now = await shelf.now
      guard now.waiting.map(\.id) != waiting.map(\.id) || now.refused.count != refused.count else {
        return
      }
      await absorb(now)
    }
  }

  private func heard(_ word: Live.Word) async {
    guard !isOver else { return }
    let news = reach.heard(word, now: Date())
    switch word {
    case .ready(let data):
      counted.write { $0.isLive = true }
      await sendNow()
      await pullIfNewer(data)
    case .change(let data):
      counted.write {
        $0.heard += 1
        $0.heardAt = Date()
      }
      await pullIfNewer(data)
    case .look:
      if hasSignal, counted.now.isLive || lastPullWent { await pull() }
    case .lost, .resting, .signedOut: counted.write { $0.isLive = false }
    case .connecting, .other: break
    }
    await tell(.reach(reach.state))
    if case .signedOut = word { await stopped() } else if let news { await say(news) }
  }

  private func say(_ news: Reach.News) async {
    switch news {
    case .noSignal:
      sentSince = 0
      await tell(.news(.noSignal))
    case .notAnswering:
      sentSince = 0
      await tell(.news(.notAnswering))
    case .signedOut: await stopped()
    case .back:
      // What waited goes first, so that it can be said.
      for _ in 0..<30 where !waiting.isEmpty && !isOver {
        try? await Task.sleep(for: .milliseconds(100))
      }
      guard reach.state == .fine else { return }
      await tell(.news(.back(sent: sentSince)))
      sentSince = 0
    }
  }

  private func stopped() async {
    guard !isStopped, !isOver else { return }
    isStopped = true
    await live?.stop()
    counted.write { $0.isLive = false }
    await tell(.reach(.signedOut))
    await tell(.news(.stopped(waiting: waiting.count)))
  }

  // MARK: Pulling

  private var pulling: Task<Void, any Error>?
  private var pullsAgain = false
  private var lastPullWent = false

  private func pullIfNewer(_ data: Data) async {
    let seq = JSON(parsing: data)?["seq"]?.int ?? .max
    if marks["whole"]?.bool == true, let mine = marks["seq"]?.int, seq <= mine, landed.isEmpty {
      return
    }
    await pull()
  }

  /// Everything that is new, up to now. Asked while it runs, it runs once more.
  @discardableResult
  func pull(_ asked: Arrival.Asked? = nil) async -> Bool {
    guard connection != nil, !isOver, !isStopped else { return false }
    if let pulling {
      pullsAgain = true
      return (try? await pulling.value) != nil
    }
    let task = Task { try await self.pullAll(asked) }
    pulling = task
    var went = false
    do {
      try await task.value
      went = true
    } catch {
      if error as? Trouble == .signedOut { await stopped() }
    }
    pulling = nil
    lastPullWent = went
    if went, reach.state == .unknown || reach.state == .notAnswering { await tell(.reach(.fine)) }
    if pullsAgain {
      pullsAgain = false
      if went { return await pull() }
    }
    return went
  }

  private func pullAll(_ given: Arrival.Asked?) async throws {
    guard let connection else { return }
    await settled()
    // (what lands from here on may not be in this pull, and is waited for in the next)
    let known = landed
    let now = await shelf.asks()
    let asked = given ?? now
    let seen = asked == now ? known : []
    var first = true
    if marks["form"]?.int != Self.form { marks = [:] }
    if marks["whole"]?.bool != true {
      // The first sync, the newest thoughts first; or anew, where nothing says how far it was. Then what is not in it is
      // gone, and a pull that is cut off begins again.
      let anew = marks.isEmpty && (book.count > 0 || book.trashed > 0)
      var next: (at: String, id: String)?
      if let at = marks["before_at"]?.text, let id = marks["before_id"]?.text { next = (at, id) }
      var new: Row = ["form": .int(Self.form)]
      if bringing == nil { bringing = Bringing(here: anew ? 0 : book.count) }
      let counting = Task { try? await Server(connection).total() }
      defer { counting.cancel() }
      var isFirst = true
      var more = true
      while more {
        try Task.checkCancellation()
        var query = ["limit": next == nil ? "100" : "500"]
        if let next {
          query = ["limit": "500", "before_written_at": next.at, "before_id": next.id]
        }
        let page = try await page(connection, query)
        more = page.more && page.next != nil
        if isFirst, next == nil { new["seq"] = .int(page.seq ?? 0) }
        next = page.next ?? next
        if let next {
          new["before_at"] = .text(next.at)
          new["before_id"] = .text(next.id)
        }
        if !more { new["whole"] = true }
        bringing?.here += page.thoughts
        if let day = page.last { bringing?.at = day }
        if !more { bringing = nil }
        try await arrived(
          page,
          // (its last page is not the end of the pull: what was sent meanwhile comes with the next one)
          Arrival(
            asked: asked, anew: anew, isFirst: isFirst, isLast: anew && !more, rows: page.rows,
            gone: page.gone, marks: new), seen: seen, isNews: false)
        isFirst = false
        if let total = await counted(counting), bringing?.of == nil {
          bringing?.of = total
          if bringing != nil { await say() }
        }
      }
    }
    var more = true
    while more {
      try Task.checkCancellation()
      let since = marks["seq"]?.int ?? 0
      let page = try await page(connection, ["since": String(since), "limit": "500"])
      let seq = page.seq ?? since
      more = page.more && seq != since
      if seq == since, page.rows.isEmpty, page.gone.isEmpty, landed.isEmpty, !isFresh { return }
      try await arrived(
        page,
        Arrival(
          asked: asked, isFirst: first, isLast: !more, rows: page.rows, gone: page.gone,
          marks: ["seq": .int(seq)]), seen: seen, isNews: true)
      first = false
    }
  }

  /// The number, if it is there by now: nobody waits for it.
  private func counted(_ task: Task<Int?, Never>) async -> Int? {
    await withTaskGroup(of: Int?.self) { group in
      group.addTask { await task.value }
      group.addTask {
        try? await Task.sleep(for: .milliseconds(5))
        return nil
      }
      let found = await group.next() ?? nil
      group.cancelAll()
      return found
    }
  }

  private func page(_ connection: Connection, _ query: [String: String]) async throws -> Page {
    guard hasSignal else { throw Trouble.noSignal }
    guard let (body, _) = try await connection.read("sync/pull", query, etag: nil),
      let page = Page(body)
    else { throw Trouble.notUnderstood }
    return page
  }

  private func arrived(_ page: Page, _ arrival: Arrival, seen: Set<String>, isNews: Bool)
    async throws
  {
    try await inTurn {
      guard !isOver else { throw CancellationError() }
      let old = isFresh && arrival.isLast ? await shelf.now.rows(Table.thoughts) : nil
      try await shelf.arrived(arrival)
      let now = await shelf.now
      marks = now.marks
      var thoughts = Set((page.rows[Table.thoughts] ?? [:]).keys)
      thoughts.formUnion(page.gone[Table.thoughts] ?? [])
      let before = isNews ? thoughts.map { ($0, book.thought($0)) } : []
      if arrival.isLast {
        thoughts.formUnion(seen)
        landed.subtract(seen)
      }
      if let old {
        isFresh = false
        for (id, row) in now.rows(Table.thoughts) where old[id] != row { thoughts.insert(id) }
      }
      if arrival.anew, arrival.isLast {
        // (whatever was not in it is gone)
        let there = now.rows(Table.thoughts)
        thoughts.formUnion((book.all + book.trash).map(\.id).filter { there[$0] == nil })
      }
      await absorb(
        now, thoughts: thoughts,
        places: Array((page.rows[Table.places] ?? [:]).keys) + (page.gone[Table.places] ?? []),
        moved: { moved(before) })
      for (id, was) in before {
        guard let it = book.thought(id), it.conflict, was?.conflict != true,
          saidBoth.insert(id).inserted
        else { continue }
        await tell(.news(.bothKept(id: id)))
      }
    }
  }

  /// What is another than one had it: an echo of one's own is not, nor a sky that was looked up.
  private func moved(_ before: [(String, Thought?)]) -> Moved {
    var out = Moved()
    for (id, was) in before {
      let it = book.thought(id)
      switch (was, it) {
      case (nil, let it?): if it.deletedAt == nil { out.new.insert(id) }
      case (let was?, nil): if was.deletedAt == nil { out.thrown.insert(id) }
      case (let was?, let it?):
        if was.deletedAt == nil, it.deletedAt != nil {
          out.thrown.insert(id)
        } else if was.deletedAt != nil, it.deletedAt == nil {
          out.new.insert(id)
        } else if was.body != it.body || was.pinned != it.pinned || was.writtenAt != it.writtenAt
          || was.day != it.day
        {
          out.changed.insert(id)
        }
      default: break
      }
    }
    return out
  }

  // MARK: Signal and sight

  func signal(_ has: Bool) async {
    guard has != hasSignal else { return }
    hasSignal = has
    let news = reach.signal(has, now: Date())
    await tell(.reach(reach.state))
    if let news { await say(news) }
    if has {
      await sendNow()
      await live?.now()
    }
  }

  func sight(_ inFront: Bool) async {
    await live?.sight(inFront)
    guard inFront, !isStopped else { return }
    await sendNow()
    await pull()
  }

  /// Asked for by a finger: whether the server answers now.
  func tryNow() async -> Bool {
    await live?.now()
    await sendNow()
    return await pull()
  }

  /// In the background: sends what waits and brings what is new.
  func refresh() async {
    await sendNow()
    await pull()
    for _ in 0..<100 where !waiting.isEmpty && !Task.isCancelled && !isOver && lastPullWent {
      try? await Task.sleep(for: .milliseconds(100))
    }
  }

  // MARK: Finding

  /// Makes the index, where there is none. What changes meanwhile is put in afterwards.
  @discardableResult
  func ready() async -> Int {
    while index == nil {
      if indexing == nil {
        unindexed = []
        let (all, tell) = (book.all, tell)
        indexing = Task.detached(priority: .utility) {
          Index(all) { done in
            if done % 5000 == 0 { Task { await tell(.indexing(done)) } }
            return !Task.isCancelled
          }
        }
      }
      guard let task = indexing else { continue }
      let made = await task.value
      guard indexing == task else { continue }
      indexing = nil
      index = made
      for id in unindexed {
        if let thought = book.thought(id) { index?.add(thought) } else { index?.remove(id) }
      }
      unindexed = []
      await tell(.indexing(nil))
    }
    return book.count
  }

  func find(_ question: String) async -> Found {
    let query = Query(question)
    guard !query.isEmpty else { return Found(question: question, ids: [], query: query) }
    await ready()
    return Found(question: question, ids: index?.ids(query) ?? [], query: query)
  }

  /// Everything as an export has it.
  func outgoing() async -> Outgoing {
    let now = await shelf.now
    return Outgoing(
      rows: now.rows(Table.thoughts),
      places: now.rows(Table.places).compactMapValues { $0["n"]?.text },
      cards: now.rows(Table.cards))
  }

  // MARK: Leaving

  /// Everything goes off the phone.
  func leave() async throws {
    isOver = true
    pulling?.cancel()
    indexing?.cancel()
    await outbox?.stop()
    await live?.stop()
    for task in listening { task.cancel() }
    try await shelf.clear()
  }

  /// Hangs up, and keeps everything.
  func stop() async {
    // (first: what is still under way would begin to send again)
    isOver = true
    for task in listening { task.cancel() }
    pulling?.cancel()
    indexing?.cancel()
    await live?.stop()
    await outbox?.stop()
  }
}

extension Doing {
  /// A thought the server would not take, once more: as it was, or as it reads now.
  init(again change: Change, as thought: Thought? = nil) {
    let op = UUID7.make()
    var body = change.body.object ?? [:]
    body["op_id"] = .text(op)
    var touches = change.touches
    if let thought, var sent = body["thought"]?.object {
      sent["body"] = .text(thought.body)
      body["thought"] = .object(sent)
      touches = touches.map {
        $0.table == Table.thoughts ? .init($0.table, $0.row, thought.row) : $0
      }
    }
    changes = [
      Change(id: op, kind: change.kind, body: .object(body), touches: touches, at: change.at)
    ]
  }
}
