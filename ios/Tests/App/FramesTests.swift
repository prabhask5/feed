import Foundation
import Testing
import UIKit

@testable import App

/// Frames of what moves, drawn from their time alone. Where the folder /tmp/feed-frames is there they are written into
/// it, to be looked at.
@MainActor @Suite struct FramesTests {
  private let size = CGSize(width: 402, height: 874)
  private func keep(_ image: UIImage?, _ name: String) {
    let folder = URL(filePath: "/tmp/feed-frames")
    guard let image, FileManager.default.fileExists(atPath: folder.path()) else { return }
    try? image.pngData()?.write(to: folder.appending(path: name + ".png"))
  }
  private func page(_ paper: Paper, _ words: String) -> UIImage {
    UIGraphicsImageRenderer(size: size).image { at in
      UIColor(paper.paper.color).setFill()
      at.fill(CGRect(origin: .zero, size: size))
      (words as NSString).draw(
        in: CGRect(x: 24, y: 140, width: 354, height: 600),
        withAttributes: [
          .font: UIFont(name: Face.head, size: 42) ?? .systemFont(ofSize: 42),
          .foregroundColor: UIColor(paper.ink.color),
        ])
    }
  }

  @Test(arguments: [true, false]) func theOpeningIsDrawnAtEachMoment(_ night: Bool) {
    Face.register()
    let paper = Paper(weekday: 4, night: night)
    for t in [0, 0.15, 0.35, 0.6, 0.9, 1.05, 1.25, 1.45, 1.6, 1.7, 1.9, 2.15, 2.35, 2.5] {
      let image = Frames.opening(at: t, size: size, paper: paper)
      #expect(image != nil, "at \(t)")
      keep(image, "opening-\(night ? "night" : "day")-\(Int(t * 1000))")
    }
  }

  @Test(arguments: [true, false]) func everyWayIsDrawnAtEachMoment(_ night: Bool) {
    Face.register()
    let paper = Paper(weekday: 4, night: night)
    let old = page(
      Paper(weekday: 3, night: night), "Dreamt the old house had been moved one street over.")
    let new = page(paper, "The kettle sounds like rain if you are in the other room.")
    let tile = CGRect(x: 150, y: 420, width: 109, height: 134)
    let ways: [(String, Way)] = [
      ("unfold", .unfold(from: tile)), ("fold", .foldOnto { tile }),
      ("turn", .turnOver(toBack: true)),
      ("cover", .cover), ("leaf", .leaf(.older)), ("up", .bringUp(from: 760)),
      ("fresh", .freshSheet),
      ("away", .putAway), ("tear", .tear), ("spread", .spread(from: CGPoint(x: 340, y: 230))),
      ("story", .lift(from: CGRect(x: 24, y: 420, width: 354, height: 180))),
    ]
    for (name, way) in ways {
      for t in [0, 0.25, 0.5, 0.75, 1] {
        let image = Frames.sheets(way, at: t, old: old, new: new, paper: paper)
        #expect(image != nil, "\(name) at \(t)")
        keep(image, "\(name)-\(night ? "night" : "day")-\(Int(t * 100))")
      }
    }
  }
}
