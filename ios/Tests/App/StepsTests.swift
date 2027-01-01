import Standards
import SwiftUI
import Testing
import UIKit

@testable import App

/// Every step of the demo is drawn, and has something on it. Where the folder /tmp/feed-steps is there the pictures are
/// written into it, to be looked at.
@MainActor @Suite struct StepsTests {
  @Test(arguments: [false, true]) func everyStepIsDrawn(_ night: Bool) async throws {
    Face.register()
    let scene = try #require(UIApplication.shared.connectedScenes.first as? UIWindowScene)
    let window = UIWindow(windowScene: scene)
    window.overrideUserInterfaceStyle = night ? .dark : .light
    window.isHidden = false
    defer { window.isHidden = true }
    for step in Standards.steps {
      let desk = await Demo.make(step.id)
      window.rootViewController = UIHostingController(rootView: Root(desk: desk))
      try await Task.sleep(for: .milliseconds(350))
      let form = UIGraphicsImageRendererFormat()
      form.scale = 1
      let image = UIGraphicsImageRenderer(size: window.bounds.size, format: form).image { _ in
        window.drawHierarchy(in: window.bounds, afterScreenUpdates: true)
      }
      #expect(shades(image) > 12, "\(step.id) is empty")
      let folder = URL(filePath: "/tmp/feed-steps")
      if FileManager.default.fileExists(atPath: folder.path()) {
        try? image.pngData()?.write(
          to: folder.appending(path: "\(step.id)-\(night ? "night" : "day").png"))
      }
    }
  }

  /// How many shades of grey there are, below the clock: bare paper has a few.
  private func shades(_ image: UIImage) -> Int {
    guard let picture = image.cgImage else { return 0 }
    let (wide, high) = (picture.width, picture.height)
    var grey = [UInt8](repeating: 0, count: wide * high)
    grey.withUnsafeMutableBytes { raw in
      CGContext(
        data: raw.baseAddress, width: wide, height: high, bitsPerComponent: 8, bytesPerRow: wide,
        space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)?
        .draw(picture, in: CGRect(x: 0, y: 0, width: wide, height: high))
    }
    return Set(grey[(wide * 60)...]).count
  }
}
