import Core
import SwiftUI

/// Where one can be in Feed.
enum Place: Hashable {
  case write
  case paper(Day)
  case story(String)
  /// The rack.
  case papers
  case find
  case back(Int)
  case settings(Setting)
  /// A link, a widget or Siri led to something that is no more.
  case gone

  enum Setting: String, Hashable, CaseIterable {
    case list, lock, newPasscode, faceOffer, webPasscode, newWebPasscode, devices, tokens,
      connection
    case sound, haptics, anywhere, archive, thrownAway, places, about

    /// The page it lies on.
    var under: Setting {
      switch self {
      case .newPasscode, .faceOffer: .lock
      case .newWebPasscode: .webPasscode
      default: .list
      }
    }
  }

  /// Which key of the bar is marked.
  var tab: Tab? {
    switch self {
    case .write, .gone: nil
    case .paper, .story: .today
    case .papers, .find, .settings: .papers
    case .back: .back
    }
  }
}

enum Tab: Int, CaseIterable, Identifiable {
  case today, papers, back
  var id: Int { rawValue }
  var name: String {
    switch self {
    case .today: "Today"
    case .papers: "Papers"
    case .back: "Back page"
    }
  }
  var sign: Sign {
    switch self {
    case .today: .paper
    case .papers: .stack
    case .back: .grid
    }
  }
}
