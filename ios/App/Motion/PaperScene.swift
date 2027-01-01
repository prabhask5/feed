import MetalKit
import UIKit

/// What the shaders are told of a sheet: see Paper.metal.
nonisolated struct Sheet {
  enum Course: Float {
    case lies, unfolds, leaf, turnsOver, feeds, tears, rises, comesUp, covers, story, drops, lands
  }
  var stage: SIMD4<Float>
  var rect = SIMD4<Float>(0, 0, 1, 1)
  var from = SIMD4<Float>(1, 0, 0, 0)
  var back: SIMD4<Float>
  var paper: SIMD4<Float>
  var a: SIMD4<Float>
  var b = SIMD4<Float>(9, 1e6, 1, 1)
  var c = SIMD4<Float>(repeating: 0)

  init(_ course: Course, at t: Double, on stage: CGSize, paper: Paper, side: Double = 1) {
    self.stage = [Float(stage.width), Float(stage.height), Float(stage.height), 0]
    back = paper.paper.mixed(paper.ink, 0.13).simd
    back.w = 0
    self.paper = paper.paper.simd
    self.paper.w = 0
    a = [course.rawValue, Float(t), Float(side), 0]
  }
  mutating func from(_ place: CGRect) {
    from = [Float(place.minX), Float(place.minY), Float(place.width), Float(place.height)]
  }
}

/// How the eye looks at the sheets. Only the opening goes near.
nonisolated struct Eye {
  var near = SIMD4<Float>(1, 0, 0, 0)
  var shake = SIMD4<Float>(repeating: 0)
}

nonisolated struct RollerLook {
  var stage: SIMD4<Float>
  var at: SIMD4<Float>
  var ink: SIMD4<Float>
  var grain: SIMD4<Float>
  static let height = 34.0

  init(y: Double, on stage: CGSize, ink: Hue, grain: Hue, solid: Double = 1) {
    self.stage = [Float(stage.width), Float(stage.height), 0, 0]
    at = [Float(y), Float(Self.height), Float(y / (Self.height / 2)), Float(solid)]
    self.ink = ink.simd
    self.grain = grain.simd
  }
}

/// What is drawn of one moment.
struct Aloft {
  struct Flying {
    var sheet: Sheet
    var page: any MTLTexture
    var behind: (any MTLTexture)?
  }
  var sheets: [Flying] = []
  var roller: RollerLook?
  /// What is under the sheets. Nil: the page that is there.
  var ground: Hue?
  var eye = Eye()
}

/// Draws a moment. There is one for the app.
final class PaperScene {
  /// Nil where there is no Metal: then pages change at once.
  static let shared = PaperScene()
  static let colour = MTLPixelFormat.bgra8Unorm
  static let depth = MTLPixelFormat.depth32Float
  static let samples = 4

  let device: any MTLDevice
  let queue: any MTLCommandQueue
  let library: any MTLLibrary
  private let sheets: any MTLRenderPipelineState
  private let roller: any MTLRenderPipelineState
  private let solid: any MTLDepthStencilState
  private let shadow: any MTLDepthStencilState
  private let over: any MTLDepthStencilState
  private let indices: any MTLBuffer
  private let count: Int
  private var spare: [any MTLTexture] = []
  private var memory: [UInt8] = []

  private init?() {
    guard let device = MTLCreateSystemDefaultDevice(), let queue = device.makeCommandQueue(),
      let library = device.makeDefaultLibrary()
    else { return nil }
    self.device = device
    self.queue = queue
    self.library = library
    func pipeline(_ vertex: String, _ fragment: String) -> (any MTLRenderPipelineState)? {
      let made = MTLRenderPipelineDescriptor()
      made.vertexFunction = library.makeFunction(name: vertex)
      made.fragmentFunction = library.makeFunction(name: fragment)
      made.rasterSampleCount = Self.samples
      made.depthAttachmentPixelFormat = Self.depth
      let colour = made.colorAttachments[0]
      colour?.pixelFormat = Self.colour
      colour?.isBlendingEnabled = true
      colour?.sourceRGBBlendFactor = .one
      colour?.sourceAlphaBlendFactor = .one
      colour?.destinationRGBBlendFactor = .oneMinusSourceAlpha
      colour?.destinationAlphaBlendFactor = .oneMinusSourceAlpha
      return try? device.makeRenderPipelineState(descriptor: made)
    }
    func depth(_ compare: MTLCompareFunction, writes: Bool) -> (any MTLDepthStencilState)? {
      let made = MTLDepthStencilDescriptor()
      made.depthCompareFunction = compare
      made.isDepthWriteEnabled = writes
      return device.makeDepthStencilState(descriptor: made)
    }
    let (across, down) = (26, 46)
    var order: [UInt16] = []
    order.reserveCapacity(across * down * 6)
    for y in 0..<down {
      for x in 0..<across {
        let i = UInt16(y * (across + 1) + x)
        let below = i + UInt16(across + 1)
        order += [i, below, i + 1, i + 1, below, below + 1]
      }
    }
    guard let sheets = pipeline("sheetPoint", "sheetInk"),
      let roller = pipeline("rollerPoint", "rollerInk"),
      let solid = depth(.lessEqual, writes: true), let shadow = depth(.lessEqual, writes: false),
      let over = depth(.always, writes: false),
      let indices = device.makeBuffer(
        bytes: order, length: order.count * MemoryLayout<UInt16>.stride, options: .storageModeShared
      )
    else { return nil }
    self.sheets = sheets
    self.roller = roller
    self.solid = solid
    self.shadow = shadow
    self.over = over
    self.indices = indices
    count = order.count
  }

  func draw(_ moment: Aloft, with encoder: any MTLRenderCommandEncoder) {
    encoder.setRenderPipelineState(sheets)
    var eye = moment.eye
    encoder.setVertexBytes(&eye, length: MemoryLayout<Eye>.stride, index: 2)
    for flying in moment.sheets {
      var sheet = flying.sheet
      if flying.behind != nil { sheet.back.w = 1 }
      let size = MemoryLayout<Sheet>.stride
      encoder.setVertexBytes(&sheet, length: size, index: 0)
      encoder.setFragmentBytes(&sheet, length: size, index: 0)
      encoder.setFragmentTexture(flying.page, index: 0)
      encoder.setFragmentTexture(flying.behind ?? flying.page, index: 1)
      if sheet.b.w > 0 {
        var on: Float = 1
        encoder.setVertexBytes(&on, length: 4, index: 1)
        encoder.setDepthStencilState(shadow)
        encoder.drawIndexedPrimitives(
          type: .triangle, indexCount: count, indexType: .uint16, indexBuffer: indices,
          indexBufferOffset: 0, instanceCount: 3)
      }
      var off: Float = 0
      encoder.setVertexBytes(&off, length: 4, index: 1)
      // (What lies there is under everything, also under a fold that swings behind its own sheet.)
      let isFlat =
        sheet.a.x == Sheet.Course.lies.rawValue || sheet.a.x == Sheet.Course.lands.rawValue
      encoder.setDepthStencilState(isFlat ? over : solid)
      encoder.drawIndexedPrimitives(
        type: .triangle, indexCount: count, indexType: .uint16, indexBuffer: indices,
        indexBufferOffset: 0)
    }
    if var look = moment.roller {
      let size = MemoryLayout<RollerLook>.stride
      encoder.setRenderPipelineState(roller)
      encoder.setDepthStencilState(over)
      encoder.setVertexBytes(&look, length: size, index: 0)
      encoder.setFragmentBytes(&look, length: size, index: 0)
      encoder.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
    }
  }

  // MARK: - Pictures of pages

  /// A picture of a view as it now is, two pixels to a point: in the air no one sees a third.
  func picture(of view: UIView, afterUpdates: Bool) -> (any MTLTexture)? {
    let scale = min(2, view.traitCollection.displayScale)
    return picture(view.bounds.size, scale: scale) {
      view.drawHierarchy(in: view.bounds, afterScreenUpdates: afterUpdates)
    }
  }

  /// A picture of what `draw` draws, in UIKit's coordinates.
  func picture(_ size: CGSize, scale: CGFloat, draw: () -> Void) -> (any MTLTexture)? {
    let (width, height) = (Int(size.width * scale), Int(size.height * scale))
    guard width > 0, height > 0, let texture = texture(width, height) else { return nil }
    let row = width * 4
    var bytes = memory
    memory = []
    if bytes.count < row * height { bytes = [UInt8](repeating: 0, count: row * height) }
    let isDrawn = bytes.withUnsafeMutableBytes { raw -> Bool in
      let layout =
        CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
      guard let start = raw.baseAddress, let space = CGColorSpace(name: CGColorSpace.sRGB),
        let pen = CGContext(
          data: start, width: width, height: height, bitsPerComponent: 8, bytesPerRow: row,
          space: space, bitmapInfo: layout)
      else { return false }
      pen.clear(CGRect(x: 0, y: 0, width: width, height: height))
      pen.translateBy(x: 0, y: CGFloat(height))
      pen.scaleBy(x: scale, y: -scale)
      UIGraphicsPushContext(pen)
      draw()
      UIGraphicsPopContext()
      texture.replace(
        region: MTLRegionMake2D(0, 0, width, height), mipmapLevel: 0, withBytes: start,
        bytesPerRow: row)
      return true
    }
    memory = bytes
    guard isDrawn else {
      give(texture)
      return nil
    }
    if let buffer = queue.makeCommandBuffer(), let blit = buffer.makeBlitCommandEncoder() {
      blit.generateMipmaps(for: texture)
      blit.endEncoding()
      buffer.commit()
    }
    return texture
  }

  private func texture(_ width: Int, _ height: Int) -> (any MTLTexture)? {
    if let at = spare.firstIndex(where: { $0.width == width && $0.height == height }) {
      return spare.remove(at: at)
    }
    let like = MTLTextureDescriptor.texture2DDescriptor(
      pixelFormat: .bgra8Unorm, width: width, height: height, mipmapped: true)
    like.usage = .shaderRead
    like.storageMode = .shared
    return device.makeTexture(descriptor: like)
  }
  /// A picture that is not needed any more, for the next page.
  func give(_ texture: any MTLTexture) { if spare.count < 4 { spare.append(texture) } }
  /// Nobody looks: the pictures go.
  func letGo() {
    spare = []
    memory = []
  }
}
