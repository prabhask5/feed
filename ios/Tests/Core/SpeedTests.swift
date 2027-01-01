import Foundation
import Testing
import Wire

@testable import Core

/// How a lifetime behaves: 200,000 thoughts of the lengths and words they have. Only where it is asked for, and only
/// worth something as it is released:
///
///     FEED_SPEED=1 swift test -c release -Xswiftc -enable-testing --filter SpeedTests
@MainActor
@Suite(
  .serialized, .enabled(if: ProcessInfo.processInfo.environment["FEED_SPEED"] != nil))
struct SpeedTests {
  private static let count = 200_000
  private static let all: [Thought] = {
    let lines = World.year.map(\.body)
    let words = lines.flatMap { $0.split(separator: " ").map(String.init) }
    var state: UInt32 = 5
    func next(_ below: Int) -> Int {
      state = state &* 1_103_515_245 &+ 12345
      return Int(state >> 16 & 0x7FFF) % below
    }
    let last = World.now.ms
    return (0..<count).map { n in
      let text = (0..<(4 + next(60))).map { _ in
        // (one word in twenty is rare, or a vocabulary of a few hundred would flatter the index)
        next(20) == 0 ? "w\(String(next(30_000), radix: 26))" : words[next(words.count)]
      }.joined(separator: " ")
      let place = World.places[next(World.places.count)]
      return Thought(
        id: World.id(Moment(ms: last - Int64(n) * 7_900_000), n), body: text,
        writtenAt: Moment(ms: last - Int64(n) * 7_900_000), zone: World.zone, place: place.name,
        placeID: place.id, weather: .rain)
    }
  }()
  private func took<T>(_ what: String, _ work: () async throws -> T) async rethrows -> T {
    let began = ContinuousClock.now
    let out = try await work()
    print(
      "SPEED \(what): \(Int((ContinuousClock.now - began) / .milliseconds(1))) ms, \(memory()) MB")
    return out
  }
  private func memory() -> Int {
    let text = (try? String(contentsOfFile: "/proc/self/statm", encoding: .utf8)) ?? ""
    return text.split(separator: " ").dropFirst().first.flatMap { Int($0) }.map {
      $0 * 4096 / 1_000_000
    } ?? 0
  }

  @Test func aLifetime() async throws {
    let all = Self.all
    _ = await took("nothing") {}
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent("feed-\(UUID())")
    defer { try? FileManager.default.removeItem(at: folder) }
    let file = folder.appendingPathComponent("thoughts.shelf")
    try await took("writing the shelf") {
      let shelf = try Shelf.open(at: file)
      let asked = await shelf.asks()
      for from in stride(from: 0, to: all.count, by: 2000) {
        try await shelf.arrived(
          Arrival(
            asked: asked, isFirst: from == 0, isLast: false,
            rows: [
              Table.thoughts: Dictionary(
                uniqueKeysWithValues: all[from..<min(from + 2000, all.count)].map {
                  ($0.id, $0.row)
                }),
              Table.places: from == 0
                ? Dictionary(uniqueKeysWithValues: World.places.map { ($0.id, $0.row) }) : [:],
            ], marks: ["seq": 1, "whole": true, "form": 1]))
      }
    }
    print("SPEED file: \(Files.size(of: folder) / 1_000_000) MB")
    try await Task.sleep(for: .milliseconds(100))
    let keeper = try await took("opening the shelf") {
      Keeper(try Shelf.open(at: file), Counted(WorldServer())) { _ in }
    }
    await took("making the book") { await keeper.open() }
    let book = await keeper.book
    #expect(book.count == all.count)
    _ = await took("making the index") { await keeper.ready() }
    for question in [
      "r", "rain", "meadws", "\"the cat first\"", "-the in:2020", "at:home is:night",
    ] {
      let found = await took("finding \(question)") { await keeper.find(question) }
      #expect(found.total > 0 || question.hasPrefix("\""))
    }
    for n in 0..<3 {
      try await took("printing") {
        try await keeper.act(
          .print(id: UUID7.make(), "One more \(n).", at: .now(), zone: World.zone, nil))
      }
    }
    try await took("correcting") {
      try await keeper.act(.correct(id: all[9].id, "Other words.", from: 1))
    }
    try await took("renaming a place") {
      try await keeper.act(.rename(place: World.placeID("home"), "Elsewhere"))
    }
    _ = await took("a year's back page") {
      BackPage(year: 2020, thoughts: book.thoughts(in: 2020), today: World.today)
    }
  }
}
