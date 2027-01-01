import Core
import Foundation
import Standards

/// What was printed outside the app and waits there for it: the share sheet's, in the store that all parts share.
nonisolated enum Tray {
  private static let key = "tray"

  /// False when it could not be kept: then it was not printed.
  static func put(_ left: Journal.Left) -> Bool {
    let all = Standards.shared.value([Journal.Left].self, for: key) ?? []
    return Standards.shared.set(all + [left], for: key)
  }
  /// Gives them to the app, and forgets those that it took.
  @MainActor static func empty(into take: ([Journal.Left]) async throws -> Void) async {
    let all = Standards.shared.value([Journal.Left].self, for: key) ?? []
    guard !all.isEmpty, (try? await take(all)) != nil else { return }
    // (another one may have come meanwhile)
    let taken = Set(all.map(\.id))
    let rest = (Standards.shared.value([Journal.Left].self, for: key) ?? []).filter {
      !taken.contains($0.id)
    }
    if rest.isEmpty {
      Standards.shared.set(nil, for: key)
    } else {
      Standards.shared.set(rest, for: key)
    }
  }
}
