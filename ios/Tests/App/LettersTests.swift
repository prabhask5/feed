import SwiftUI
import Testing
import UIKit

@testable import App

/// A headline while it is written and read (a text view) and on its paper (`Text`) is the same to the eye: it stands at
/// the same height and breaks at the same words.
@MainActor @Suite struct LettersTests {
  private let size = CGSize(width: 354, height: 420)
  private let paper = Paper(weekday: 4, night: false)

  /// The rows of a picture that have ink on them, in points from the top, as pieces: one for each line of a headline.
  private func lines(_ view: some View) async throws -> [ClosedRange<Double>] {
    Face.register()
    let host = UIHostingController(
      rootView: view.environment(\.paper, paper).environment(\.pageWidth, 402)
        .foregroundStyle(.black).frame(
          width: size.width, height: size.height, alignment: .topLeading
        )
        .background(.white).ignoresSafeArea())
    let scene = try #require(UIApplication.shared.connectedScenes.first as? UIWindowScene)
    let window = UIWindow(windowScene: scene)
    window.frame = CGRect(origin: .zero, size: size)
    window.rootViewController = host
    window.isHidden = false
    defer { window.isHidden = true }
    try await Task.sleep(for: .milliseconds(200))
    let form = UIGraphicsImageRendererFormat()
    form.scale = 2
    let image = UIGraphicsImageRenderer(size: size, format: form).image { _ in
      window.drawHierarchy(in: window.bounds, afterScreenUpdates: true)
    }
    let picture = try #require(image.cgImage)
    let (wide, high) = (picture.width, picture.height)
    var grey = [UInt8](repeating: 255, count: wide * high)
    grey.withUnsafeMutableBytes { raw in
      let pen = CGContext(
        data: raw.baseAddress, width: wide, height: high, bitsPerComponent: 8, bytesPerRow: wide,
        space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)
      pen?.draw(picture, in: CGRect(x: 0, y: 0, width: wide, height: high))
    }
    var out: [ClosedRange<Double>] = []
    var from: Int?
    for row in 0..<high {
      let has = grey[(row * wide)..<((row + 1) * wide)].contains { $0 < 110 }
      if has, from == nil { from = row }
      if !has, let first = from {
        out.append(Double(first) / 2...Double(row) / 2)
        from = nil
      }
    }
    return out
  }

  @Test(arguments: [
    "The kettle sounds like rain if you are in the other room.", "Two pigeons.",
    "Dreamt the old house had been moved one street over.",
  ]) func aHeadlineIsTheSameInBoth(_ words: String) async throws {
    let printed = try await lines(HeadText(words))
    let field = try await lines(
      ThoughtField(
        .story, text: .constant(words), hand: FieldHand(), paper: paper, isEditable: false,
        width: 354))
    #expect(!printed.isEmpty && printed.count == field.count, "\(printed), \(field)")
    for (one, other) in zip(printed, field) {
      #expect(abs(one.lowerBound - other.lowerBound) <= 1, "\(printed), \(field)")
      #expect(abs(one.upperBound - other.upperBound) <= 1, "\(printed), \(field)")
    }
  }
}
