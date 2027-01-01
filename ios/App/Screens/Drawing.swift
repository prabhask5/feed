import Core
import SwiftUI

/// A drawing made in an earlier Feed: the picture of its story, in the inks of its paper. An empty frame of the same
/// size stands there while it is only on the server.
struct Drawing: View {
  let id: String
  let height: CGFloat
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper
  @State private var strokes: Strokes?
  @State private var isAway = false

  var body: some View {
    ZStack {
      if let strokes {
        Canvas { at, size in strokes.draw(&at, size, paper) }
          .transition(.opacity)
      } else {
        RoundedRectangle(cornerRadius: 6).stroke(paper.line.color, lineWidth: 1)
        if isAway {
          Text("A drawing. It comes when there is signal.")
            .font(Face.ui(13)).foregroundStyle(paper.soft.color)
            .multilineTextAlignment(.center).padding(8)
        }
      }
    }
    .frame(maxWidth: .infinity)
    .frame(height: height)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("A drawing")
    .task(id: "\(id) \(desk.journal.isReached)") {
      guard strokes == nil else { return }
      guard let svg = await desk.journal.drawing(id) else {
        isAway = true
        return
      }
      let read = await Strokes.read(svg)
      withAnimation(.easeOut(duration: 0.2)) { strokes = read }
    }
  }
}

/// The strokes of a drawing, as Feed's server writes them.
nonisolated struct Strokes: Sendable {
  private struct Stroke: Sendable {
    let path: Path
    /// The three coloured inks of the earlier Feed are the day's second ink here.
    let isSpot: Bool
    let opacity: Double
  }
  private var strokes: [Stroke] = []
  private var box = CGSize(width: 1, height: 1)

  @concurrent static func read(_ svg: Data) async -> Strokes? {
    let reader = Reader()
    let parser = XMLParser(data: svg)
    parser.delegate = reader
    return parser.parse() && !reader.found.strokes.isEmpty ? reader.found : nil
  }

  func draw(_ at: inout GraphicsContext, _ size: CGSize, _ paper: Paper) {
    let scale = min(size.width / box.width, size.height / box.height)
    at.translateBy(
      x: (size.width - box.width * scale) / 2, y: (size.height - box.height * scale) / 2)
    at.scaleBy(x: scale, y: scale)
    for stroke in strokes {
      at.opacity = stroke.opacity
      at.fill(stroke.path, with: .color((stroke.isSpot ? paper.spot : paper.ink).color))
    }
  }

  private final class Reader: NSObject, XMLParserDelegate {
    var found = Strokes()
    func parser(
      _ parser: XMLParser, didStartElement name: String, namespaceURI: String?,
      qualifiedName: String?, attributes: [String: String]
    ) {
      switch name {
      case "svg":
        let sides = (attributes["viewBox"] ?? "").split(separator: " ").compactMap { Double($0) }
        if sides.count == 4, sides[2] > 0, sides[3] > 0 {
          found.box = CGSize(width: sides[2], height: sides[3])
        }
      case "path":
        guard let lines = attributes["d"] else { return }
        let ink = attributes["fill"]?.lowercased() ?? ""
        found.strokes.append(
          Stroke(
            path: Path(drawn: lines), isSpot: !["#6a645c", "#1f1c18", ""].contains(ink),
            opacity: Double(attributes["opacity"] ?? "") ?? 1))
      default: break
      }
    }
  }
}
