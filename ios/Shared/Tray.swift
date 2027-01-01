import Core
import Foundation
import Standards

/// What was printed outside the app and waits there for it: the share sheet's, in the store that all parts share. Each
/// lies in a place of its own: whoever shares writes only to empty ones, and the app empties only full ones, so that
/// neither ever writes over the other.
nonisolated enum Tray {
  private static let places = (0..<16).map { "left.\($0)" }

  /// False when it could not be kept: then it was not printed.
  static func put(_ left: Journal.Left) -> Bool {
    guard let empty = places.first(where: { Standards.shared.data(for: $0) == nil }) else {
      return false
    }
    return Standards.shared.set(left, for: empty)
  }
  /// The server has it: its place is for another one.
  static func took(_ left: Journal.Left) {
    for place in places
    where Standards.shared.value(Journal.Left.self, for: place)?.id == left.id {
      Standards.shared.set(nil, for: place)
    }
  }
  /// Gives them to the app, and forgets them once it has them for good.
  @MainActor static func empty(into take: ([Journal.Left]) async throws -> Void) async {
    let full = places.compactMap { place in
      Standards.shared.value(Journal.Left.self, for: place).map { (place, $0) }
    }
    guard !full.isEmpty, (try? await take(full.map(\.1))) != nil else { return }
    for (place, _) in full { Standards.shared.set(nil, for: place) }
  }
}
