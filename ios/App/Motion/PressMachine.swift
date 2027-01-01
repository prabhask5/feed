import CoreText
import MetalKit
import SwiftUI
import simd

/// One moment of the press: everything that is seen of it follows from this.
nonisolated struct PressMoment {
  struct Camera {
    var eye: SIMD3<Float>
    var at: SIMD3<Float>
    var lens: Float
    var roll: Float = 0
    /// Over Bringing your papers in, and over Connect.
    static let papers = Camera(eye: [17, 13, 50], at: [3.4, 0.2, 0], lens: 37)
    static let connect = Camera(eye: [-13, 11, 52], at: [0.6, -1.6, 0], lens: 40)
  }
  var camera = Camera.papers
  /// How far everything has turned.
  var phase = 0.0
  /// How far the paper has been drawn in, and whether it is printed on.
  var thread = 1.0
  var isInked = true
  /// How many papers have fallen at most. 0: none fall.
  var papers = Int.max
  /// How much is left on the reel.
  var reel = 1.0
  /// Ink in the air.
  var drops = false
}

private nonisolated struct World {
  var view = matrix_identity_float4x4
  var sun = matrix_identity_float4x4
  var eye = SIMD4<Float>()
  var toSun = SIMD4<Float>()
  var sunlight = SIMD4<Float>()
  var sky = SIMD4<Float>()
  var ground = SIMD4<Float>()
  var fog = SIMD4<Float>()
  var air = SIMD4<Float>()
  // (Eight each, as the shader has them.)
  var colours = (
    SIMD4<Float>(), SIMD4<Float>(), SIMD4<Float>(), SIMD4<Float>(), SIMD4<Float>(), SIMD4<Float>(),
    SIMD4<Float>(), SIMD4<Float>()
  )
  var metals = (
    SIMD4<Float>(), SIMD4<Float>(), SIMD4<Float>(), SIMD4<Float>(), SIMD4<Float>(), SIMD4<Float>(),
    SIMD4<Float>(), SIMD4<Float>()
  )
}
private nonisolated struct Placed {
  var model = matrix_identity_float4x4
  var tint = SIMD4<Float>()
  var more = SIMD4<Float>()
}

private nonisolated func light(_ c: Hue) -> SIMD3<Float> {
  func one(_ x: Double) -> Float { Float(x <= 0.04045 ? x / 12.92 : pow((x + 0.055) / 1.055, 2.4)) }
  return [one(c.r), one(c.g), one(c.b)]
}

/// The press: three cylinders, a reel, a web that runs through them, and papers that fall. One for the app.
final class PressMachine {
  static let shared = PressMachine()

  private enum Stuff {
    static let iron: Float = 0, spot: Float = 1, pale: Float = 2, paper: Float = 3,
      floor: Float = 4, steel: Float = 5, brass: Float = 6, wound: Float = 7
  }
  /// What moves as one: a stretch of the order of corners.
  private struct Part {
    var first: Int
    var count: Int
  }
  private let scene: PaperScene
  private let look: any MTLRenderPipelineState
  private let shade: any MTLRenderPipelineState
  private let solid: any MTLDepthStencilState
  private let shadow: any MTLTexture
  private let corners: any MTLBuffer
  private let order: any MTLBuffer
  private let bodies: [any MTLBuffer]
  private var nth = 0
  private var parts: [Part] = []
  private var print: (any MTLTexture)?
  private var printed: Paper?

  private static let wide: Float = 11
  private static let along = 220
  private static let nip: Float = 0.455
  private static let fallen = 15
  private static let drops = 90
  /// Where a place of the drawing is: it was drawn 390 wide, ten to one.
  private static func at(_ x: Float, _ y: Float) -> SIMD3<Float> {
    [(x - 195) / 10, (170 - y) / 10, 0]
  }

  /// The rollers: where, how large, how fast, and what they are made of.
  private static let rollers: [(x: Float, y: Float, radius: Float, speed: Float, of: Float)] = [
    (62, 150, 4.7, 1, Stuff.paper), (190, 90, 3.7, 1.27, Stuff.spot),
    (190, 166, 3.7, -1.27, Stuff.pale),
    (124, 66, 1.1, 4.4, Stuff.steel), (268, 126, 1.2, 4, Stuff.steel),
    (228, 62, 1.5, -3.1, Stuff.spot),
  ]

  private init?() {
    guard let scene = PaperScene.shared else { return nil }
    self.scene = scene
    let device = scene.device
    let drawn = MTLRenderPipelineDescriptor()
    drawn.vertexFunction = scene.library.makeFunction(name: "machinePoint")
    drawn.fragmentFunction = scene.library.makeFunction(name: "machineInk")
    drawn.rasterSampleCount = PaperScene.samples
    drawn.colorAttachments[0].pixelFormat = PaperScene.colour
    drawn.depthAttachmentPixelFormat = PaperScene.depth
    let dark = MTLRenderPipelineDescriptor()
    dark.vertexFunction = scene.library.makeFunction(name: "machineShade")
    dark.depthAttachmentPixelFormat = .depth32Float
    let depth = MTLDepthStencilDescriptor()
    depth.depthCompareFunction = .less
    depth.isDepthWriteEnabled = true
    let map = MTLTextureDescriptor.texture2DDescriptor(
      pixelFormat: .depth32Float, width: 1024, height: 1024, mipmapped: false)
    map.usage = [.renderTarget, .shaderRead]
    map.storageMode = .private
    let (shape, parts) = Self.build()
    let count = 10 + Self.fallen + Self.drops
    let rooms = (0..<3).compactMap { _ in
      device.makeBuffer(length: count * MemoryLayout<Placed>.stride, options: .storageModeShared)
    }
    guard let look = try? device.makeRenderPipelineState(descriptor: drawn),
      let shade = try? device.makeRenderPipelineState(descriptor: dark),
      let solid = device.makeDepthStencilState(descriptor: depth),
      let shadow = device.makeTexture(descriptor: map),
      let corners = device.makeBuffer(
        bytes: shape.corners, length: shape.corners.count * MemoryLayout<Corner>.stride,
        options: .storageModeShared),
      let order = device.makeBuffer(
        bytes: shape.order, length: shape.order.count * 4, options: .storageModeShared),
      rooms.count == 3
    else { return nil }
    self.look = look
    self.shade = shade
    self.solid = solid
    self.shadow = shadow
    self.corners = corners
    self.order = order
    self.parts = parts
    bodies = rooms
  }

  // MARK: - What it is made of

  /// Parts: what stands still, the six rollers, the flywheel, the web before and after it is printed, a paper, a drop.
  private static func build() -> (Solid, [Part]) {
    var s = Solid()
    var parts: [Part] = []
    func part(_ make: (inout Solid) -> Void) {
      let first = s.order.count
      make(&s)
      parts.append(Part(first: first, count: s.order.count - first))
    }
    func arc(_ x: Float, _ y: Float, _ r: Float) -> [SIMD2<Float>] {
      (0..<28).map { [x + r * cos(Float($0) / 14 * .pi), y + r * sin(Float($0) / 14 * .pi)] }
    }
    func bend(_ p: SIMD2<Float>, _ c: SIMD2<Float>, _ q: SIMD2<Float>) -> [SIMD2<Float>] {
      (1...8).map { i in
        let t = Float(i) / 8
        let (a, b, d): (Float, Float, Float) = ((1 - t) * (1 - t), 2 * t * (1 - t), t * t)
        return p * a + c * b + q * d
      }
    }
    part { s in
      // A wall behind with an arch, and posts in front.
      s.of = Stuff.iron
      var wall: [SIMD2<Float>] = [[-15.5, -9], [10.6, -9], [10.6, 4.5]]
      wall += bend([10.6, 4.5], [10.4, 7.2], [7.6, 7.2]) + [[4.8, 7.2]]
      wall +=
        bend([4.8, 7.2], [4.6, 14.6], [-0.5, 14.6])
        + bend([-0.5, 14.6], [-5.4, 14.6], [-5.6, 8.2])
      wall += [[-9, 8.2]] + bend([-9, 8.2], [-15.5, 8.2], [-15.5, 1])
      s.plate(
        wall, holes: [arc(-9.6, -4.6, 2.6), arc(6.4, -4.4, 2.4)], depth: 1.4, lift: -wide / 2 - 1.55
      )
      func put(_ x: Float, _ y: Float, _ z: Float) { s.place = Turn.move(x, y, z) }
      let front = wide / 2
      put(at(190, 0).x, -5.6, front + 1.4)
      s.box(2.4, 7.2, 1.3)
      put(at(62, 0).x, -3.6, front + 1.2)
      s.box(1.3, 11, 1)
      put(at(268, 0).x, -3, front + 1.2)
      s.box(1.2, 9.6, 1)
      put(-2.6, -9.4, 0)
      s.box(27, 1.5, wide + 4.4)
      // The folder, and the table the papers fall on.
      let folder = at(290, 212)
      put(folder.x, folder.y, 0)
      s.plate([[-0.9, -1.7], [0.9, -1.7], [1.7, 1.6], [-1.7, 1.6]], depth: 8.8)
      put(at(343, 0).x, -8.9, 0)
      s.box(9.9, 3, 11.2)
      s.of = Stuff.steel
      put(at(343, 0).x, -6.9, 0)
      s.box(9.4, 0.7, 10.6)
      s.of = Stuff.brass
      for (x, y) in [(190, 166), (190, 90), (62, 150), (268, 126)] as [(Float, Float)] {
        let p = at(x, y)
        put(p.x, p.y, front + 2.1)
        s.roller(0.85, 0.5, sides: 24)
      }
      s.of = Stuff.floor
      s.place = matrix_identity_float4x4
      let first = UInt32(s.corners.count)
      for (x, z) in [(-200, -100), (-200, 100), (200, -100), (200, 100)] as [(Float, Float)] {
        s.corners.append(Corner(p: [x, -10.3, z, Stuff.floor], n: [0, 1, 0, 0], uv: .zero))
      }
      s.order += [first, first + 1, first + 2, first + 2, first + 1, first + 3]
    }
    for (i, roller) in rollers.enumerated() {
      part { s in
        let r = roller.radius
        s.of = roller.of
        s.place = matrix_identity_float4x4
        s.roller(r, wide, ends: i == 0 ? Stuff.wound : nil)
        if i == 0 {
          s.of = Stuff.iron
          s.place = Turn.move(0, 0, wide / 2 + 0.1)
          s.roller(1.1, 0.6, sides: 28)
        }
        guard i == 1 || i == 2 else { return }
        s.of = Stuff.iron
        for k in 0..<5 {
          let a = Float(k) / 5 * 2 * .pi
          s.place = Turn.move(cos(a) * r * 0.58, sin(a) * r * 0.58, wide / 2 + 0.02)
          s.roller(r * 0.2, 0.3, sides: 24)
        }
        s.of = Stuff.brass
        s.place = Turn.move(0, 0, wide / 2 + 0.05)
        s.ring(r * 0.93, 0.1)
        s.place = Turn.move(0, 0, -wide / 2 - 0.5) * Turn.z(i == 2 ? 0.12 : 0)
        s.gear(3.72, teeth: 26, depth: 0.7)
        guard i == 1 else { return }
        // Type stands out on the plate.
        s.of = Stuff.iron
        for row in 0..<9 {
          for k in 0..<3 {
            let a = Float(row) / 9 * 2 * .pi + 0.2
            let z = -3.6 + Float(k) * 3.6
            let long: Float = k == 0 ? 2.6 : 3
            s.place = Turn.z(a) * Turn.move(3.76, 0, z)
            s.box(0.16, k == 1 ? 0.9 : 0.32, long, round: 0.04)
            guard k != 1 else { continue }
            for j in 1..<3 {
              let short: Float = j == 2 ? 0.9 : 0
              s.place = Turn.z(a + Float(j) * 0.15) * Turn.move(3.75, 0, z - short / 2)
              s.box(0.14, 0.18, long - short, round: 0.04)
            }
          }
        }
      }
    }
    part { s in
      s.of = Stuff.iron
      s.place = matrix_identity_float4x4
      s.ring(6.6, 0.62)
      for i in 0..<3 {
        s.place = Turn.z(Float(i) / 3 * .pi)
        s.box(12.6, 0.7, 0.5)
      }
    }
    let way = Way3(
      [
        (62, 103), (92, 82), (119, 57), (140, 60), (166, 96), (190, 128.5), (214, 133), (246, 120),
        (266, 113),
        (282, 122), (288, 146), (290, 176), (290, 206),
      ].map { at($0.0, $0.1) })
    for (from, to) in [(Float(0), nip), (nip, Float(1))] {
      part { s in
        for i in 0...along {
          let q = from + (to - from) * Float(i) / Float(along)
          let p = way.at(q)
          let ahead = way.at(min(1, q + 0.004)) - way.at(max(0, q - 0.004))
          let n = normalize(SIMD3(-ahead.y, ahead.x, 0))
          let half = wide / 2 - 0.35 - max(0, (q - 0.8) / 0.2) * 2.1
          for z in [Float(-1), 1] {
            s.corners.append(
              Corner(
                p: [p.x, p.y, z * half, Stuff.paper], n: [n.x, n.y, 0, 0],
                uv: [z < 0 ? 1 : 0, -q * 7, 0, 0]))
          }
          if i < along {
            let k = UInt32(s.corners.count - 2)
            s.order += [k, k + 1, k + 2, k + 1, k + 3, k + 2]
          }
        }
      }
    }
    part { s in
      s.of = Stuff.paper
      s.place = matrix_identity_float4x4
      s.box(6.6, 0.5, 8.4, round: 0.2)
    }
    part { s in
      s.of = Stuff.spot
      let first = UInt32(s.corners.count)
      for n in [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
        as [SIMD3<Float>]
      {
        s.corners.append(Corner(p: SIMD4(n * 0.09, Stuff.spot), n: SIMD4(n, 0), uv: .zero))
      }
      for (a, b, c) in [
        (0, 2, 4), (2, 1, 4), (1, 3, 4), (3, 0, 4), (2, 0, 5), (1, 2, 5), (3, 1, 5), (0, 3, 5),
      ]
        as [(UInt32, UInt32, UInt32)]
      {
        s.order += [first + a, first + b, first + c]
      }
    }
    return (s, parts)
  }

  /// A way through points, by its length.
  private struct Way3 {
    private var points: [SIMD3<Float>] = []
    private var lengths: [Float] = [0]
    init(_ p: [SIMD3<Float>]) {
      // (Centripetal Catmull-Rom: it goes through each point and makes no loops.)
      let all = [p[0] * 2 - p[1]] + p + [p[p.count - 1] * 2 - p[p.count - 2]]
      for i in 1..<(all.count - 2) {
        let (a, b, c, d) = (all[i - 1], all[i], all[i + 1], all[i + 2])
        let t1 = sqrt(distance(a, b))
        let t2 = t1 + sqrt(distance(b, c))
        let t3 = t2 + sqrt(distance(c, d))
        for k in 0..<40 {
          let t = t1 + (t2 - t1) * Float(k) / 40
          let ab = a * ((t1 - t) / t1) + b * (t / t1)
          let bc = b * ((t2 - t) / (t2 - t1)) + c * ((t - t1) / (t2 - t1))
          let cd = c * ((t3 - t) / (t3 - t2)) + d * ((t - t2) / (t3 - t2))
          let abc = ab * ((t2 - t) / t2) + bc * (t / t2)
          let bcd = bc * ((t3 - t) / (t3 - t1)) + cd * ((t - t1) / (t3 - t1))
          points.append(abc * ((t2 - t) / (t2 - t1)) + bcd * ((t - t1) / (t2 - t1)))
        }
      }
      points.append(p[p.count - 1])
      for i in 1..<points.count {
        lengths.append(lengths[i - 1] + distance(points[i - 1], points[i]))
      }
    }
    func at(_ share: Float) -> SIMD3<Float> {
      let far = share * (lengths.last ?? 0)
      let i = min(max(1, lengths.firstIndex { $0 >= far } ?? 1), points.count - 1)
      let step = max(0.00001, lengths[i] - lengths[i - 1])
      return points[i - 1] + (points[i] - points[i - 1])
        * min(1, max(0, (far - lengths[i - 1]) / step))
    }
  }

  // MARK: - What is printed on the web

  private static func bare(_ paper: Paper) -> Hue {
    paper.night ? paper.ink.mixed(Hue(0xFFFFFF), 0.18) : Hue(0xFFFAF2)
  }
  private func dress(_ paper: Paper) {
    guard printed != paper else { return }
    printed = paper
    let white = UIColor(Self.bare(paper).color)
    let ink = UIColor(Hue(0x2A1A24).color)
    let picture = UIColor(paper.picture.color)
    if let print { scene.give(print) }
    Face.register()
    print = scene.picture(CGSize(width: 512, height: 512), scale: 1) {
      func fill(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ colour: UIColor) {
        colour.setFill()
        UIRectFill(CGRect(x: x, y: y, width: w, height: h))
      }
      fill(0, 0, 512, 512, white)
      let name = NSAttributedString(
        string: "Feed",
        attributes: [
          .font: UIFont(name: Face.name, size: 96) ?? .boldSystemFont(ofSize: 96),
          .foregroundColor: ink,
        ])
      let size = name.size()
      name.draw(at: CGPoint(x: 256 - size.width / 2, y: 54 - size.height / 2))
      fill(24, 108, 464, 3, ink)
      fill(24, 118, 464, 1, ink)
      fill(24, 130, 464, 120, picture)
      white.setFill()
      UIBezierPath(ovalIn: CGRect(x: 330, y: 146, width: 64, height: 64)).fill()
      for i in 0..<14 { fill(24 + CGFloat(i) * 34, 216 + CGFloat(i * 7 % 18), 5, 7, white) }
      for k in 0..<2 { fill(24, 268 + CGFloat(k) * 26, 464 - CGFloat(k) * 120, 15, ink) }
      for column in 0..<3 {
        for line in 0..<14 {
          fill(
            24 + CGFloat(column) * 160, 330 + CGFloat(line) * 12, line % 5 == 4 ? 90 : 144, 4, ink)
        }
      }
    }
  }

  // MARK: - Drawing it

  /// What is drawn in a frame: made once, used for its shadows and for itself.
  struct Frame {
    fileprivate var world: World
    fileprivate var room: any MTLBuffer
    fileprivate var draws: [(part: Int, body: Int, bodies: Int, count: Int)]
  }

  /// Draws the shadows into the buffer. `draw` has to follow with the same buffer.
  func prepare(_ moment: PressMoment, paper: Paper, size: CGSize, into buffer: any MTLCommandBuffer)
    -> Frame?
  {
    dress(paper)
    nth = (nth + 1) % bodies.count
    let room = bodies[nth]
    let all = room.contents().bindMemory(to: Placed.self, capacity: 10 + Self.fallen + Self.drops)
    var draws: [(part: Int, body: Int, bodies: Int, count: Int)] = []
    let phase = moment.phase
    func put(_ part: Int, _ model: float4x4, count: Int? = nil, printed: Bool = false) {
      let at = draws.count
      all[at] = Placed(model: model, more: [printed ? 1 : 0, 0, 0, 0])
      draws.append((part, at, 1, count ?? parts[part].count))
    }
    put(0, matrix_identity_float4x4)
    for (i, roller) in Self.rollers.enumerated() {
      let p = Self.at(roller.x, roller.y)
      let reel = i == 0 ? Float(moment.reel) : 1
      let turn = Float(
        (-phase * Double(roller.speed) * 2.4).truncatingRemainder(dividingBy: 2 * .pi))
      put(1 + i, Turn.move(p.x, p.y, 0) * Turn.z(turn) * Turn.size(reel, reel, 1))
    }
    let fly = Self.at(62, 0).x - 1.2
    put(
      7,
      Turn.move(fly, 1.6, -Self.wide / 2 - 3.2)
        * Turn.z(Float((-phase * 1.2).truncatingRemainder(dividingBy: 2 * .pi))))
    for (i, (from, to)) in [(0, Double(Self.nip)), (Double(Self.nip), 1)].enumerated() {
      let share = Curve.part(moment.thread, from, to)
      guard share > 0 else { continue }
      put(
        8 + i, matrix_identity_float4x4, count: Int(share * Double(Self.along)) * 6,
        printed: i == 1 && moment.isInked)
    }

    // Papers: each falls in its own time onto the pile. Which one it is follows from the phase.
    var next = 10
    let beat = phase * 2.1
    let last = Int(beat.rounded(.down))
    let (over, table, mouth) = (Self.at(343, 0).x, Float(-6.2), Self.at(291, 214))
    let first = next
    for k in max(0, last - Self.fallen + 1)...max(0, last) where k < moment.papers && k <= last {
      let fall = Curve.clamp((beat - Double(k)) / 0.95)
      let above = min(last, moment.papers - 1) - k
      let pile = min(last + 1, 9)
      let y = table + Float(pile - 1 - above) * 0.62
      guard y >= -7 || fall < 1 else { continue }
      let out = Float(Curve.out(fall))
      let x = mouth.x + (over + Float(k * 37 % 5 - 2) * 0.08 - mouth.x) * out
      let high = mouth.y + (y - mouth.y) * Float(Curve.fall(fall))
      let model =
        Turn.move(x, high, Float(k * 53 % 7 - 3) * 0.09) * Turn.z(-1.3 * (1 - out))
        * Turn.y(Float(k * 29 % 9 - 4) * 0.012)
      let colour = light(Paper(weekday: [4, 3, 1, 0, 6, 5, 2][k % 7], night: false).paper)
      all[next] = Placed(model: model, tint: SIMD4(colour, 1))
      next += 1
    }
    if next > first { draws.append((10, first, next - first, parts[10].count)) }
    if moment.drops {
      let from = next
      for i in 0..<Self.drops {
        let t = Double(i)
        let a = Float((phase * 3 + t * 0.37).truncatingRemainder(dividingBy: 1))
        let size = Float((t * 0.618).truncatingRemainder(dividingBy: 1))
        let p = Self.at(190, 128)
        let x = p.x + cos(Float(i) * 2.4) * a * (2 + size * 6) + 0.5
        let y = p.y + sin(Float(i) * 1.7) * a * 4 + a * (1 - a) * 6
        let z = -5 + Float((t * 0.61).truncatingRemainder(dividingBy: 1)) * 11
        let large = (1 - a) * (0.5 + size)
        all[next] = Placed(model: Turn.move(x, y, z) * Turn.size(large, large, large))
        next += 1
      }
      draws.append((11, from, next - from, parts[11].count))
    }

    let frame = Frame(world: world(moment, paper: paper, size: size), room: room, draws: draws)
    let pass = MTLRenderPassDescriptor()
    pass.depthAttachment.texture = shadow
    pass.depthAttachment.loadAction = .clear
    pass.depthAttachment.storeAction = .store
    pass.depthAttachment.clearDepth = 1
    guard let encoder = buffer.makeRenderCommandEncoder(descriptor: pass) else { return nil }
    encoder.setRenderPipelineState(shade)
    encoder.setDepthStencilState(solid)
    run(frame, with: encoder)
    encoder.endEncoding()
    return frame
  }

  func draw(_ frame: Frame, with encoder: any MTLRenderCommandEncoder) {
    encoder.setRenderPipelineState(look)
    encoder.setDepthStencilState(solid)
    encoder.setFragmentTexture(print, index: 0)
    encoder.setFragmentTexture(shadow, index: 1)
    run(frame, with: encoder)
  }

  private func run(_ frame: Frame, with encoder: any MTLRenderCommandEncoder) {
    var world = frame.world
    let size = MemoryLayout<World>.stride
    encoder.setVertexBytes(&world, length: size, index: 2)
    encoder.setFragmentBytes(&world, length: size, index: 2)
    encoder.setVertexBuffer(corners, offset: 0, index: 0)
    encoder.setVertexBuffer(frame.room, offset: 0, index: 1)
    for one in frame.draws where one.count > 0 {
      encoder.setVertexBufferOffset(one.body * MemoryLayout<Placed>.stride, index: 1)
      encoder.drawIndexedPrimitives(
        type: .triangle, indexCount: one.count, indexType: .uint32, indexBuffer: order,
        indexBufferOffset: parts[one.part].first * 4, instanceCount: one.bodies)
    }
  }

  private func world(_ moment: PressMoment, paper: Paper, size: CGSize) -> World {
    var w = World()
    let (camera, night) = (moment.camera, paper.night)
    w.view =
      Turn.lens(camera.lens, wide: Float(size.width / max(1, size.height)), near: 0.5, far: 300)
      * Turn.look(from: camera.eye, at: camera.at, up: [camera.roll, 1, 0])
    let sun = SIMD3<Float>(-14, 26, 24)
    w.sun = Turn.flat([26, 23], near: 1, far: 80) * Turn.look(from: sun, at: .zero, up: [0, 1, 0])
    w.eye = SIMD4(camera.eye, 1)
    w.toSun = SIMD4(normalize(sun), 0)
    w.sunlight = SIMD4(light(Hue(0xFFF1DC)) * (night ? 3.1 : 2.6), 0)
    w.sky = SIMD4(light(Hue(0xFFF4E6)) * (night ? 1.5 : 2), 0)
    w.ground = SIMD4(light(Hue(0x5B4A58)) * (night ? 1.5 : 2), 0)
    w.fog = SIMD4(light(paper.paper), 1)
    w.air = [46, 120, Float((moment.phase * 1.05).truncatingRemainder(dividingBy: 1)), 0]
    let (bare, dark) = (Self.bare(paper), Hue(0x000000))
    w.colours = (
      SIMD4(light(night ? paper.paper.mixed(Hue(0x6A4A5C), 0.6) : Hue(0x3A2832)), 0.82),
      SIMD4(light(night ? paper.picture.mixed(paper.spot, 0.5) : paper.picture), 0.82),
      SIMD4(light(paper.picture.mixed(bare, 0.45)), 0.82), SIMD4(light(bare), 0.82),
      SIMD4(
        light(night ? paper.paper.mixed(dark, 0.1) : paper.paper.mixed(Hue(0xFFFFFF), 0.05)), 0.82),
      SIMD4(light(Hue(0xC9C3C6)), 0.38), SIMD4(light(Hue(0xD9A860)), 0.42), SIMD4(light(bare), 0.9)
    )
    w.metals.5.x = 0.55
    w.metals.6.x = 0.5
    return w
  }
}

// MARK: - As a picture on a page

/// The press in 3D: on Connect it threads itself, and while papers come in it runs.
struct PressPicture: View {
  /// How far paper has been drawn in, 0 to 1. From 0.5 on it is printed.
  var thread: Double
  var runs: Bool
  /// How much has been brought, 0 to 1. Nil: no papers fall.
  var share: Double?
  let paper: Paper
  var body: some View {
    PressWindow(thread: thread, runs: runs, share: share, paper: paper)
      .mask(
        LinearGradient(
          stops: [.init(color: .black, location: 0.8), .init(color: .clear, location: 1)],
          startPoint: .top, endPoint: .bottom)
      )
      .allowsHitTesting(false)
      .accessibilityHidden(true)
  }
}

private struct PressWindow: UIViewRepresentable {
  var thread: Double
  var runs: Bool
  var share: Double?
  let paper: Paper

  func makeCoordinator() -> PressRunner { PressRunner() }
  func makeUIView(context: Context) -> MTKView {
    let view = MTKView(frame: .zero, device: PaperScene.shared?.device)
    view.colorPixelFormat = PaperScene.colour
    view.depthStencilPixelFormat = PaperScene.depth
    view.sampleCount = PaperScene.samples
    view.clearDepth = 1
    view.isUserInteractionEnabled = false
    (view.layer as? CAMetalLayer)?.colorspace = CGColorSpace(name: CGColorSpace.sRGB)
    view.delegate = context.coordinator
    return view
  }
  func updateUIView(_ view: MTKView, context: Context) {
    context.coordinator.update(view, thread: thread, runs: runs, share: share, paper: paper)
  }
}

/// Follows what is asked of the press: its paper runs in and it gathers speed, and neither jumps.
private final class PressRunner: NSObject, MTKViewDelegate {
  private var moment = PressMoment()
  private var speed = 0.0
  private var goal = (thread: 0.0, runs: false, share: Double?.none)
  private var paper = Paper(weekday: 4, night: true)
  private var last: CFTimeInterval?
  private var isFirst = true

  func update(_ view: MTKView, thread: Double, runs: Bool, share: Double?, paper: Paper) {
    goal = (thread, runs, share)
    self.paper = paper
    moment.camera = share == nil ? .connect : .papers
    if isFirst {
      moment.thread = thread
      moment.phase = share == nil ? 0 : 3
      isFirst = false
    }
    let isStill = Press.isStill
    if isStill { moment.thread = thread }
    view.isPaused = isStill
    view.enableSetNeedsDisplay = isStill
    if isStill { view.setNeedsDisplay() }
  }

  func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {
    if view.isPaused { view.setNeedsDisplay() }
  }
  func draw(in view: MTKView) {
    guard let machine = PressMachine.shared, let scene = PaperScene.shared, view.bounds.width > 0
    else { return }
    let now = CACurrentMediaTime()
    let step = min(0.06, now - (last ?? now))
    last = now
    if !view.isPaused {
      moment.thread += (goal.thread - moment.thread) * min(1, step * 2.6)
      let isThreading = abs(goal.thread - moment.thread) > 0.01
      let pace = goal.share != nil ? 1 : goal.runs ? 0.6 : isThreading ? 0.3 : 0.07
      speed += (pace - speed) * min(1, step * 3)
      moment.phase += speed * step * 1.5
      // (Waiting it barely turns: a third of the frames is as smooth, and costs a third.)
      let wanted = speed > 0.12 ? 60 : 20
      if view.preferredFramesPerSecond != wanted { view.preferredFramesPerSecond = wanted }
    }
    moment.isInked = moment.thread > 0.5
    moment.papers = goal.share == nil ? 0 : .max
    moment.reel = 1 - 0.35 * (goal.share ?? 0)
    let under = paper.paper.simd
    view.clearColor = MTLClearColor(
      red: Double(under.x), green: Double(under.y), blue: Double(under.z), alpha: 1)
    guard let buffer = scene.queue.makeCommandBuffer(),
      let frame = machine.prepare(moment, paper: paper, size: view.bounds.size, into: buffer),
      let pass = view.currentRenderPassDescriptor, let drawable = view.currentDrawable,
      let encoder = buffer.makeRenderCommandEncoder(descriptor: pass)
    else { return }
    machine.draw(frame, with: encoder)
    encoder.endEncoding()
    buffer.present(drawable)
    buffer.commit()
  }
}
