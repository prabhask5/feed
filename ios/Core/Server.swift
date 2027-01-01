import Foundation
import Wire

/// What a Feed says of itself to whoever asks.
public struct ServerFacts: Codable, Hashable, Sendable {
  public var version: String
  /// How many squares the web app's passcode has.
  public var passcodeLength: Int
  /// It is a phrase from before there were digits only: a field for words.
  public var passcodeIsWords: Bool
  /// It takes a token with the passcode, for what a token alone may not.
  public var takesProof: Bool
  public var longestThought: Int
  public var largestImport: Int
  /// Which journal it is, so that a new address of the same one is known.
  var journal: String?

  public init(
    version: String = "", passcodeLength: Int = 6, passcodeIsWords: Bool = false,
    takesProof: Bool = true, longestThought: Int = 20_000, largestImport: Int = 20_000_000
  ) {
    self.version = version
    self.passcodeLength = passcodeLength
    self.passcodeIsWords = passcodeIsWords
    self.takesProof = takesProof
    self.longestThought = longestThought
    self.largestImport = largestImport
  }

  init(_ json: JSON) {
    let passcode = json["passcode"]
    self.init(
      version: json["version"]?.text ?? "",
      passcodeLength: passcode?["length"]?.int.map { Int($0) } ?? 6,
      passcodeIsWords: passcode?["kind"]?.text == "phrase",
      takesProof: json["proof"]?.list?.contains("passcode") == true,
      longestThought: json["limits"]?["thought_characters"]?.int.map { Int($0) } ?? 20_000,
      largestImport: json["limits"]?["import_bytes"]?.int.map { Int($0) } ?? 20_000_000)
    journal = json["supabase_url"]?.text
  }
}

/// A browser that is signed in to the web app.
public struct SignedIn: Identifiable, Hashable, Sendable {
  public let id: String
  public let name: String
  public let seenAt: Moment?
  public let since: Moment?
  init?(_ json: JSON) {
    guard let id = json["id"]?.text, let name = json["name"]?.text else { return nil }
    self.id = id
    self.name = name
    seenAt = json["last_seen_at"]?.text.flatMap(Moment.init)
    since = json["created_at"]?.text.flatMap(Moment.init)
  }
}

public struct Token: Identifiable, Hashable, Sendable {
  public let id: String
  public let name: String
  /// Its first letters.
  public let hint: String
  public let usedAt: Moment?
  public let madeAt: Moment?
  /// The one of this iPhone.
  public let isMine: Bool
  /// All of it: only in the answer that made it.
  public let whole: String?
  init?(_ json: JSON) {
    guard let id = json["id"]?.text, let name = json["name"]?.text else { return nil }
    self.id = id
    self.name = name
    hint = json["hint"]?.text ?? ""
    usedAt = json["last_used_at"]?.text.flatMap(Moment.init)
    madeAt = json["created_at"]?.text.flatMap(Moment.init)
    isMine = json["current"]?.bool ?? false
    whole = json["token"]?.text
  }
}

/// A passkey of the web address. It is made in the web app alone.
public struct Passkey: Identifiable, Hashable, Sendable {
  public let id: String
  public let name: String
  public let host: String
  public let madeAt: Moment?
  public let usedAt: Moment?
  init?(_ json: JSON) {
    guard let id = json["id"]?.text, let name = json["name"]?.text else { return nil }
    self.id = id
    self.name = name
    host = json["host"]?.text ?? ""
    madeAt = json["created_at"]?.text.flatMap(Moment.init)
    usedAt = json["last_used_at"]?.text.flatMap(Moment.init)
  }
}

/// How the server stands with its Supabase.
public struct Database: Hashable, Sendable {
  public enum Updates: String, Sendable {
    case connection
    case pgMeta = "pg-meta"
    /// By the owner, who runs the SQL.
    case manual
  }
  public let address: String
  public let isReachable: Bool
  public let milliseconds: Int?
  public let schema: Int?
  public let newest: Int
  public let updates: Updates
  /// Its key is `APP_SECRET`, and not a file beside them.
  public let keyIsSet: Bool
  /// `RESET_PASSCODE` is still set.
  public let resetsPasscode: Bool
  public var isBehind: Bool { schema.map { $0 < newest } ?? false }
  init?(_ json: JSON) {
    guard let reachable = json["reachable"]?.bool, let newest = json["latest_version"]?.int else {
      return nil
    }
    address = json["supabase_url"]?.text ?? ""
    isReachable = reachable
    milliseconds = json["answered_ms"]?.int.map { Int($0) }
    schema = json["schema_version"]?.int.map { Int($0) }
    self.newest = Int(newest)
    updates = json["updates"]?.text.flatMap(Updates.init) ?? .manual
    keyIsSet = json["secret_from"]?.text == "env"
    resetsPasscode = json["reset_passcode_set"]?.bool ?? false
  }
}

/// One of the things that are tried: `url`, `auth`, `rest`, `service`, `live`.
public struct Check: Identifiable, Hashable, Sendable {
  public let id: String
  public let isFine: Bool
  /// What is wrong, or right, in a sentence.
  public let message: String
  init?(_ json: JSON) {
    guard let id = json["id"]?.text, let ok = json["ok"]?.bool else { return nil }
    self.id = id
    isFine = ok
    message = json["message"]?.text ?? ""
  }
}

/// What became of bringing the tables up to date.
public struct Updated: Hashable, Sendable {
  public let isDone: Bool
  /// How many changes were made to them.
  public let changes: Int
  /// The owner has to run the SQL.
  public let isByHand: Bool
  public let message: String
  init?(_ json: JSON) {
    guard let ok = json["ok"]?.bool else { return nil }
    isDone = ok
    changes = json["applied"]?.list?.count ?? 0
    isByHand = json["method"]?.text == "manual"
    message = json["message"]?.text ?? ""
  }
}

/// What can be asked of a Feed besides what is kept in step. Everything fails with a `Trouble`.
public struct Server: Sendable {
  let connection: Connection
  init(_ connection: Connection) { self.connection = connection }

  private func get<Value>(_ path: String, _ read: (JSON) -> Value?) async throws(Trouble) -> Value {
    guard let (body, _) = try await connection.read(path, etag: nil) else { throw .notUnderstood }
    return try Self.understood(body, read)
  }
  private func act<Value>(
    _ method: String, _ path: String, _ body: [String: JSON]? = nil, proof: String? = nil,
    _ read: (JSON) -> Value?
  ) async throws(Trouble) -> Value {
    var all = body ?? [:]
    if let proof { all["proof"] = ["passcode": .text(proof)] }
    let sent = body == nil && proof == nil ? nil : JSON.object(all).data
    return try Self.understood(await connection.act(method, path, body: sent), read)
  }
  private static func understood<Value>(_ body: Data, _ read: (JSON) -> Value?) throws(Trouble)
    -> Value
  {
    guard let json = JSON(parsing: body), let value = read(json) else { throw .notUnderstood }
    return value
  }
  private static func list<One>(_ key: String, _ read: @escaping (JSON) -> One?)
    -> (JSON) -> [One]?
  {
    { $0[key]?.list.map { $0.compactMap(read) } }
  }

  // MARK: Whoever has the token

  public func facts() async throws(Trouble) -> ServerFacts {
    try await get("instance") { .init($0) }
  }
  public func database() async throws(Trouble) -> Database {
    try await get("connection", Database.init)
  }
  public func test() async throws(Trouble) -> [Check] {
    try await act("POST", "connection/test") { $0["checks"]?.list?.compactMap(Check.init) }
  }
  public func update() async throws(Trouble) -> Updated {
    try await act("POST", "setup/migrate") { Updated($0) }
  }
  /// Everything to be run by hand.
  public func sql() async throws(Trouble) -> String {
    guard let (body, _) = try await connection.read("setup/sql", etag: nil) else {
      throw .notUnderstood
    }
    return String(decoding: body, as: UTF8.self)
  }
  public func devices() async throws(Trouble) -> [SignedIn] {
    try await get("devices", Self.list("devices", SignedIn.init))
  }
  public func tokens() async throws(Trouble) -> [Token] {
    try await get("tokens", Self.list("tokens", Token.init))
  }
  /// How many thoughts there are.
  func total() async throws(Trouble) -> Int {
    guard let (body, _) = try await connection.read("search", ["q": "", "limit": "1"], etag: nil)
    else { throw .notUnderstood }
    return try Self.understood(body) { $0["total"]?.int.map { Int($0) } }
  }

  // MARK: With the web app's passcode, which goes with that one request and is kept nowhere

  public func makeToken(_ name: String, passcode: String) async throws(Trouble) -> Token {
    try await act("POST", "tokens", ["name": .text(name)], proof: passcode) {
      Token($0).flatMap { $0.whole == nil ? nil : $0 }
    }
  }
  public func stop(_ token: Token.ID, passcode: String) async throws(Trouble) {
    try await act("DELETE", "tokens/\(Address.part(token))", proof: passcode) { _ in () }
  }
  public func signOut(_ device: SignedIn.ID, passcode: String) async throws(Trouble) {
    try await act("DELETE", "devices/\(Address.part(device))", proof: passcode) { _ in () }
  }
  /// Every browser. Tokens go on working.
  public func signOutEverywhere(passcode: String) async throws(Trouble) {
    try await act("POST", "auth/signout-everywhere", proof: passcode) { _ in () }
  }
  public func passkeys(passcode: String) async throws(Trouble) -> [Passkey] {
    try await act(
      "POST", "auth/passkeys/read", proof: passcode, Self.list("passkeys", Passkey.init))
  }
  public func remove(passkey: Passkey.ID, passcode: String) async throws(Trouble) {
    try await act("DELETE", "auth/passkeys/\(Address.part(passkey))", proof: passcode) { _ in () }
  }
  /// `new`: 6 to 12 digits.
  public func change(passcode: String, to new: String) async throws(Trouble) {
    try await act(
      "POST", "auth/passcode/change", ["passcode": .text(new), "confirm": .text(new)],
      proof: passcode
    ) { _ in () }
  }
  /// Stops this iPhone's own token.
  func signOut(passcode: String) async throws(Trouble) {
    try await act("POST", "auth/signout", proof: passcode) { _ in () }
  }
}

/// Setting up a Feed that is new, before it has a passcode or a token.
public struct Setup: Sendable {
  /// What is asked for. Raw values are the server's names.
  public enum Field: String, CaseIterable, Sendable {
    case address = "supabase_url"
    case publicKey = "anon_key"
    case secretKey = "service_role_key"
    case database = "database_url"
  }
  public enum Stage: String, Sendable { case connect, database, passcode, complete }
  public struct State: Hashable, Sendable {
    public let stage: Stage
    /// What the server's environment sets: those are shown as fixed.
    public let fixed: Set<Field>
    init?(_ json: JSON) {
      guard let stage = json["stage"]?.text.flatMap(Stage.init) else { return nil }
      self.stage = stage
      fixed = Set(Field.allCases.filter { json["from_env"]?[$0.rawValue]?.bool == true })
    }
  }
  /// What is wrong with one field. Nil for `isFine`: it can't be told yet.
  public struct Looked: Hashable, Sendable {
    public let isFine: Bool?
    public let message: String
  }

  let connection: Connection

  private func act<Value>(
    _ path: String, _ body: [String: JSON], with token: String? = nil, _ read: (JSON) -> Value?
  ) async throws(Trouble) -> Value {
    let connection = Connection(
      address: connection.address, token: token, transport: connection.transport)
    let answer = try await connection.act("POST", path, body: JSON.object(body).data)
    guard let json = JSON(parsing: answer), let value = read(json) else { throw .notUnderstood }
    return value
  }
  private static func fields(_ values: [Field: String]) -> [String: JSON] {
    var out: [String: JSON] = [:]
    for (field, text) in values {
      let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
      if !text.isEmpty { out[field.rawValue] = .text(text) }
    }
    return out
  }

  public func state() async throws(Trouble) -> State {
    guard let (body, _) = try await connection.read("setup/state", etag: nil),
      let state = JSON(parsing: body).flatMap(State.init)
    else { throw .notUnderstood }
    return state
  }
  /// One field, as it is left.
  public func look(at field: Field, _ values: [Field: String]) async throws(Trouble) -> Looked {
    var body = Self.fields(values)
    body["field"] = .text(field.rawValue)
    return try await act("setup/check", body) {
      Looked(isFine: $0["ok"]?.bool, message: $0["message"]?.text ?? "")
    }
  }
  /// Tries it, and saves it where all of it works.
  public func connect(_ values: [Field: String]) async throws(Trouble) -> (
    ok: Bool, checks: [Check]
  ) {
    try await act("setup/connect", Self.fields(values)) { json in
      json["ok"]?.bool.map { ($0, (json["checks"]?.list ?? []).compactMap(Check.init)) }
    }
  }
  public func makeTables() async throws(Trouble) -> Updated {
    try await act("setup/migrate", [:], Updated.init)
  }
  public func sql() async throws(Trouble) -> String { try await Server(connection).sql() }

  /// Chooses the web app's passcode, and gives this iPhone a token of its own: signs in with it once, makes one, and
  /// signs out again. The passcode is then forgotten.
  public func choose(passcode: String, named name: String = "This iPhone") async throws(Trouble)
    -> Account
  {
    try await act("setup/passcode", ["passcode": .text(passcode), "confirm": .text(passcode)]) {
      _ in ()
    }
    return try await token(passcode: passcode, named: name)
  }
  /// The second half of it, also for when only that failed.
  public func token(passcode: String, named name: String = "This iPhone") async throws(Trouble)
    -> Account
  {
    let session = try await act(
      "auth/passcode",
      ["passcode": .text(passcode), "device": ["name": .text(name), "kind": "client"]]
    ) { $0["access_token"]?.text }
    let token = try await act("tokens", ["name": .text(name)], with: session) { $0["token"]?.text }
    // (That it stays signed in would be untidy, and no more.)
    _ = try? await act("auth/signout", [:], with: session) { _ in () }
    return Account(address: connection.address, token: token)
  }
}
