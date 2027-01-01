import Foundation

/// Unpacks what zip and gzip pack (RFC 1951). Written out, because Foundation has it on no Linux, where this is tested.
enum Inflate {
  enum Wrong: Error { case damaged, tooLarge }

  private struct Huffman {
    var counts = [Int](repeating: 0, count: 16)
    var symbols: [Int] = []
    init(_ lengths: ArraySlice<Int>) {
      for length in lengths { counts[length] += 1 }
      counts[0] = 0
      var offsets = [Int](repeating: 0, count: 17)
      for i in 1..<16 { offsets[i + 1] = offsets[i] + counts[i] }
      symbols = [Int](repeating: 0, count: lengths.count)
      for (symbol, length) in lengths.enumerated() where length > 0 {
        symbols[offsets[length]] = symbol
        offsets[length] += 1
      }
    }
  }

  private static let lengthBase = [
    3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
    163, 195, 227, 258,
  ]
  private static let lengthMore = [
    0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
  ]
  private static let farBase = [
    1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537,
    2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
  ]
  private static let farMore = [
    0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13,
    13,
  ]
  private static let fixed = (
    Huffman(
      ([Int](repeating: 8, count: 144) + [Int](repeating: 9, count: 112)
        + [Int](repeating: 7, count: 24) + [Int](repeating: 8, count: 8))[...]),
    Huffman([Int](repeating: 5, count: 30)[...])
  )

  /// `most`: more than that is no file of anybody's, but one made to fill the phone.
  static func raw(_ bytes: ArraySlice<UInt8>, most: Int = 1 << 30) throws -> [UInt8] {
    var out: [UInt8] = []
    var at = bytes.startIndex
    var (held, have): (UInt32, Int) = (0, 0)
    func bits(_ count: Int) throws -> Int {
      while have < count {
        guard at < bytes.endIndex else { throw Wrong.damaged }
        held |= UInt32(bytes[at]) << UInt32(have)
        at += 1
        have += 8
      }
      defer {
        held >>= UInt32(count)
        have -= count
      }
      return Int(held & ((1 << UInt32(count)) - 1))
    }
    func symbol(_ code: borrowing Huffman) throws -> Int {
      var (value, first, index) = (0, 0, 0)
      for length in 1..<16 {
        value |= try bits(1)
        let count = code.counts[length]
        if value - count < first { return code.symbols[index + value - first] }
        index += count
        first = (first + count) << 1
        value <<= 1
      }
      throw Wrong.damaged
    }
    var isLast = false
    while !isLast {
      isLast = try bits(1) == 1
      let (letters, distances): (Huffman, Huffman)
      switch try bits(2) {
      case 0:
        (held, have) = (0, 0)
        guard at + 4 <= bytes.endIndex else { throw Wrong.damaged }
        let size = Int(bytes[at]) | Int(bytes[at + 1]) << 8
        at += 4
        guard at + size <= bytes.endIndex else { throw Wrong.damaged }
        out.append(contentsOf: bytes[at..<(at + size)])
        at += size
        continue
      case 1: (letters, distances) = fixed
      case 2:
        let (many, far, codes) = (try bits(5) + 257, try bits(5) + 1, try bits(4) + 4)
        var lengths = [Int](repeating: 0, count: 19)
        let order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]
        for i in 0..<codes { lengths[order[i]] = try bits(3) }
        let code = Huffman(lengths[...])
        lengths = []
        while lengths.count < many + far {
          let next = try symbol(code)
          switch next {
          case ..<16: lengths.append(next)
          case 16:
            guard let last = lengths.last else { throw Wrong.damaged }
            lengths += [Int](repeating: last, count: 3 + (try bits(2)))
          case 17: lengths += [Int](repeating: 0, count: 3 + (try bits(3)))
          default: lengths += [Int](repeating: 0, count: 11 + (try bits(7)))
          }
        }
        guard lengths.count == many + far else { throw Wrong.damaged }
        (letters, distances) = (Huffman(lengths[..<many]), Huffman(Array(lengths[many...])[...]))
      default: throw Wrong.damaged
      }
      while true {
        let next = try symbol(letters)
        if next < 256 {
          out.append(UInt8(next))
        } else if next == 256 {
          break
        } else {
          guard next - 257 < lengthBase.count else { throw Wrong.damaged }
          let length = lengthBase[next - 257] + (try bits(lengthMore[next - 257]))
          let code = try symbol(distances)
          guard code < farBase.count else { throw Wrong.damaged }
          let far = farBase[code] + (try bits(farMore[code]))
          guard far <= out.count else { throw Wrong.damaged }
          for _ in 0..<length { out.append(out[out.count - far]) }
        }
        if out.count > most { throw Wrong.tooLarge }
      }
    }
    return out
  }

  static func gzip(_ bytes: [UInt8]) throws -> [UInt8] {
    guard bytes.count > 18, bytes[0] == 0x1F, bytes[1] == 0x8B, bytes[2] == 8 else {
      throw Wrong.damaged
    }
    let flags = bytes[3]
    var at = 10
    if flags & 4 != 0 { at += 2 + Int(bytes[at]) + Int(bytes[at + 1]) << 8 }
    for bit: UInt8 in [8, 16] where flags & bit != 0 {
      while at < bytes.count, bytes[at] != 0 { at += 1 }
      at += 1
    }
    if flags & 2 != 0 { at += 2 }
    guard at < bytes.count - 8 else { throw Wrong.damaged }
    return try raw(bytes[at..<(bytes.count - 8)])
  }
}

/// Zip files: written as they are, without packing, so that whatever there is can open them; read packed or not.
enum Zip {
  enum Wrong: Error { case notOne, damaged, tooLarge }

  private static let table: [UInt32] = (0..<256).map { n in
    (0..<8).reduce(UInt32(n)) { c, _ in c & 1 == 1 ? 0xEDB8_8320 ^ (c >> 1) : c >> 1 }
  }
  static func sum(_ bytes: some Sequence<UInt8>, after before: UInt32 = 0) -> UInt32 {
    var sum = ~before
    for byte in bytes { sum = table[Int((sum ^ UInt32(byte)) & 0xFF)] ^ (sum >> 8) }
    return ~sum
  }

  /// Writes one file after another, so that a lifetime is never in memory at once.
  struct Writer {
    private let handle: FileHandle
    private let time: UInt16
    private let date: UInt16
    private var directory = Data()
    private var offset = 0
    private var count = 0

    init(to file: URL, at moment: Moment) throws {
      try Data().write(to: file)
      handle = try FileHandle(forWritingTo: file)
      let (day, minutes) = moment.wall(in: "UTC")
      let (year, month, dayOfMonth) = day.parts
      let second = Int(moment.ms.flooredDivision(by: 1000) % 60)
      time = UInt16(minutes / 60 << 11 | minutes % 60 << 5 | second >> 1)
      date = UInt16(max(0, year - 1980) << 9 | month << 5 | dayOfMonth)
    }

    private static func put(_ data: inout Data, _ numbers: (Int, Int)...) {
      for (value, size) in numbers {
        for i in 0..<size { data.append(UInt8(truncatingIfNeeded: value >> (8 * i))) }
      }
    }

    mutating func add(_ name: String, _ data: Data) throws {
      let sum = Int(Zip.sum(data))
      let name = Data(name.utf8)
      guard offset + data.count < 0xFFFF_FFFF else { throw Wrong.tooLarge }
      var head = Data()
      Self.put(
        &head, (0x0403_4B50, 4), (20, 2), (0x0800, 2), (0, 2), (Int(time), 2), (Int(date), 2),
        (sum, 4), (data.count, 4), (data.count, 4), (name.count, 2), (0, 2))
      try handle.write(contentsOf: head + name)
      try handle.write(contentsOf: data)
      Self.put(
        &directory, (0x0201_4B50, 4), (20, 2), (20, 2), (0x0800, 2), (0, 2), (Int(time), 2),
        (Int(date), 2), (sum, 4), (data.count, 4), (data.count, 4), (name.count, 2), (0, 2), (0, 2),
        (0, 2), (0, 2), (0, 4), (offset, 4))
      directory.append(name)
      offset += head.count + name.count + data.count
      count += 1
    }

    func end() throws {
      var tail = Data()
      // More files than the old count can say: the count is said again in the newer way.
      let isMany = count >= 0xFFFF
      if isMany {
        Self.put(
          &tail, (0x0606_4B50, 4), (44, 8), (45, 2), (45, 2), (0, 4), (0, 4), (count, 8),
          (count, 8),
          (directory.count, 8), (offset, 8), (0x0706_4B50, 4), (0, 4),
          (offset + directory.count, 8),
          (1, 4))
      }
      let said = isMany ? 0xFFFF : count
      Self.put(
        &tail, (0x0605_4B50, 4), (0, 2), (0, 2), (said, 2), (said, 2), (directory.count, 4),
        (offset, 4), (0, 2))
      try handle.write(contentsOf: directory)
      try handle.write(contentsOf: tail)
      try handle.synchronize()
      try handle.close()
    }
  }

  static func read(_ bytes: [UInt8]) throws -> [(name: String, data: [UInt8])] {
    func number(_ at: Int, _ size: Int) throws -> Int {
      guard at >= 0, at + size <= bytes.count else { throw Wrong.damaged }
      return (0..<size).reduce(0) { $0 | Int(bytes[at + $1]) << (8 * $1) }
    }
    // The end of the directory is at the very end, unless there is a comment after it.
    var end = bytes.count - 22
    while end >= max(0, bytes.count - 66_000), try number(end, 4) != 0x0605_4B50 { end -= 1 }
    guard end >= 0, try number(end, 4) == 0x0605_4B50 else { throw Wrong.notOne }
    var count = try number(end + 10, 2)
    var at = try number(end + 16, 4)
    if count == 0xFFFF, end >= 76, try number(end - 20, 4) == 0x0706_4B50 {
      let record = try number(end - 12, 8)
      count = try number(record + 32, 8)
      at = try number(record + 48, 8)
    }
    var out: [(String, [UInt8])] = []
    var all = 0
    for _ in 0..<count {
      guard try number(at, 4) == 0x0201_4B50 else { throw Wrong.damaged }
      let (method, packed, size) = (
        try number(at + 10, 2), try number(at + 20, 4), try number(at + 24, 4)
      )
      let (name, extra, comment) = (
        try number(at + 28, 2), try number(at + 30, 2), try number(at + 32, 2)
      )
      let local = try number(at + 42, 4)
      guard at + 46 + name <= bytes.count else { throw Wrong.damaged }
      let words = String(decoding: bytes[(at + 46)..<(at + 46 + name)], as: UTF8.self)
      let start = local + 30 + (try number(local + 26, 2)) + (try number(local + 28, 2))
      guard start + packed <= bytes.count else { throw Wrong.damaged }
      all += size
      guard all < 1 << 30 else { throw Wrong.tooLarge }
      if !words.hasSuffix("/") {
        switch method {
        case 0: out.append((words, Array(bytes[start..<(start + packed)])))
        case 8:
          do {
            out.append((words, try Inflate.raw(bytes[start..<(start + packed)], most: 1 << 29)))
          } catch { throw Wrong.damaged }
        default: throw Wrong.damaged
        }
      }
      at += 46 + name + extra + comment
    }
    return out
  }
}
