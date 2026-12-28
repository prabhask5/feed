import XCTest
final class Look: XCTestCase {
  let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
  let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  let web = XCUIApplication(bundleIdentifier: "com.apple.webapp")
  let env = ProcessInfo.processInfo.environment
  var out: String { env["OUT"] ?? "/tmp/look" }
  var n = 0
  func shot(_ name: String) {
    n += 1
    try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: String(format: "%@/%04d-%@.png", out, n, name)))
  }
  func tree(_ app: XCUIApplication, _ name: String) {
    try? app.debugDescription.write(toFile: "\(out)/tree-\(name).txt", atomically: true, encoding: .utf8)
  }
  @discardableResult func tap(_ app: XCUIApplication, _ names: [String], _ wait: TimeInterval = 6) -> Bool {
    let end = Date().addingTimeInterval(wait)
    while Date() < end {
      for name in names {
        let found = app.descendants(matching: .any).matching(NSPredicate(format: "label ==[c] %@ OR identifier ==[c] %@", name, name))
        for i in 0..<min(found.count, 4) { let e = found.element(boundBy: i); if e.exists && e.isHittable { e.tap(); return true } }
      }
      usleep(300_000)
    }
    return false
  }
  func at(_ x: Double, _ y: Double) -> XCUICoordinate { board.coordinate(withNormalizedOffset: CGVector(dx: x / 402, dy: y / 874)) }
  func home() { XCUIDevice.shared.press(.home); sleep(1); XCUIDevice.shared.press(.home); sleep(2) }
  func watch(_ name: String, _ seconds: Double, _ every: Double) {
    let end = Date().addingTimeInterval(seconds)
    while Date() < end { let t = Date(); shot(name); let left = every - Date().timeIntervalSince(t); if left > 0 { usleep(UInt32(left * 1e6)) } }
  }
  func testLook() {
    let url = (env["URL"] ?? "") + "/demo"
    safari.launch()
    XCUIDevice.shared.system.open(URL(string: url)!)
    sleep(9); shot("biga"); tree(safari, "safari")
    tap(safari, ["Journeys"], 6); sleep(2); shot("biga")
    tap(safari, ["Play all"], 6); watch("safari", (env["PLAY"] ?? "") == "200" ? 20 : 60, 2.0)
    at(201, 500).tap(); sleep(1); shot("biga")            // stands still
    safari.launch(); sleep(1)
    XCUIDevice.shared.system.open(URL(string: url)!); sleep(5)
    if !tap(safari, ["Share", "ShareButton"], 3) { tap(safari, ["More", "MoreButton", "PageFormatMenuButton", "Page Menu"], 5); sleep(1); tap(safari, ["Share"], 5) }
    sleep(2)
    if !tap(safari, ["Add to Home Screen"], 3) {
      if !tap(safari, ["View More", "More"], 3) { safari.swipeUp() }
      sleep(1)
      if !tap(safari, ["Add to Home Screen"], 3) { safari.swipeUp(); tap(safari, ["Add to Home Screen"], 4) }
    }
    sleep(3); shot("biga"); tree(safari, "add")
    tap(safari, ["Add"], 5); sleep(4); home()
    var icon = board.icons.matching(NSPredicate(format: "label BEGINSWITH 'Feed'")).firstMatch
    for _ in 0..<4 where !(icon.exists && icon.isHittable) { board.swipeLeft(); sleep(1); icon = board.icons.matching(NSPredicate(format: "label BEGINSWITH 'Feed'")).firstMatch }
    tree(board, "home"); shot("bigh")
    guard icon.exists else { return }
    icon.tap(); watch("open", 8, 0.4)
    shot("bigh"); tree(board, "app")
    // Writing by hand: the keyboard, printing, the paper.
    at(120, 180).tap(); sleep(3); shot("bigh")
    web.typeText("A thought from the simulator."); sleep(2); shot("bigh")
    at(201, 500).tap(); sleep(1); shot("bigh")
    if !tap(web, ["Print it"], 3) { tap(board, ["Print it"], 3) }
    watch("print", 5, 0.4); shot("bigh")
    if !tap(web, ["Journeys"], 4) { tap(board, ["Journeys"], 3) }
    sleep(2); shot("bigh")
    if !tap(web, ["Play all"], 4) { tap(board, ["Play all"], 3) }
    watch("play", Double(env["PLAY"] ?? "") ?? 200, 3.0)
    // The bar, folded and opened, and away and back.
    shot("bigz"); home(); sleep(3); icon.tap(); sleep(3); shot("bigz")
  }
}
