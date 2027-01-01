import MetalKit
import SwiftUI

/// How Feed opens, over the page that is already there and alive. A touch ends it at once.
struct Opening: View {
  static let length = Film.length
  let paper: Paper
  /// A moment before the end: the keyboard sets out, so that it is there as the film is over.
  var nearly: () -> Void = {}
  let done: () -> Void
  @State private var isOver = false
  @State private var begun = false

  init(paper: Paper, nearly: @escaping () -> Void = {}, done: @escaping () -> Void) {
    self.paper = paper
    self.nearly = nearly
    self.done = done
  }

  var body: some View {
    if !isOver {
      OpeningWindow(paper: paper, begins: { begun = true }, nearly: nearly, end: end)
        // (until its first frame is on the screen the launch picture goes on: plain paper, and not the page)
        .background { if !begun { paper.paper.color } }
        .ignoresSafeArea()
        .contentShape(Rectangle())
        // (The first touch is for the opening. The keyboard is the page's own, and a key is written.)
        .onTapGesture(perform: end)
        .accessibilityHidden(true)
    }
  }
  private func end() {
    guard !isOver else { return }
    isOver = true
    done()
  }
}

private struct OpeningWindow: UIViewRepresentable {
  let paper: Paper
  let begins: () -> Void
  let nearly: () -> Void
  let end: () -> Void

  func makeCoordinator() -> Projector {
    Projector(paper: paper, begins: begins, nearly: nearly, end: end)
  }
  func makeUIView(context: Context) -> MTKView {
    let view = MTKView(frame: .zero, device: PaperScene.shared?.device)
    view.colorPixelFormat = PaperScene.colour
    view.depthStencilPixelFormat = PaperScene.depth
    view.sampleCount = PaperScene.samples
    view.clearDepth = 1
    view.clearColor = MTLClearColor(red: 0, green: 0, blue: 0, alpha: 0)
    view.isOpaque = false
    // Until the first frame is there, the launch picture goes on: plain paper.
    view.backgroundColor = UIColor(paper.paper.color)
    view.preferredFramesPerSecond = 60
    (view.layer as? CAMetalLayer)?.colorspace = CGColorSpace(name: CGColorSpace.sRGB)
    view.delegate = context.coordinator
    return view
  }
  func updateUIView(_ view: MTKView, context: Context) {}
  static func dismantleUIView(_ view: MTKView, coordinator: Projector) {
    view.isPaused = true
    Film.shared?.letGo()
  }
}

private final class Projector: NSObject, MTKViewDelegate {
  private let paper: Paper
  private let begins: () -> Void
  private let nearly: () -> Void
  private let end: () -> Void
  private var isReady = false
  private var isSeen = false
  private var time = 0.0
  private var last: CFTimeInterval?
  private var isOver = false

  init(
    paper: Paper, begins: @escaping () -> Void, nearly: @escaping () -> Void,
    end: @escaping () -> Void
  ) {
    self.paper = paper
    self.begins = begins
    self.nearly = nearly
    self.end = end
  }

  func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {}
  func draw(in view: MTKView) {
    guard !isOver else { return }
    guard !Press.isStill, let film = Film.shared, let scene = PaperScene.shared else {
      return stop(view)
    }
    guard view.bounds.width > 0 else { return }
    if !isReady {
      // (all of it before the first frame: nothing is made while it runs)
      isReady = true
      film.makeReady(for: view.bounds.size)
    } else if !isSeen {
      isSeen = true
      Task { begins() }
    }
    let now = CACurrentMediaTime()
    // (A phone that is busy starting drops a frame: the film waits for it, and does not leap.)
    let was = time
    time += min(1.0 / 20, now - (last ?? now))
    last = now
    if was < 2.3, time >= 2.3 { Task { nearly() } }
    for cue in Film.cues where cue.at >= was && cue.at < time { cue.play() }
    guard time < Film.length else { return stop(view) }
    guard let pass = view.currentRenderPassDescriptor, let drawable = view.currentDrawable,
      let buffer = scene.queue.makeCommandBuffer(),
      film.draw(at: time, size: view.bounds.size, paper: paper, pass: pass, buffer: buffer)
    else { return stop(view) }
    buffer.present(drawable)
    buffer.commit()
    if view.backgroundColor != .clear { view.backgroundColor = .clear }
  }
  private func stop(_ view: MTKView) {
    isOver = true
    view.isPaused = true
    // (Not while the view is being drawn.)
    Task { end() }
  }
}
