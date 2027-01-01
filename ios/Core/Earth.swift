import Foundation

enum Earth {
  private static let rad = Double.pi / 180
  static func kilometres(_ lat1: Double, _ lng1: Double, _ lat2: Double, _ lng2: Double) -> Double {
    let (a, b) = (sin((lat2 - lat1) * rad / 2), sin((lng2 - lng1) * rad / 2))
    let it = a * a + cos(lat1 * rad) * cos(lat2 * rad) * b * b
    return 2 * 6371.0088 * asin(min(1, it.squareRoot()))
  }
}

/// The world's towns, with which the phone names a spot by itself. Made from GeoNames' list by the repository's
/// `scripts/places.ts`: `apps/web/public/geo/places.bin`.
public final class Towns: Sendable {
  /// A spot is named by the nearest town within this many kilometres, and beyond that by the region of the nearest.
  static let near = 25.0
  static let region = 250.0
  private static let cells = 360 * 180

  public struct Wrong: Error {}

  public let count: Int
  private let cellStart: [UInt32]
  private let east: [UInt16]
  private let north: [UInt16]
  private let regionOf: [UInt16]
  private let names: [UInt8]
  private let nameStart: [UInt32]
  private let regions: [String]

  /// As the file is, packed.
  public convenience init(packed: Data) throws { try self.init(Inflate.gzip([UInt8](packed))) }

  init(_ bytes: [UInt8]) throws {
    guard bytes.count > 24, bytes.starts(with: Array("FDGEO1".utf8)) else { throw Wrong() }
    var at = 8
    func u32() -> Int {
      defer { at += 4 }
      return (0..<4).reduce(0) { $0 | Int(bytes[at + $1]) << (8 * $1) }
    }
    let (count, many, letters) = (u32(), u32(), u32())
    at = 24
    guard bytes.count >= 24 + (Self.cells + 1) * 4 + count * 8 + letters else { throw Wrong() }
    func u16s() -> [UInt16] {
      defer { at += count * 2 }
      return (0..<count).map { UInt16(bytes[at + $0 * 2]) | UInt16(bytes[at + $0 * 2 + 1]) << 8 }
    }
    self.count = count
    cellStart = (0...Self.cells).map { _ in UInt32(u32()) }
    east = u16s()
    north = u16s()
    regionOf = u16s()
    at += count  // the populations, which nothing here asks for
    var start: UInt32 = 0
    var starts: [UInt32] = [0]
    starts.reserveCapacity(count + 1)
    for length in bytes[at..<(at + count)] {
      start += UInt32(length)
      starts.append(start)
    }
    at += count
    nameStart = starts
    names = Array(bytes[at..<(at + letters)])
    at += letters
    var all: [String] = []
    for _ in 0..<many {
      guard at < bytes.count, at + 1 + Int(bytes[at]) <= bytes.count else { throw Wrong() }
      let length = Int(bytes[at])
      all.append(String(decoding: bytes[(at + 1)..<(at + 1 + length)], as: UTF8.self))
      at += 1 + length
    }
    regions = all
  }

  func nearest(_ lat: Double, _ lng: Double, within: Double)
    -> (name: String, region: String, kilometres: Double)?
  {
    // The cells that a circle of that size can reach. Near a pole every cell of the row is looked at.
    let dLat = within / 111.19
    let (south, top) = (max(-90, lat - dLat), min(90, lat + dLat))
    let widest = cos(min(89.99, max(abs(south), abs(top))) * .pi / 180)
    let dLng = min(180, dLat / widest)
    let rows = max(0, Int(south.rounded(.down)) + 90)...min(179, Int(top.rounded(.down)) + 90)
    let west = Int((lng - dLng).rounded(.down))
    let columns = dLng >= 180 ? 360 : Int((lng + dLng).rounded(.down)) - west + 1
    var (best, far) = (-1, within)
    for row in rows {
      for k in 0..<min(360, columns) {
        // Across the antimeridian the columns go round.
        let column = (((west + k + 180) % 360) + 360) % 360
        let cell = row * 360 + column
        for i in Int(cellStart[cell])..<Int(cellStart[cell + 1]) {
          let there = Earth.kilometres(
            lat, lng, Double(row - 90) + Double(north[i]) / 65536,
            Double(column - 180) + Double(east[i]) / 65536)
          if there <= far { (best, far) = (i, there) }
        }
      }
    }
    guard best >= 0 else { return nil }
    let name = names[Int(nameStart[best])..<Int(nameStart[best + 1])]
    let region = Int(regionOf[best])
    return (
      String(decoding: name, as: UTF8.self),
      regions.indices.contains(region) ? regions[region] : "",
      far
    )
  }

  /// "Brooklyn, New York", "somewhere over Nebraska", "at sea".
  public func name(_ latitude: Double, _ longitude: Double) -> String {
    if let town = nearest(latitude, longitude, within: Self.near) {
      return town.region.isEmpty || town.region == town.name
        ? town.name : "\(town.name), \(town.region)"
    }
    if let far = nearest(latitude, longitude, within: Self.region), !far.region.isEmpty {
      return "somewhere over \(far.region)"
    }
    return latitude < -60 ? "Antarctica" : "at sea"
  }
}
