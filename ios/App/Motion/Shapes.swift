import Foundation
import simd

/// A corner of what stands in space: see Machine.metal.
nonisolated struct Corner {
  var p: SIMD4<Float>
  var n: SIMD4<Float>
  var uv: SIMD4<Float>
}

/// Bodies made of a few words: rollers, boxes, plates with holes, wheels with teeth.
nonisolated struct Solid {
  var corners: [Corner] = []
  var order: [UInt32] = []
  /// What the next parts are made of, and where they are put.
  var of: Float = 0
  var place = matrix_identity_float4x4

  private mutating func add(_ p: SIMD3<Float>, _ n: SIMD3<Float>, _ uv: SIMD2<Float> = .zero) {
    let at = place * SIMD4(p, 1)
    let way = place * SIMD4(n, 0)
    corners.append(Corner(p: [at.x, at.y, at.z, of], n: way, uv: [uv.x, uv.y, 0, 0]))
  }
  private mutating func quad(_ first: UInt32) {
    order += [first, first + 1, first + 2, first + 2, first + 1, first + 3]
  }

  /// A roller along z. `ends`: what its ends are made of, if of something else.
  mutating func roller(_ radius: Float, _ length: Float, sides: Int = 56, ends: Float? = nil) {
    let half = length / 2
    for i in 0..<sides {
      let first = UInt32(corners.count)
      for j in [i, i + 1] {
        let a = Float(j) / Float(sides) * 2 * .pi
        let n = SIMD3<Float>(cos(a), sin(a), 0)
        for z in [-half, half] {
          add(n * radius + SIMD3(0, 0, z), n, [Float(j) / Float(sides), z > 0 ? 1 : 0])
        }
      }
      quad(first)
    }
    let was = of
    of = ends ?? of
    for z in [-half, half] {
      let middle = UInt32(corners.count)
      let n = SIMD3<Float>(0, 0, z > 0 ? 1 : -1)
      add([0, 0, z], n)
      for j in 0...sides {
        let a = Float(j) / Float(sides) * 2 * .pi
        // (How many turns of paper there are between the middle and here.)
        add([cos(a) * radius, sin(a) * radius, z], n, [ends == nil ? 0 : 13, 0])
      }
      for j in 0..<UInt32(sides) { order += [middle, middle + 1 + j, middle + 2 + j] }
    }
    of = was
  }

  mutating func ring(_ radius: Float, _ thick: Float, sides: Int = 60, round: Int = 10) {
    for i in 0..<sides {
      for k in 0..<round {
        let first = UInt32(corners.count)
        for (u, v) in [(i, k), (i, k + 1), (i + 1, k), (i + 1, k + 1)] {
          let a = Float(u) / Float(sides) * 2 * .pi
          let b = Float(v) / Float(round) * 2 * .pi
          let out = SIMD3<Float>(cos(a), sin(a), 0)
          let n = out * cos(b) + SIMD3(0, 0, sin(b))
          add(out * radius + n * thick, n)
        }
        quad(first)
      }
    }
  }

  mutating func box(_ w: Float, _ h: Float, _ d: Float, round: Float = 0.3) {
    let (a, b) = (w / 2, h / 2)
    let r = min(round, a, b)
    let middles: [SIMD2<Float>] = [
      [a - r, b - r], [r - a, b - r], [r - a, r - b], [a - r, r - b],
    ]
    var edge: [SIMD2<Float>] = []
    for (i, middle) in middles.enumerated() {
      for k in 0...4 {
        let turn = (Float(i) + Float(k) / 4) * .pi / 2
        edge.append(middle + r * SIMD2(cos(turn), sin(turn)))
      }
    }
    plate(edge, depth: d)
  }

  /// A plate with this edge, and holes in it. Its middle is at `lift`.
  mutating func plate(
    _ edge: [SIMD2<Float>], holes: [[SIMD2<Float>]] = [], depth: Float, lift: Float = 0
  ) {
    let half = depth / 2
    let (points, faces) = Self.cut(edge, holes: holes)
    for z in [half, -half] {
      let first = UInt32(corners.count)
      for p in points { add([p.x, p.y, z + lift], [0, 0, z > 0 ? 1 : -1]) }
      for i in faces { order.append(first + UInt32(i)) }
    }
    for loop in [edge] + holes {
      for i in loop.indices {
        let (p, q) = (loop[i], loop[(i + 1) % loop.count])
        let way = q - p
        guard length(way) > 0.0001 else { continue }
        let n = normalize(SIMD2(way.y, -way.x))
        let first = UInt32(corners.count)
        for point in [p, q] {
          for z in [-half, half] { add([point.x, point.y, z + lift], [n.x, n.y, 0]) }
        }
        quad(first)
      }
    }
  }

  /// A wheel with teeth, and a hole in its middle.
  mutating func gear(_ radius: Float, teeth: Int, depth: Float) {
    let count = teeth * 4
    func at(_ i: Int, _ r: Float) -> SIMD2<Float> {
      let a = Float(i) / Float(count) * 2 * .pi
      return r * SIMD2(cos(a), sin(a))
    }
    let outer = (0..<count).map { at($0, $0 % 4 < 2 ? radius + 0.34 : radius - 0.2) }
    let inner = (0..<count).map { at($0, radius * 0.55) }
    for i in 0..<count {
      let j = (i + 1) % count
      for z in [depth / 2, -depth / 2] {
        let first = UInt32(corners.count)
        for p in [outer[i], outer[j], inner[i], inner[j]] {
          add([p.x, p.y, z], [0, 0, z > 0 ? 1 : -1])
        }
        quad(first)
      }
      for (p, q) in [(outer[i], outer[j]), (inner[j], inner[i])] {
        let n = normalize(SIMD2(q.y - p.y, p.x - q.x))
        let first = UInt32(corners.count)
        for point in [p, q] {
          for z in [-depth / 2, depth / 2] { add([point.x, point.y, z], [n.x, n.y, 0]) }
        }
        quad(first)
      }
    }
  }

  // MARK: - Cutting a flat shape into triangles

  static func cut(_ edge: [SIMD2<Float>], holes: [[SIMD2<Float>]] = []) -> ([SIMD2<Float>], [Int]) {
    func area(_ a: SIMD2<Float>, _ b: SIMD2<Float>, _ c: SIMD2<Float>) -> Float {
      (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
    }
    func size(_ loop: [SIMD2<Float>]) -> Float {
      var sum: Float = 0
      for i in loop.indices {
        let (p, q) = (loop[i], loop[(i + 1) % loop.count])
        sum += p.x * q.y - q.x * p.y
      }
      return sum
    }
    var loop = size(edge) < 0 ? edge.reversed() : edge
    // Each hole is joined to the edge by a cut, where the two are nearest.
    for hole in holes {
      let hole = size(hole) > 0 ? hole.reversed() : hole
      var best = (0, 0, Float.infinity)
      for (i, p) in loop.enumerated() {
        for (j, q) in hole.enumerated() where distance_squared(p, q) < best.2 {
          best = (i, j, distance_squared(p, q))
        }
      }
      let round = (0...hole.count).map { hole[(best.1 + $0) % hole.count] }
      loop.insert(contentsOf: round + [loop[best.0]], at: best.0 + 1)
    }
    var left = Array(loop.indices)
    var faces: [Int] = []
    func around(_ i: Int) -> (Int, Int, Int) {
      (left[(i + left.count - 1) % left.count], left[i], left[(i + 1) % left.count])
    }
    while left.count > 3 {
      let ear = left.indices.first { i in
        let (a, b, c) = around(i)
        let (p, q, r) = (loop[a], loop[b], loop[c])
        guard area(p, q, r) > 1e-6 else { return false }
        return !left.contains { k in
          let x = loop[k]
          if x == p || x == q || x == r { return false }
          return area(p, q, x) >= 0 && area(q, r, x) >= 0 && area(r, p, x) >= 0
        }
      }
      if let ear {
        let (a, b, c) = around(ear)
        faces += [a, b, c]
        left.remove(at: ear)
      } else {
        // (Three in a line, as at a cut: nothing is lost with the one in the middle.)
        func bend(_ i: Int) -> Float {
          let (a, b, c) = around(i)
          return abs(area(loop[a], loop[b], loop[c]))
        }
        left.remove(at: left.indices.min { bend($0) < bend($1) } ?? 0)
      }
    }
    return (loop, faces + left)
  }
}

/// Where things are put, and how they are seen.
nonisolated enum Turn {
  static func move(_ x: Float, _ y: Float, _ z: Float) -> float4x4 {
    var m = matrix_identity_float4x4
    m.columns.3 = [x, y, z, 1]
    return m
  }
  static func z(_ a: Float) -> float4x4 {
    float4x4([cos(a), sin(a), 0, 0], [-sin(a), cos(a), 0, 0], [0, 0, 1, 0], [0, 0, 0, 1])
  }
  static func y(_ a: Float) -> float4x4 {
    float4x4([cos(a), 0, -sin(a), 0], [0, 1, 0, 0], [sin(a), 0, cos(a), 0], [0, 0, 0, 1])
  }
  static func size(_ x: Float, _ y: Float, _ z: Float) -> float4x4 {
    float4x4(diagonal: [x, y, z, 1])
  }
  static func look(from eye: SIMD3<Float>, at: SIMD3<Float>, up: SIMD3<Float>) -> float4x4 {
    let back = normalize(eye - at)
    let right = normalize(cross(up, back))
    let top = cross(back, right)
    return float4x4(
      [right.x, top.x, back.x, 0], [right.y, top.y, back.y, 0], [right.z, top.z, back.z, 0],
      [-dot(right, eye), -dot(top, eye), -dot(back, eye), 1])
  }
  /// `lens` in degrees from top to bottom.
  static func lens(_ lens: Float, wide: Float, near: Float, far: Float) -> float4x4 {
    let h = 1 / tan(lens * .pi / 360)
    let d = far / (near - far)
    return float4x4([h / wide, 0, 0, 0], [0, h, 0, 0], [0, 0, d, -1], [0, 0, d * near, 0])
  }
  static func flat(_ half: SIMD2<Float>, near: Float, far: Float) -> float4x4 {
    let d = 1 / (near - far)
    return float4x4(
      [1 / half.x, 0, 0, 0], [0, 1 / half.y, 0, 0], [0, 0, d, 0], [0, 0, d * near, 1])
  }
}
