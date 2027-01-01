import Foundation

/// The words of a text as finding sees them: in small letters, without their accents, parted wherever there is something
/// that is neither a letter nor a digit. Nothing is taken off a word: "walk" finds "walked" only as its beginning. The
/// web app and the server read a text in the same way.
enum Fold {
  /// A word longer than this is cut to it, in UTF-16 units: nobody looks for the rest.
  static let longest = 64

  private static let special: [UInt32: String] = [
    0xDF: "ss", 0xE6: "ae", 0x153: "oe", 0xF8: "o", 0x111: "d", 0xF0: "d", 0x142: "l", 0xFE: "th",
    0x131: "i",
  ]
  /// What nearly every letter that is written becomes, worked out once.
  private static let table: [[Unicode.Scalar]] = (0..<0x3000).map { code in
    Unicode.Scalar(UInt32(code)).map(work) ?? []
  }
  /// One letter in the way it is looked for: maybe two, or none.
  static func letter(_ scalar: Unicode.Scalar) -> [Unicode.Scalar] {
    scalar.value < 0x3000 ? table[Int(scalar.value)] : work(scalar)
  }
  private static func work(_ scalar: Unicode.Scalar) -> [Unicode.Scalar] {
    let small = scalar.properties.lowercaseMapping
    if small.unicodeScalars.count == 1, let first = small.unicodeScalars.first,
      let known = special[first.value]
    {
      return Array(known.unicodeScalars)
    }
    return small.decomposedStringWithCanonicalMapping.unicodeScalars.filter {
      switch $0.properties.generalCategory {
      case .nonspacingMark, .spacingMark, .enclosingMark: false
      default: true
      }
    }
  }

  static func isWord(_ scalar: Unicode.Scalar) -> Bool {
    switch scalar.value {
    case 0x30...0x39, 0x41...0x5A, 0x5F, 0x61...0x7A: true
    case ...0xBF, 0x2000...0x206F, 0x3000...0x303F: false
    default: true
    }
  }

  static func fold(_ text: String) -> String {
    var out = String.UnicodeScalarView()
    for scalar in text.unicodeScalars { out.append(contentsOf: letter(scalar)) }
    return String(out)
  }

  private static func cut(_ word: String) -> String {
    guard word.utf8.count > longest, word.utf16.count > longest else { return word }
    return String(decoding: Array(word.utf16.prefix(longest)), as: UTF16.self)
  }

  /// The words of a text, in order.
  static func words(_ text: String) -> [String] {
    var out: [String] = []
    each(text) { out.append($0) }
    return out
  }
  static func each(_ text: String, _ take: (String) -> Void) {
    var word = ""
    func end() {
      guard !word.isEmpty else { return }
      take(cut(word))
      word = ""
    }
    for scalar in text.unicodeScalars {
      // (nearly all of them, and much quicker)
      if scalar.value < 0x80 {
        switch UInt8(scalar.value) {
        case 0x61...0x7A, 0x30...0x39, 0x5F: word.unicodeScalars.append(scalar)
        case 0x41...0x5A:
          word.unicodeScalars.append(Unicode.Scalar(UInt8(scalar.value) | 0x20))
        default: end()
        }
      } else {
        for one in letter(scalar) {
          if isWord(one) { word.unicodeScalars.append(one) } else { end() }
        }
      }
    }
    end()
  }

  struct Span: Equatable {
    var word: String
    var range: Range<String.Index>
  }
  /// The words with where each stands in the text as it was written.
  static func spans(_ text: String) -> [Span] {
    var out: [Span] = []
    var open: Span?
    let scalars = text.unicodeScalars
    var at = scalars.startIndex
    while at < scalars.endIndex {
      let after = scalars.index(after: at)
      let folded = letter(scalars[at])
      // (A mark that stands alone is part of the word it is in.)
      if folded.isEmpty ? open != nil : folded.allSatisfy(isWord) {
        var it = open ?? Span(word: "", range: at..<at)
        it.word.unicodeScalars.append(contentsOf: folded)
        it.range = it.range.lowerBound..<after
        open = it
      } else if let it = open {
        out.append(it)
        open = nil
      }
      at = after
    }
    if let it = open { out.append(it) }
    return out.map { Span(word: cut($0.word), range: $0.range) }
  }
}

/// Hashtags: `#` and up to 64 letters that are neither white space nor punctuation, where the `#` opens the text or
/// follows a space, a line's end or an opening bracket or quotation mark.
public enum Tags {
  private static let before: Set<Unicode.Scalar> = [
    " ", "\t", "\n", "\r", "\u{A0}", "(", "[", "{", "\"", "'", "\u{201C}", "\u{2018}",
  ]
  private static func isTag(_ scalar: Unicode.Scalar) -> Bool {
    switch scalar.value {
    case 0, 0x5F, 0x30...0x39, 0x41...0x5A, 0x61...0x7A: true
    case ...0xA0, 0x2000...0x206F, 0x3000...0x303F: false
    default: true
    }
  }
  /// In small letters, each once, in the order they first appear.
  public static func of(_ text: String) -> [String] {
    guard text.utf8.contains(0x23) else { return [] }
    let all = Array(text.unicodeScalars)
    var out: [String] = []
    var at = 0
    while at < all.count {
      guard all[at] == "#", at == 0 || before.contains(all[at - 1]) else {
        at += 1
        continue
      }
      var end = at + 1
      while end < all.count, end - at <= 64, isTag(all[end]) { end += 1 }
      if end > at + 1 {
        var tag = String.UnicodeScalarView()
        tag.append(contentsOf: all[(at + 1)..<end])
        let small = String(tag).lowercased()
        if !out.contains(small) { out.append(small) }
      }
      at = end
    }
    return out
  }
}
