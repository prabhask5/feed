import MetalKit
import SwiftUI
import simd

private nonisolated struct TypeLook {
  var stage: SIMD4<Float>
  var at: SIMD4<Float>
  var ink: SIMD4<Float>
  var near: SIMD4<Float>
  var shake: SIMD4<Float>
}
private nonisolated struct Veil {
  enum Kind: Float { case fades, rises }
  var stage: SIMD4<Float>
  var paper: SIMD4<Float>
}

/// The opening, drawn from its time alone: from inside the running press to the icon's two sheets, into the F
/// that is struck on them, and through its ink onto the page.
final class Film {
  static let shared = Film()
  static let length = 2.6

  private let scene: PaperScene
  private let type: any MTLRenderPipelineState
  private let drop: any MTLRenderPipelineState
  private let veil: any MTLRenderPipelineState
  private let dots: any MTLRenderPipelineState
  private let solid: any MTLDepthStencilState
  private let over: any MTLDepthStencilState
  /// The F: as it is printed, flat; and as a block of lead type.
  private let flat: (points: any MTLBuffer, count: Int)
  private let lead: (points: any MTLBuffer, count: Int)
  private var sheets: (size: CGSize, under: any MTLTexture, upper: any MTLTexture)?

  // The icon as it lies on the page: its box of 512 is two thirds as large, its middle a little above the page's.
  private static let scale = 0.655
  private static let letter = Float(0.39138 * scale)
  private static let leans = (under: Float(-9 * Double.pi / 180), upper: Float(6 * Double.pi / 180))
  private static let middle = 0.47
  private static let splashes = 46

  private init?() {
    guard let scene = PaperScene.shared else { return nil }
    self.scene = scene
    let device = scene.device
    func pipeline(_ vertex: String, _ fragment: String, cuts: Bool = false) -> (
      any MTLRenderPipelineState
    )? {
      let made = MTLRenderPipelineDescriptor()
      made.vertexFunction = scene.library.makeFunction(name: vertex)
      made.fragmentFunction = scene.library.makeFunction(name: fragment)
      made.rasterSampleCount = PaperScene.samples
      made.depthAttachmentPixelFormat = PaperScene.depth
      let colour = made.colorAttachments[0]
      colour?.pixelFormat = PaperScene.colour
      colour?.isBlendingEnabled = true
      // (The dots add nothing: they take away what is there.)
      colour?.sourceRGBBlendFactor = cuts ? .zero : .one
      colour?.sourceAlphaBlendFactor = cuts ? .zero : .one
      colour?.destinationRGBBlendFactor = .oneMinusSourceAlpha
      colour?.destinationAlphaBlendFactor = .oneMinusSourceAlpha
      return try? device.makeRenderPipelineState(descriptor: made)
    }
    let near = MTLDepthStencilDescriptor()
    near.depthCompareFunction = .lessEqual
    near.isDepthWriteEnabled = true
    let all = MTLDepthStencilDescriptor()
    all.depthCompareFunction = .always
    func room(_ points: [SIMD4<Float>]) -> (points: any MTLBuffer, count: Int)? {
      let length = points.count * MemoryLayout<SIMD4<Float>>.stride
      guard let made = device.makeBuffer(bytes: points, length: length, options: .storageModeShared)
      else { return nil }
      return (made, points.count / 2)
    }
    guard let type = pipeline("typePoint", "typeInk"), let drop = pipeline("dropPoint", "dropInk"),
      let veil = pipeline("veilPoint", "veilInk"),
      let dots = pipeline("veilPoint", "veilDots", cuts: true),
      let solid = device.makeDepthStencilState(descriptor: near),
      let over = device.makeDepthStencilState(descriptor: all),
      let flat = room(Self.letterF(deep: 0)), let lead = room(Self.letterF(deep: 210))
    else { return nil }
    self.type = type
    self.drop = drop
    self.veil = veil
    self.dots = dots
    self.solid = solid
    self.over = over
    self.flat = flat
    self.lead = lead
  }

  // MARK: - The letter

  /// The F of the name, a thousand to the em, its foot at 0: each corner as its place and the way it faces.
  private static func letterF(deep: Float) -> [SIMD4<Float>] {
    func bend(_ from: SIMD2<Float>, _ rest: [Float]) -> [SIMD2<Float>] {
      // (Curves with one handle: handle and end, one after another.)
      var all = [from]
      for i in stride(from: 0, to: rest.count, by: 4) {
        let (p, c) = (all[all.count - 1], SIMD2(rest[i], rest[i + 1]))
        let q = SIMD2(rest[i + 2], rest[i + 3])
        for k in 1...3 {
          let t = Float(k) / 3
          let (a, b, d): (Float, Float, Float) = ((1 - t) * (1 - t), 2 * t * (1 - t), t * t)
          all.append(p * a + c * b + q * d)
        }
      }
      return all
    }
    let stem: [SIMD2<Float>] =
      [[219, 77], [293, 57]]
      + bend(
        [265, 3],
        [
          244, 1, 221, -2, 198, -5, 177.5, -7.5, 157, -10, 142.5, -11, 128, -12, 124, -11, 115, -8,
          106, 0.5, 97, 9, 90.5, 18.5, 84, 28, 82, 33,
        ])
      + [[82, 530], [27, 550]]
      + bend(
        [27, 605],
        [
          44, 607, 67.5, 609.5, 91, 612, 114.5, 614.5, 138, 617, 155.5, 618.5, 173, 620, 178, 619,
          187, 616, 195.5, 607.5, 204, 599, 211, 589, 218, 579, 219, 574,
        ])
    let rail: [SIMD2<Float>] =
      [[285, 607], [317, 607]] + bend([317, 114], [317, 108, 310.5, 92.5, 304, 77, 293, 57]) + [
        [264, 57]
      ]
      + bend([264, 536], [264, 545, 270.5, 564.5, 277, 584, 285, 607]).dropLast()
    let parts: [[SIMD2<Float>]] = [
      [[299, 607], [507, 607], [494, 418], [423, 418], [412, 522], [296, 536]], stem,
      [[288, 329], [428, 336], [414, 239], [292, 254]], rail,
    ]
    var points: [SIMD4<Float>] = []
    for part in parts {
      let (loop, faces) = Solid.cut(part)
      for i in faces { points += [[loop[i].x, loop[i].y, 0, 1], [0, 0, 1, 0]] }
      guard deep > 0 else { continue }
      for i in faces { points += [[loop[i].x, loop[i].y, deep, 1], [0, 0, 1, 0]] }
      for i in loop.indices {
        let (p, q) = (loop[i], loop[(i + 1) % loop.count])
        let n = SIMD2(q.y - p.y, p.x - q.x) / max(0.001, distance(p, q))
        for (corner, z) in [(p, Float(0)), (q, 0), (q, deep), (p, 0), (q, deep), (p, deep)] {
          points += [[corner.x, corner.y, z, 1], [n.x, n.y, 0.25, 0]]
        }
      }
    }
    return points
  }

  /// The icon's two sheets, upright, on nothing.
  private func sheets(for size: CGSize) -> (under: any MTLTexture, upper: any MTLTexture)? {
    if let sheets, sheets.size == size { return (sheets.under, sheets.upper) }
    func drawn(_ draw: () -> Void) -> (any MTLTexture)? {
      scene.picture(size, scale: 2) {
        let pen = UIGraphicsGetCurrentContext()
        pen?.translateBy(
          x: size.width / 2 - 256 * Self.scale, y: size.height * Self.middle - 256 * Self.scale)
        pen?.scaleBy(x: Self.scale, y: Self.scale)
        draw()
      }
    }
    func fill(_ x: Double, _ y: Double, _ w: Double, _ h: Double, _ colour: UInt32) {
      UIColor(Hue(colour).color).setFill()
      UIRectFill(CGRect(x: x, y: y, width: w, height: h))
    }
    func shape(_ points: [CGPoint], _ colour: UInt32) {
      let path = UIBezierPath()
      for (i, p) in points.enumerated() {
        if i == 0 { path.move(to: p) } else { path.addLine(to: p) }
      }
      path.close()
      UIColor(Hue(colour).color).setFill()
      path.fill()
    }
    let under = drawn { fill(112, 66, 292, 384, 0x8FA3E8) }
    let upper = drawn {
      shape(
        [
          CGPoint(x: 96, y: 52), CGPoint(x: 350, y: 52), CGPoint(x: 416, y: 118),
          CGPoint(x: 416, y: 460), CGPoint(x: 96, y: 460),
        ],
        0xF3C9BD)
      shape([CGPoint(x: 350, y: 52), CGPoint(x: 416, y: 118), CGPoint(x: 350, y: 118)], 0xD29D90)
      fill(126, 84, 196, 20, 0x2A1A22)
      fill(126, 112, 196, 6, 0x2A1A22)
      fill(126, 418, 260, 16, 0x2B4596)
    }
    guard let under, let upper else { return nil }
    sheets = (size, under, upper)
    return (under, upper)
  }
  func makeReady(for size: CGSize) {
    _ = PressMachine.shared
    _ = sheets(for: size)
  }
  /// It has been seen: what it was made of goes.
  func letGo() { sheets = nil }

  // MARK: - A moment of it

  /// Draws the moment `time`, in seconds, over whatever `pass` holds. False: it could not be drawn.
  func draw(
    at time: Double, size: CGSize, paper: Paper, pass: MTLRenderPassDescriptor,
    buffer: any MTLCommandBuffer
  ) -> Bool {
    let ms = time * 1000
    guard ms < 1120 else { return sheetsAndType(ms, size, paper, pass, buffer) }
    guard let machine = PressMachine.shared else { return false }
    let t = ms / 1120
    let away = Float(Curve.inOut(Curve.part(t, 0.06, 0.6)))
    let round = Float(Curve.inOut(Curve.part(t, 0.46, 1)))
    func way(_ a: SIMD3<Float>, _ b: SIMD3<Float>, _ c: SIMD3<Float>) -> SIMD3<Float> {
      let p = a + (b - a) * away
      return p + (c - p) * round
    }
    var moment = PressMoment()
    moment.camera = .init(
      eye: way([13.6, 0.6, 0.3], [27, 13, 33], [24.5, 1.2, 15]),
      at: way([9.5, -0.4, 0], [1.5, 0.8, 0], [14.6, -4.4, 0]),
      lens: 62 - 12 * away, roll: Float(Curve.mix(0.16, 0, Curve.part(t, 0, 0.8))))
    moment.phase = 4 + t * 4.4 + t * t * 3
    moment.drops = true
    guard let frame = machine.prepare(moment, paper: paper, size: size, into: buffer),
      let encoder = buffer.makeRenderCommandEncoder(descriptor: pass)
    else { return false }
    // (Behind the press there is paper, and not the page that waits under the film.)
    lay(.fades, 1, size, paper, encoder)
    machine.draw(frame, with: encoder)
    if ms < 150 { lay(.fades, 1 - Curve.soft(ms / 150), size, paper, encoder) }
    if ms > 960 { lay(.rises, Curve.inOut(Curve.part(ms, 960, 1120)), size, paper, encoder) }
    encoder.endEncoding()
    return true
  }

  private func lay(
    _ kind: Veil.Kind, _ share: Double, _ size: CGSize, _ paper: Paper,
    _ encoder: any MTLRenderCommandEncoder
  ) {
    var look = Veil(
      stage: [Float(size.width), Float(size.height), kind.rawValue, Float(share)],
      paper: paper.paper.simd)
    encoder.setRenderPipelineState(veil)
    encoder.setDepthStencilState(over)
    encoder.setVertexBytes(&look, length: MemoryLayout<Veil>.stride, index: 0)
    encoder.setFragmentBytes(&look, length: MemoryLayout<Veil>.stride, index: 0)
    encoder.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
  }

  private func sheetsAndType(
    _ ms: Double, _ size: CGSize, _ paper: Paper, _ pass: MTLRenderPassDescriptor,
    _ buffer: any MTLCommandBuffer
  ) -> Bool {
    guard let pages = sheets(for: size),
      let encoder = buffer.makeRenderCommandEncoder(descriptor: pass)
    else { return false }
    lay(.fades, 1, size, paper, encoder)
    let (w, h) = (Float(size.width), Float(size.height))
    let up = h * (0.5 - Float(Self.middle))
    let leans = Self.leans.upper
    /// A place on the upper sheet as it lies: from the middle of the page, upwards.
    func lying(_ x: Float, _ y: Float) -> SIMD2<Float> {
      [x * cos(leans) - y * sin(leans), x * sin(leans) + y * cos(leans) + up]
    }
    let scale = Float(Self.scale)
    let foot = SIMD2<Float>((153.85 - 256) * scale, (256 - 398) * scale)

    // Near, into the stem of the F.
    let near = Curve.inOut(Curve.part(ms, 1830, 2560))
    let zoom = pow(26, near)
    let pan = Float((1 - 1 / zoom) / (1 - 1 / 26))
    let stem = lying(foot.x + 150 * Self.letter, foot.y + 300 * Self.letter) * pan
    var eye = Eye()
    eye.near = [Float(zoom), -leans * Float(near), stem.x, stem.y]
    let hit = 1690.0
    let shaken = Curve.part(ms, hit, hit + 260)
    if ms >= hit, shaken < 1 {
      eye.shake = [
        Float(sin(shaken * 34) * (1 - shaken) * 7), Float(-sin(shaken * 26) * (1 - shaken) * 11), 0,
        0,
      ]
    }

    var moment = Aloft(eye: eye)
    for (page, from, lean, side) in [
      (pages.under, 1120.0, Self.leans.under, -1.0), (pages.upper, 1230.0, leans, 1.0),
    ] {
      let t = Curve.part(ms, from, from + (side < 0 ? 320 : 330))
      guard t > 0 else { continue }
      var sheet = Sheet(.lands, at: t, on: size, paper: paper, side: side)
      sheet.from = [up, lean, 0, 0]
      sheet.b.w = 1.2
      // (Only the landing throws shadows far: near the paper there is but a line of it.)
      moment.sheets.append(Aloft.Flying(sheet: sheet, page: page))
    }
    scene.draw(moment, with: encoder)

    let place = lying(foot.x, foot.y)
    func type(_ letter: (points: any MTLBuffer, count: Int), z: Float, isLead: Bool) {
      var look = TypeLook(
        stage: [w, h, Self.letter, leans], at: [place.x, place.y, z, isLead ? 1 : 0],
        ink: Hue(0x2A1A22).simd, near: eye.near,
        shake: eye.shake)
      encoder.setRenderPipelineState(self.type)
      encoder.setDepthStencilState(isLead ? solid : over)
      encoder.setVertexBuffer(letter.points, offset: 0, index: 0)
      encoder.setVertexBytes(&look, length: MemoryLayout<TypeLook>.stride, index: 1)
      encoder.setFragmentBytes(&look, length: MemoryLayout<TypeLook>.stride, index: 1)
      encoder.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: letter.count)
    }
    if ms >= hit {
      type(flat, z: 3, isLead: false)
      if shaken < 1 { splash(shaken, up, size, eye, encoder) }
    }
    let falls = Curve.part(ms, 1500, hit)
    let lifts = Curve.part(ms, hit + 20, hit + 150)
    if falls > 0, lifts < 1 {
      let z = falls < 1 ? 900 + (4 - 900) * Curve.fall(falls) : 4 + Curve.fall(lifts) * 1700
      if z < 1340 { type(lead, z: Float(z), isLead: true) }
    }

    let open = Curve.part(ms, 2130, Self.length * 1000)
    if open > 0 {
      var look = Veil(stage: [w, h, 0, Float(open)], paper: paper.paper.simd)
      encoder.setRenderPipelineState(dots)
      encoder.setDepthStencilState(over)
      encoder.setVertexBytes(&look, length: MemoryLayout<Veil>.stride, index: 0)
      encoder.setFragmentBytes(&look, length: MemoryLayout<Veil>.stride, index: 0)
      encoder.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
    }
    encoder.endEncoding()
    return true
  }

  /// Ink flies as the F is struck.
  private func splash(
    _ t: Double, _ up: Float, _ size: CGSize, _ eye: Eye, _ encoder: any MTLRenderCommandEncoder
  ) {
    let drops = Self.thrown.map { drop -> SIMD4<Float> in
      let out = Curve.out(t) * drop.far
      return [
        Float(cos(drop.way) * out), Float(sin(drop.way) * out) + up + 4,
        Float(20 + drop.high * t * (1 - t)),
        Float(drop.size * (1 - t)),
      ]
    }
    var look = TypeLook(
      stage: [Float(size.width), Float(size.height), 1, 0], at: .zero, ink: Hue(0x2A1A22).simd,
      near: eye.near, shake: eye.shake)
    encoder.setRenderPipelineState(drop)
    encoder.setDepthStencilState(over)
    encoder.setVertexBytes(drops, length: drops.count * MemoryLayout<SIMD4<Float>>.stride, index: 0)
    encoder.setVertexBytes(&look, length: MemoryLayout<TypeLook>.stride, index: 1)
    encoder.setFragmentBytes(&look, length: MemoryLayout<TypeLook>.stride, index: 1)
    encoder.drawPrimitives(
      type: .triangleStrip, vertexStart: 0, vertexCount: 4, instanceCount: drops.count)
  }
  private static let thrown: [(way: Double, far: Double, high: Double, size: Double)] =
    (0..<splashes).map { i in
      var chance = Chance("k\(i)")
      let way = chance.next() * 2 * .pi
      return (way, 60 + chance.next() * 190, chance.next() * 300, 1.4 + chance.next() * 5)
    }

  /// What is heard and felt, in seconds.
  static let cues: [Cue] =
    [0, 0.2, 0.42, 0.64, 0.86].map { Cue($0, .press, .tick) } + [
      Cue(1, .whoosh, nil), Cue(1.42, .thud, .thud), Cue(1.54, .thud, .thud),
      Cue(1.69, .strike, .thud), Cue(2.13, .bloom, .rise),
    ]
}
