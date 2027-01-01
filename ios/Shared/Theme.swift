import CoreText
import SwiftUI

/// One colour, in sRGB, as the drawings and the shaders need it too.
nonisolated struct Hue: Hashable, Sendable {
  let r: Double
  let g: Double
  let b: Double

  init(_ r: Double, _ g: Double, _ b: Double) {
    self.r = r
    self.g = g
    self.b = b
  }
  init(_ hex: UInt32) {
    self.init(
      Double(hex >> 16 & 0xFF) / 255, Double(hex >> 8 & 0xFF) / 255, Double(hex & 0xFF) / 255)
  }

  var color: Color { Color(.sRGB, red: r, green: g, blue: b) }
  var simd: SIMD4<Float> { SIMD4(Float(r), Float(g), Float(b), 1) }

  func mixed(_ other: Hue, _ part: Double) -> Hue {
    Hue(r + (other.r - r) * part, g + (other.g - g) * part, b + (other.b - b) * part)
  }
}

/// The paper of a weekday, by day or by night, and everything that is printed on it.
nonisolated struct Paper: Hashable, Sendable {
  /// 0 is Sunday.
  let weekday: Int
  let night: Bool
  let paper: Hue
  let ink: Hue
  /// Small print.
  let soft: Hue
  /// The second ink: what can be pressed, and what is marked.
  let spot: Hue
  /// What stands on `spot`.
  let on: Hue
  /// The ink of pictures, and the paper they are printed on.
  let picture: Hue
  let picturePaper: Hue
  /// Pressed into the paper: blind type, empty meters.
  let dent: Hue
  let line: Hue
  /// The crossword's squares: written, and quiet.
  let square: Hue
  let quiet: Hue
  /// What lies under a sheet that is in the air.
  let desk: Hue

  init(weekday: Int, night: Bool) {
    let day = ((weekday % 7) + 7) % 7
    self.weekday = day
    self.night = night
    let dark = Hue(0x2A1A24)
    if night {
      let row = Self.nights[day]
      paper = Hue(row.0)
      ink = Hue(row.1)
      picture = Hue(row.2)
      spot = Hue(row.3)
      on = Hue(row.4)
      soft = ink.mixed(paper, 0.26)
      picturePaper = ink.mixed(dark, 0.07)
      dent = paper.mixed(ink, 0.13)
      line = paper.mixed(ink, 0.48)
      square = paper.mixed(ink, 0.42)
      quiet = Hue(0x0C080D)
      desk = Hue(0x120D13)
    } else {
      paper = Hue(Self.days[day].0)
      spot = Hue(Self.days[day].1)
      ink = dark
      soft = Hue(0x5C3F4A)
      on = Hue(0xFFF6F0)
      picture = spot
      picturePaper = paper
      dent = paper.mixed(ink, 0.12)
      line = paper.mixed(ink, 0.5)
      square = Hue(0xFFF6F0)
      quiet = ink
      desk = paper.mixed(Hue(0xFFFFFF), 0.72)
    }
  }

  /// What goes wrong, and what throws away.
  var alarm: Hue { night ? Hue(0xFFB0A6) : Hue(0xA02B2B) }

  private static let days: [(UInt32, UInt32)] = [
    (0xE9E7E4, 0x2B4596), (0xC6D6E4, 0x96301F), (0xD3DFBF, 0x5A2F7A), (0xF3C9BD, 0x2B4596),
    (0xF3E0A2, 0x1F5A56), (0xD9CDE8, 0x7A2E1F), (0xBFDFD6, 0x8A2A5B),
  ]
  private static let nights: [(UInt32, UInt32, UInt32, UInt32, UInt32)] = [
    (0x242326, 0xE9E7E4, 0x2B4596, 0xA9BBF7, 0x141B36),
    (0x17283A, 0xC6D6E4, 0x7C2A1C, 0xF0A795, 0x331009),
    (0x1F2D14, 0xD3DFBF, 0x4E2A6B, 0xCDABE8, 0x2A1240),
    (0x3A1C22, 0xF3C9BD, 0x2B4596, 0xA9BBF7, 0x141B36),
    (0x2D2516, 0xF3E0A2, 0x1F5A56, 0x8FD3CC, 0x0C2A28),
    (0x2A1E3F, 0xD9CDE8, 0x6E2A1C, 0xF0A795, 0x331009),
    (0x0F2F29, 0xBFDFD6, 0x7B2551, 0xF0A6CB, 0x380F25),
  ]
}

extension EnvironmentValues {
  /// The paper of the page one is on. Every colour of a page comes from it.
  @Entry var paper = Paper(weekday: 4, night: false)
}

/// Feed's four faces. All of them grow with the text size of the iPhone.
nonisolated enum Face {
  static let head = "Gloock-Regular"
  static let text = "STIXTwoText-Regular"
  static let name = "GrenzeGotisch-Bold"
  static let medium = "LibreFranklin-Medium"
  static let semibold = "LibreFranklin-SemiBold"
  static let bold = "LibreFranklin-Bold"

  enum Weight { case medium, semibold, bold }

  /// Headlines.
  static func head(_ size: CGFloat) -> Font { .custom(head, size: size, relativeTo: .title) }
  /// Stories.
  static func text(_ size: CGFloat) -> Font { .custom(text, size: size, relativeTo: .body) }
  /// The nameplate: it has the letters of "Feed" and no others, and does not grow.
  static func name(_ size: CGFloat) -> Font { .custom(name, fixedSize: size) }
  /// What the app says by itself.
  static func ui(_ size: CGFloat, _ weight: Weight = .semibold) -> Font {
    .custom(uiName(weight), size: size, relativeTo: .body)
  }
  static func uiName(_ weight: Weight) -> String {
    switch weight {
    case .medium: medium
    case .semibold: semibold
    case .bold: bold
    }
  }

  /// Once in the app and in each of its parts, before the first text: the fonts lie beside the code.
  static func register() { _ = registered }
  private static let registered: Void = {
    for name in [head, text, name, medium, semibold, bold] {
      guard let file = Bundle.main.url(forResource: name, withExtension: "ttf") else { continue }
      CTFontManagerRegisterFontsForURL(file as CFURL, .process, nil)
    }
  }()
}

/// How large a thought is set, by its length: the same while it is written, in its paper and in its story.
nonisolated enum Headline {
  static func size(_ letters: Int) -> CGFloat {
    switch letters {
    case ...24: 52
    case ...62: 42
    case ...100: 34
    case ...180: 28
    default: 23
    }
  }
  static let leading: CGFloat = 1.09
  static let tracking: CGFloat = -0.01
}

/// The measures that every page shares.
nonisolated enum Measure {
  /// From the edge of the screen to the words.
  static let margin: CGFloat = 24
  /// From the edge of the screen to what is made of glass.
  static let glass: CGFloat = 16
  /// Under the status bar: where the round keys stand.
  static let keys: CGFloat = 62
  /// The top of the words on a page with round keys.
  static let top: CGFloat = 128
  /// Room at the foot of a page for the bar.
  static let foot: CGFloat = 150
}
