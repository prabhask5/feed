#if STEPS
  import MetalKit
  import UIKit

  /// Any moment of what moves as a picture, for the tests: nothing of it is seen on a screen.
  enum Frames {
    /// The opening after so many seconds, over nothing: where the page is seen through it, it is clear.
    static func opening(at time: Double, size: CGSize, paper: Paper) -> UIImage? {
      guard let film = Film.shared else { return nil }
      return picture(size, ground: nil) { pass, buffer in
        film.draw(at: time, size: size, paper: paper, pass: pass, buffer: buffer)
      }
    }
    /// The press at a moment.
    static func press(_ moment: PressMoment, size: CGSize, paper: Paper) -> UIImage? {
      guard let machine = PressMachine.shared else { return nil }
      return picture(size, ground: paper.paper) { pass, buffer in
        guard let frame = machine.prepare(moment, paper: paper, size: size, into: buffer),
          let encoder = buffer.makeRenderCommandEncoder(descriptor: pass)
        else { return false }
        machine.draw(frame, with: encoder)
        encoder.endEncoding()
        return true
      }
    }
    /// One page becoming another, at `t` from 0 to 1.
    static func sheets(_ way: Way, at t: Double, old: UIImage, new: UIImage, paper: Paper)
      -> UIImage?
    {
      guard let scene = PaperScene.shared else { return nil }
      let size = old.size
      func page(_ image: UIImage) -> (any MTLTexture)? {
        scene.picture(size, scale: 2) { image.draw(in: CGRect(origin: .zero, size: size)) }
      }
      guard let from = page(old), let to = page(new) else { return nil }
      let moment = Press.moments(of: way, old: from, new: to, size: size, paper: paper)(t)
      return picture(size, ground: moment.ground) { pass, buffer in
        guard let encoder = buffer.makeRenderCommandEncoder(descriptor: pass) else { return false }
        scene.draw(moment, with: encoder)
        encoder.endEncoding()
        return true
      }
    }

    private static func picture(
      _ size: CGSize, ground: Hue?, draw: (MTLRenderPassDescriptor, any MTLCommandBuffer) -> Bool
    ) -> UIImage? {
      guard let scene = PaperScene.shared, let buffer = scene.queue.makeCommandBuffer() else {
        return nil
      }
      let (width, height) = (Int(size.width * 2), Int(size.height * 2))
      func texture(_ format: MTLPixelFormat, samples: Int) -> (any MTLTexture)? {
        let like = MTLTextureDescriptor.texture2DDescriptor(
          pixelFormat: format, width: width, height: height, mipmapped: false)
        like.usage = .renderTarget
        like.storageMode = samples > 1 ? .private : .shared
        if samples > 1 {
          like.textureType = .type2DMultisample
          like.sampleCount = samples
        }
        return scene.device.makeTexture(descriptor: like)
      }
      guard let whole = texture(PaperScene.colour, samples: 1),
        let many = texture(PaperScene.colour, samples: PaperScene.samples),
        let deep = texture(PaperScene.depth, samples: PaperScene.samples)
      else { return nil }
      let pass = MTLRenderPassDescriptor()
      let under = ground?.simd ?? SIMD4(repeating: 0)
      pass.colorAttachments[0].texture = many
      pass.colorAttachments[0].resolveTexture = whole
      pass.colorAttachments[0].loadAction = .clear
      pass.colorAttachments[0].storeAction = .multisampleResolve
      pass.colorAttachments[0].clearColor = MTLClearColor(
        red: Double(under.x), green: Double(under.y), blue: Double(under.z), alpha: Double(under.w))
      pass.depthAttachment.texture = deep
      pass.depthAttachment.loadAction = .clear
      pass.depthAttachment.clearDepth = 1
      guard draw(pass, buffer) else { return nil }
      buffer.commit()
      buffer.waitUntilCompleted()
      var bytes = [UInt8](repeating: 0, count: width * height * 4)
      let layout =
        CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
      return bytes.withUnsafeMutableBytes { raw -> UIImage? in
        guard let start = raw.baseAddress, let space = CGColorSpace(name: CGColorSpace.sRGB) else {
          return nil
        }
        whole.getBytes(
          start, bytesPerRow: width * 4, from: MTLRegionMake2D(0, 0, width, height), mipmapLevel: 0)
        let pen = CGContext(
          data: start, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
          space: space, bitmapInfo: layout)
        return pen?.makeImage().map { UIImage(cgImage: $0, scale: 2, orientation: .up) }
      }
    }
  }
#endif
