import ActivityKit
import Foundation

/// The first papers, on their way while the app is left.
nonisolated struct PapersActivity: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    var here: Int
    var of: Int?
    /// "March 2022"
    var month: String?
    var isDone = false
  }
  /// The weekday of the paper it is on: 0 is Sunday.
  var weekday: Int
}

/// Thoughts that wait to be sent.
nonisolated struct KeptActivity: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    var count: Int
    /// The newest. Nil with a lock on.
    var words: String?
    /// It is the server that does not answer, and not the signal.
    var hasSignal: Bool
  }
  var weekday: Int
}
