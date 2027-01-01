import MetalKit
import Standards
import SwiftUI

/// How one page becomes another.
enum Way {
  case unfold(from: CGRect)
  case foldOnto(@MainActor () -> CGRect)
  case turnOver(toBack: Bool)
  case cover
  case leaf(Leaf.Side)
  case bringUp(from: CGFloat)
  case freshSheet
  case putAway
  case tear
  /// Night falls, or day breaks: it spreads from a point, such as the switch that was pressed.
  case spread(from: CGPoint)
  /// The roller prints the new words over the old ones, which stand there until it has passed.
  case corrected(CGRect)
  case story(StoryPlace)
  case storyBack(@MainActor () -> StoryPlace)

  /// A story is lifted out of its paper. Where its first line stands is not known: near the top.
  static func lift(from place: CGRect) -> Way { .story(StoryPlace(place)) }
  /// It settles back into its place, which is asked for when the paper is there.
  static func settle(onto place: @escaping @MainActor () -> CGRect) -> Way {
    .storyBack { StoryPlace(place()) }
  }

  var length: Double {
    switch self {
    case .unfold: 0.68
    case .foldOnto: 0.6
    case .turnOver: 0.76
    case .cover: 0.5
    case .leaf: 0.62
    case .bringUp: 0.62
    case .freshSheet: 0.52
    case .putAway: 0.42
    case .tear: 0.86
    case .spread: 0.72
    case .corrected: 0.43
    case .story: 0.48
    case .storyBack: 0.4
    }
  }
  /// Whether what comes flies, and not only what goes: then it needs a picture too.
  var bringsPicture: Bool {
    switch self {
    case .unfold, .turnOver, .cover, .bringUp, .freshSheet, .story, .storyBack, .corrected: true
    case .foldOnto, .leaf, .putAway, .spread, .tear: false
    }
  }
}

/// Where a story stands on its paper, in the stage's coordinates.
struct StoryPlace {
  var place: CGRect
  /// The top of its first line.
  var words: CGFloat
  /// The size of its letters there, as a part of their size on its page. The lead's is 1.
  var size: CGFloat = 1
  var isLead = true
}
extension StoryPlace {
  init(_ place: CGRect) { self.init(place: place, words: place.minY + 4) }
}

/// The one thing that moves paper. A movement is drawn from its time alone, so it can be turned round where it is.
@Observable final class Press {
  /// The name of the stage's coordinates.
  static let space = "press"
  static var isStill: Bool { Standards.still || UIAccessibility.isReduceMotionEnabled }

  /// Whether a sheet is in the air: the day's picture and everything else that lives waits for it.
  private(set) var isMoving = false
  /// Whether the slot of the press is open: a printed thought passes, and the Dynamic Island makes room for it.
  private(set) var slot = false

  @ObservationIgnored fileprivate weak var stage: StageController?
  @ObservationIgnored private var flights: [Flight] = []
  @ObservationIgnored private var last: CFTimeInterval?
  @ObservationIgnored private var held: Leaf?

  // MARK: - From page to page

  /// Changes the page. `change` is called once, always, and the page that comes is there when this returns.
  /// With `undo` it can be turned back while it moves.
  func go(
    _ way: Way, paper: Paper, undo: (@MainActor () -> Void)? = nil, change: @MainActor () -> Void
  ) async {
    finish()
    guard !Self.isStill, let scene = PaperScene.shared, let stage,
      let old = scene.picture(of: stage.page.view, afterUpdates: false)
    else { return change() }
    let size = stage.view.bounds.size
    let flight = Flight(length: way.length, pictures: [old], undo: undo)
    // The old page lies over the new one from the frame in which it changes.
    flight.moment = { _ in
      var lies = Sheet(.lies, at: 0, on: size, paper: paper)
      lies.b.w = 0
      return Aloft(sheets: [Aloft.Flying(sheet: lies, page: old)])
    }
    flight.isHeld = true
    if case .tear = way { flight.isTear = true }
    begin(flight)
    change()
    await breathe()
    guard flights.contains(where: { $0 === flight }) else { return }
    var new: (any MTLTexture)?
    if way.bringsPicture {
      new = scene.picture(of: stage.page.view, afterUpdates: true)
      guard let new else { return end(flight) }
      flight.pictures.append(new)
    }
    flight.moment = Self.moments(of: way, old: old, new: new ?? old, size: size, paper: paper)
    if case .foldOnto = way { flight.behind = { 0.94 + 0.06 * Curve.inOut($0) } }
    flight.cues = Self.cues(of: way)
    flight.isHeld = false
    _ = await flight.isOver()
  }

  static func moments(
    of way: Way, old: any MTLTexture, new: any MTLTexture, size: CGSize, paper: Paper
  ) -> @MainActor (Double) -> Aloft {
    func lying(_ page: any MTLTexture, scale: Double = 1, up: Double = 0, dim: Double = 0)
      -> Aloft.Flying
    {
      var sheet = Sheet(.lies, at: 0, on: size, paper: paper)
      sheet.from = [Float(scale), Float(-up), 0, 0]
      sheet.b.w = 0
      sheet.paper.w = Float(dim)
      return Aloft.Flying(sheet: sheet, page: page)
    }
    /// The paper without the story that was lifted out of it.
    func without(_ place: CGRect, _ page: any MTLTexture, scale: Double, dim: Double)
      -> Aloft.Flying
    {
      var one = lying(page, scale: scale, dim: dim)
      one.sheet.c.x = -3
      one.sheet.back = [
        Float(place.minX), Float(place.minY), Float(place.maxX), Float(place.maxY),
      ]
      return one
    }
    func flying(_ course: Sheet.Course, _ t: Double, _ page: any MTLTexture, side: Double = 1)
      -> Aloft.Flying
    {
      Aloft.Flying(sheet: Sheet(course, at: t, on: size, paper: paper, side: side), page: page)
    }
    let desk = paper.desk
    func story(_ k: Double, _ from: StoryPlace, paper: any MTLTexture, page: any MTLTexture)
      -> Aloft
    {
      var one = flying(.story, k, paper)
      one.sheet.from(from.place)
      one.sheet.c = [0, Float(from.words), Float(from.size), from.isLead ? 1 : 0]
      one.behind = page
      let done = Curve.clamp(k)
      return Aloft(
        sheets: [without(from.place, paper, scale: 1 - 0.05 * done, dim: 0.55 * done), one],
        ground: desk
      )
    }
    switch way {
    case .unfold(let from):
      return { t in
        var one = flying(.unfolds, t, new)
        one.sheet.from(from)
        one.sheet.b.z = Float(Curve.part(t, 0, 0.07))
        let back = Curve.inOut(t)
        return Aloft(
          sheets: [lying(old, scale: 1 - 0.06 * back, dim: 0.5 * back), one], ground: paper.desk)
      }
    case .foldOnto(let to):
      var place: CGRect?
      return { t in
        // (Asked for when the page is there, and once: it does not move on the way.)
        let onto = place ?? to()
        place = onto
        var one = flying(.unfolds, 1 - t, old)
        one.sheet.from(onto)
        one.sheet.b.z = Float(Curve.part(1 - t, 0, 0.07))
        return Aloft(sheets: [one])
      }
    case .turnOver(let toBack):
      return { t in
        var one = flying(.turnsOver, t, old, side: toBack ? 1 : -1)
        one.behind = new
        return Aloft(sheets: [one], ground: paper.desk)
      }
    case .cover:
      return { t in
        let g = Curve.out(t)
        return Aloft(
          sheets: [lying(old, scale: 1 - 0.045 * g, dim: 0.5 * g), flying(.covers, t, new)],
          ground: paper.desk)
      }
    case .leaf(let side):
      return { t in
        Aloft(sheets: [flying(.leaf, Curve.inOut(t), old, side: side == .older ? -1 : 1)])
      }
    case .bringUp(let from):
      return { t in
        let k = Curve.inOut(t)
        var one = flying(.comesUp, t, new)
        one.sheet.from = [Float(from), 0, 0, 0]
        return Aloft(
          sheets: [lying(old, scale: 1 - 0.06 * k, up: size.height * 0.2 * k, dim: 0.3 * k), one],
          ground: paper.desk)
      }
    case .freshSheet:
      return { t in
        let k = Curve.out(t)
        return Aloft(
          sheets: [lying(old, scale: 1 - 0.05 * k, dim: 0.35 * k), flying(.rises, t, new)],
          ground: paper.desk)
      }
    case .putAway:
      return { t in Aloft(sheets: [flying(.drops, t, old)]) }
    case .spread(let from):
      return { t in
        var one = lying(old)
        one.sheet.from.w = 1
        one.sheet.c = [0, Float(from.x), Float(from.y), Float(Curve.inOut(t) * 1.24 * size.height)]
        return Aloft(sheets: [one])
      }
    case .corrected(let words):
      return { t in
        let k = Curve.soft(Curve.part(t, 0.04, 0.94))
        let y = words.minY + k * (words.height + 20) - 10
        var one = lying(new)
        one.behind = old
        one.sheet.c.x = 3
        one.sheet.b.x = Float((y - 4) / size.height)
        let solid = Curve.part(t, 0, 0.06) * (1 - Curve.part(t, 0.92, 1))
        return Aloft(
          sheets: [one],
          roller: RollerLook(y: y, on: size, ink: paper.spot, grain: paper.on, solid: solid))
      }
    case .tear:
      return { t in
        Aloft(
          sheets: [-1.0, 1.0].map { side -> Aloft.Flying in
            var half = flying(.tears, t, old, side: side)
            half.sheet.c = [Float(side), Float(t * 2), 0, 0]
            return half
          })
      }
    case .story(let from):
      return { t in story(Curve.past(t), from, paper: old, page: new) }
    case .storyBack(let from):
      var place: StoryPlace?
      return { t in
        let onto = place ?? from()
        place = onto
        return story(1 - Curve.inOut(t), onto, paper: new, page: old)
      }
    }
  }

  private static func cues(of way: Way) -> [Cue] {
    switch way {
    case .unfold: [Cue(0, .paper, .tap), Cue(0.45, nil, .tick), Cue(0.9, nil, .thud)]
    case .foldOnto: [Cue(0, .paper, .tap), Cue(0.93, .thud, .thud)]
    case .turnOver, .cover, .leaf, .freshSheet, .putAway, .story, .storyBack: [Cue(0, .leaf, .tap)]
    case .bringUp: [Cue(0, .paper, .tap), Cue(0.85, nil, .thud)]
    case .corrected:
      [Cue(0, .roller, nil), Cue(0.21, nil, .tick), Cue(0.47, nil, .tick), Cue(0.72, nil, .tick)]
    case .spread: [Cue(0, nil, .rise), Cue(0.9, nil, .thud)]
    case .tear: [Cue(0, .tear, .warning)]
    }
  }

  // MARK: - Under a finger

  /// Takes the page by its edge. What comes lies under it already: `change` puts it there, and `undo` takes it
  /// away again if the page falls back. Asked for while a page still falls, it is caught where it is.
  /// Nil with Reduce Motion: then `go(.leaf(…))` when the finger has gone far enough.
  func leaf(
    _ side: Leaf.Side, paper: Paper, change: @MainActor () -> Void,
    undo: @escaping @MainActor () -> Void
  ) -> Leaf? {
    if let held, held.flight.undo != nil, flights.contains(where: { $0 === held.flight }) {
      held.caught()
      return held
    }
    finish()
    guard !Self.isStill, let scene = PaperScene.shared, let stage,
      let old = scene.picture(of: stage.page.view, afterUpdates: false)
    else { return nil }
    let size = stage.view.bounds.size
    let flight = Flight(length: 0.34, pictures: [old], undo: undo)
    flight.moment = { t in
      let sheet = Sheet(.leaf, at: t, on: size, paper: paper, side: side == .older ? -1 : 1)
      return Aloft(sheets: [Aloft.Flying(sheet: sheet, page: old)])
    }
    flight.isHeld = true
    begin(flight)
    change()
    Cue(0, .leaf, .tick).play()
    let leaf = Leaf(side, flight: flight, width: size.width)
    held = leaf
    return leaf
  }

  // MARK: - Printing

  /// What was written is inked and goes up into the slot. `taken` empties the page: it is called before this
  /// returns, and the next thought can be written in the same frame. `words`: their place, in the stage's coordinates.
  /// `cursor` hides it for the picture: it is not printed.
  func print(
    _ words: CGRect, paper: Paper, cursor: @MainActor (_ isSeen: Bool) -> Void,
    taken: @MainActor () -> Void
  ) {
    Cue(0, .printed, .thud).play()
    for other in flights where !other.isPrint { end(other) }
    cursor(false)
    defer { cursor(true) }
    guard !Self.isStill, let scene = PaperScene.shared, let stage, flights.count < 3,
      let page = scene.picture(of: stage.page.view, afterUpdates: true)
    else { return taken() }
    let size = stage.view.bounds.size
    let top = max(0, words.minY - 12)
    let high = min(size.height * 0.5, max(120, words.height + 44))
    let slot = size.height / 2 - stage.slotFoot
    let wide = min(size.width * 0.56, 240)
    let flight = Flight(length: 0.96, pictures: [page], undo: nil)
    flight.isPrint = true
    flight.moment = { t in
      let inked = Curve.soft(Curve.part(t, 0.05, 0.33))
      var sheet = Sheet(.feeds, at: t, on: size, paper: paper)
      sheet.stage.z = Float(high)
      sheet.stage.w = Float(top)
      sheet.rect = [0, Float(top / size.height), 1, Float((top + high) / size.height)]
      sheet.from = [Float(slot), Float(wide), 0, 0]
      sheet.b.x = Float(inked * 1.12 - 0.06)
      if t > 0.33 { sheet.b.y = Float(slot) }
      var moment = Aloft(sheets: [Aloft.Flying(sheet: sheet, page: page)])
      if t > 0.03, t < 0.36 {
        moment.roller = RollerLook(
          y: top + inked * (high + 30) - 14, on: size, ink: paper.spot, grain: paper.on,
          solid: Curve.part(t, 0.03, 0.06) * (1 - Curve.part(t, 0.32, 0.36)))
      }
      return moment
    }
    flight.cues = [
      Cue(0.12, nil, .tick), Cue(0.2, nil, .tick), Cue(0.28, nil, .tick), Cue(0.93, nil, .thud),
    ]
    begin(flight)
    taken()
  }

  // MARK: - Turned round, and over

  /// What moves goes back to where it came from, if it can. Whether it does.
  /// `tear`: that one alone, and nothing that began since.
  @discardableResult func turnBack(tear: Bool = false) -> Bool {
    guard
      let flight = flights.last(where: {
        $0.undo != nil && !$0.isHeld && $0.speed > 0 && (!tear || $0.isTear)
      })
    else { return false }
    flight.speed = -flight.speed
    Haptics.shared.play(.tick)
    return true
  }
  /// Everything is where it goes to, at once.
  func finish() { for flight in flights { end(flight) } }

  // MARK: - The clock

  private func begin(_ flight: Flight) {
    if flights.isEmpty { last = nil }
    flights.append(flight)
    isMoving = true
    stage?.show(moment())
  }

  private func end(_ flight: Flight) {
    guard flights.contains(where: { $0 === flight }) else { return }
    if flight.speed < 0, let undo = flight.undo {
      // (The page under it changes back while the sheet still lies over it.)
      flight.undo = nil
      flight.at = 0
      flight.isHeld = true
      undo()
      flight.over(false)
      Task {
        await breathe()
        remove(flight)
      }
    } else {
      flight.over(flight.speed > 0)
      remove(flight)
    }
  }
  private func remove(_ flight: Flight) {
    guard let at = flights.firstIndex(where: { $0 === flight }) else { return }
    flights.remove(at: at)
    for picture in flight.pictures { PaperScene.shared?.give(picture) }
    if held?.flight === flight { held = nil }
    if flights.isEmpty {
      isMoving = false
      slot = false
      stage?.rest()
    }
  }

  /// One frame on: called by the stage for each frame it shows.
  fileprivate func advance(to now: CFTimeInterval) -> Aloft {
    // (After a hitch a movement goes on where it was seen last, and does not leap.)
    let step = min(now - (last ?? now), 1.0 / 20)
    last = now
    for flight in flights where !flight.isHeld {
      let was = flight.at
      flight.at = Curve.clamp(was + step / flight.length * flight.speed)
      if flight.speed > 0 {
        for cue in flight.cues where cue.at >= was && cue.at < flight.at { cue.play() }
      }
      if flight.speed > 0 ? flight.at >= 1 : flight.at <= 0 { end(flight) }
    }
    return moment()
  }

  private func moment() -> Aloft {
    var all = Aloft()
    var scale = 1.0
    var passes = false
    for flight in flights {
      let now = flight.moment(flight.at)
      all.sheets += now.sheets
      all.roller = now.roller ?? all.roller
      all.ground = now.ground ?? all.ground
      scale = flight.behind?(flight.at) ?? scale
      if flight.isPrint, flight.at > 0.3, flight.at < 0.92 { passes = true }
    }
    if slot != passes { slot = passes }
    stage?.set(scale: scale)
    return all
  }

  /// Until the page has been laid out and drawn once.
  private func breathe() async { try? await Task.sleep(for: .milliseconds(34)) }
}

/// A sound and a touch at a moment of a movement.
struct Cue {
  let at: Double
  let sound: Sound?
  let feel: Haptics.Feel?
  init(_ at: Double, _ sound: Sound?, _ feel: Haptics.Feel?) {
    self.at = at
    self.sound = sound
    self.feel = feel
  }
  func play() {
    if let sound { Sounds.shared.play(sound) }
    if let feel { Haptics.shared.play(feel) }
  }
}

/// A movement on its way.
final class Flight {
  let length: Double
  var pictures: [any MTLTexture]
  var undo: (@MainActor () -> Void)?
  var moment: @MainActor (Double) -> Aloft = { _ in Aloft() }
  /// How large the page that is there is meanwhile.
  var behind: (@MainActor (Double) -> Double)?
  var cues: [Cue] = []
  var at = 0.0
  var speed = 1.0
  /// It waits, or a finger has it.
  var isHeld = false
  var isPrint = false
  var isTear = false
  private var ended: Bool?
  private var waiting: [CheckedContinuation<Bool, Never>] = []

  init(length: Double, pictures: [any MTLTexture], undo: (@MainActor () -> Void)?) {
    self.length = length
    self.pictures = pictures
    self.undo = undo
  }
  func over(_ isThere: Bool) {
    guard ended == nil else { return }
    ended = isThere
    for one in waiting { one.resume(returning: isThere) }
    waiting = []
  }
  /// Whether it came to where it goes.
  func isOver() async -> Bool {
    if let ended { return ended }
    return await withCheckedContinuation { waiting.append($0) }
  }
}

/// A page under a finger.
final class Leaf {
  /// Older days lie to the left: the finger pulls to the right.
  enum Side { case older, newer }
  let side: Side
  fileprivate let flight: Flight
  private let width: CGFloat
  /// How far it was when it was taken.
  private var base = 0.0

  fileprivate init(_ side: Side, flight: Flight, width: CGFloat) {
    self.side = side
    self.flight = flight
    self.width = width
  }
  fileprivate func caught() {
    flight.isHeld = true
    flight.speed = 1
    base = flight.at
    Haptics.shared.play(.tick)
  }

  /// `distance`: how far the finger has gone since it touched, to the right positive.
  func move(to distance: CGFloat) {
    let way = side == .older ? distance : -distance
    flight.at = Curve.clamp(base + way / width)
  }
  /// Lets go of it. `speed` in points a second, to the right positive. Whether the page is turned.
  @discardableResult func release(speed: CGFloat) async -> Bool {
    let way = side == .older ? speed : -speed
    let turns = way > 350 || (flight.at > 0.24 && way > -350)
    flight.speed = turns ? 1 : -1
    flight.isHeld = false
    if turns { Haptics.shared.play(.tap) }
    return await flight.isOver()
  }
}

// MARK: - The stage

/// Holds the pages, edge to edge, and over them the paper that flies. The bar and the round keys stay outside.
struct PressStage<Page: View>: View {
  let press: Press
  @ViewBuilder let page: () -> Page
  init(_ press: Press, @ViewBuilder page: @escaping () -> Page) {
    self.press = press
    self.page = page
  }
  var body: some View {
    StageHolder(press: press, page: page().coordinateSpace(.named(Press.space))).ignoresSafeArea()
  }
}

private struct StageHolder<Page: View>: UIViewControllerRepresentable {
  let press: Press
  let page: Page
  func makeUIViewController(context: Context) -> StageController { StageController(press: press) }
  func updateUIViewController(_ stage: StageController, context: Context) {
    stage.page.rootView = AnyView(
      // (Not `\.self`: with all that is around it the page would be out of VoiceOver's sight. The rest it has from iOS.)
      page.environment(\.scenePhase, context.environment.scenePhase)
        .environment(\.pageWidth, context.environment.pageWidth)
        .environment(\.paper, context.environment.paper))
  }
}

final class StageController: UIViewController, MTKViewDelegate {
  let page = UIHostingController(rootView: AnyView(EmptyView()))
  private let press: Press
  private var air: MTKView?

  init(press: Press) {
    self.press = press
    super.init(nibName: nil, bundle: nil)
    press.stage = self
  }
  @available(*, unavailable) required init?(coder: NSCoder) { fatalError("It is made in code.") }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .clear
    addChild(page)
    // (A page knows of the keyboard from the desk: it is not to be pushed up by it.)
    page.safeAreaRegions = .container
    page.view.backgroundColor = .clear
    page.view.frame = view.bounds
    page.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(page.view)
    page.didMove(toParent: self)
    let centre = NotificationCenter.default
    centre.addObserver(
      self, selector: #selector(leaves), name: UIApplication.willResignActiveNotification,
      object: nil)
    centre.addObserver(
      self, selector: #selector(isGone), name: UIApplication.didEnterBackgroundNotification,
      object: nil)
  }
  @objc private func leaves() { press.finish() }
  @objc private func isGone() { PaperScene.shared?.letGo() }

  /// Where a printed sheet is out of sight: under the Dynamic Island, or over the edge where there is none.
  var slotFoot: CGFloat { view.safeAreaInsets.top >= 59 ? 46 : 0 }

  func set(scale: Double) {
    page.view.transform = scale == 1 ? .identity : CGAffineTransform(scaleX: scale, y: scale)
  }

  /// Made for the first movement, and kept: it costs nothing while it rests.
  private func sky() -> MTKView? {
    if let air { return air }
    guard let scene = PaperScene.shared else { return nil }
    let made = MTKView(frame: view.bounds, device: scene.device)
    made.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    made.colorPixelFormat = PaperScene.colour
    made.depthStencilPixelFormat = PaperScene.depth
    made.sampleCount = PaperScene.samples
    made.clearDepth = 1
    made.preferredFramesPerSecond = 120
    made.isOpaque = false
    made.backgroundColor = .clear
    made.isUserInteractionEnabled = false
    made.isPaused = true
    made.isHidden = true
    (made.layer as? CAMetalLayer)?.colorspace = CGColorSpace(name: CGColorSpace.sRGB)
    made.delegate = self
    view.addSubview(made)
    air = made
    return made
  }

  /// Shows a moment in the same frame in which the page changes under it.
  func show(_ moment: Aloft) {
    guard let air = sky() else { return }
    air.isHidden = false
    draw(moment, in: air, atOnce: true)
    air.isPaused = false
  }
  func rest() {
    air?.isPaused = true
    air?.isHidden = true
    set(scale: 1)
  }

  func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {}
  func draw(in view: MTKView) {
    guard press.isMoving else { return }
    let moment = press.advance(to: CACurrentMediaTime())
    guard press.isMoving else { return }
    draw(moment, in: view, atOnce: false)
  }

  private func draw(_ moment: Aloft, in view: MTKView, atOnce: Bool) {
    guard let scene = PaperScene.shared, let layer = view.layer as? CAMetalLayer else { return }
    layer.presentsWithTransaction = atOnce
    let under = moment.ground?.simd ?? SIMD4(repeating: 0)
    view.clearColor = MTLClearColor(
      red: Double(under.x), green: Double(under.y), blue: Double(under.z),
      alpha: moment.ground == nil ? 0 : 1)
    guard let pass = view.currentRenderPassDescriptor, let drawable = view.currentDrawable,
      let buffer = scene.queue.makeCommandBuffer(),
      let encoder = buffer.makeRenderCommandEncoder(descriptor: pass)
    else { return }
    scene.draw(moment, with: encoder)
    encoder.endEncoding()
    if atOnce {
      buffer.commit()
      buffer.waitUntilScheduled()
      drawable.present()
    } else {
      buffer.present(drawable)
      buffer.commit()
    }
  }
}
