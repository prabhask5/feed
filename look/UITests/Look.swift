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
  func say(_ what: String) { print("said: \(what)") }
  func press(_ name: String, _ wait: TimeInterval = 5) { if !tap(web, [name], wait) { if !tap(safari, [name], 1) { say("no key \(name)") } } }
  func journey(_ nth: Int, _ seconds: Double) {
    press("Journeys"); sleep(2); shot("bigj")
    let names = ["A new Feed", "An ordinary day", "Looking back", "On the train", "Another device", "Making it yours", "Your Supabase", "By night", "A first night"]
    let at = web.buttons.matching(NSPredicate(format: "label CONTAINS %@", names[nth - 1])).firstMatch
    if at.waitForExistence(timeout: 4) { at.tap() } else { say("no journey \(nth)") }
    sleep(UInt32(seconds))
  }
  func clean() {
    if safari.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Bookmarks'")).firstMatch.exists { at(364, 257).tap(); sleep(2) }
  }
  func testLook() {
    continueAfterFailure = true
    let url = (env["URL"] ?? "") + "/demo", what = env["WHAT"] ?? "all"
    safari.launch(); sleep(3)
    XCUIDevice.shared.system.open(URL(string: url)!)
    say("the demo is there: \(safari.buttons["Journeys"].waitForExistence(timeout: 90))"); sleep(5); clean(); shot("biga")
    say("keyboard up: \(safari.keyboards.count)")
    if safari.keyboards.count == 0 { at(150, 300).tap(); sleep(3); clean() }
    shot("biga"); let box = safari.buttons["Print it"].frame, keys = safari.keyboards.firstMatch.frame
    say("print it \(box) keyboard \(keys)")
    _ = tap(safari, ["Journeys"], 5); sleep(3); shot("biga")
    say("list open with the keyboard up: \(safari.buttons["Play all"].exists)")
    _ = tap(safari, ["Play all"], 5); sleep(25); shot("biga")
    at(201, 500).tap(); sleep(2); shot("biga"); at(201, 500).tap(); sleep(3)
    XCUIDevice.shared.system.open(URL(string: url)!); sleep(6); clean()
    if safari.keyboards.count > 0 { if !tap(safari, ["Done"], 2) { at(361, 505).tap() }; sleep(2) }
    shot("biga")
    if !tap(safari, ["Share", "ShareButton"], 3) { tap(safari, ["More", "MoreButton", "PageFormatMenuButton", "Page Menu"], 5); sleep(2); shot("biga"); tap(safari, ["Share"], 5) }
    sleep(3); shot("biga")
    if !tap(safari, ["Add to Home Screen"], 3) {
      if !tap(safari, ["View More", "More"], 3) { safari.swipeUp() }
      sleep(1)
      if !tap(safari, ["Add to Home Screen"], 3) { safari.swipeUp(); tap(safari, ["Add to Home Screen"], 4) }
    }
    sleep(3); shot("biga"); if !tap(safari, ["Add"], 5) { tree(safari, "add") }; sleep(4); home()
    let named = NSPredicate(format: "label BEGINSWITH 'Feed'")
    var icon = board.icons.matching(named).firstMatch
    for _ in 0..<5 where !(icon.exists && icon.isHittable) { board.swipeLeft(); sleep(1); icon = board.icons.matching(named).firstMatch }
    guard icon.exists else { say("no icon"); tree(board, "home"); return }
    icon.tap(); sleep(12); shot("bigh"); tree(web, "app")
    if what == "less" { journey(8, 200); shot("bigh"); journeyEnd(); return }
    at(120, 300).tap(); sleep(3); shot("bigh"); say("home: keyboard up: \(web.keyboards.count) print it \(web.buttons["Print it"].frame) keyboard \(web.keyboards.firstMatch.frame)")
    web.typeText("A thought from the simulator."); sleep(1); shot("bigh")
    press("Print it"); sleep(4); shot("bigh")
    _ = tap(web, ["Journeys"], 5); sleep(3); shot("bigh")
    say("home: list open with the keyboard up: \(web.buttons["Play all"].exists)")
    press("Close", 3); sleep(2); shot("bigh")
    at(345, 128).tap(); sleep(3); shot("bigh"); web.swipeUp(); sleep(2); shot("bigh")
    press("Papers"); sleep(3); shot("bigh"); web.swipeUp(); sleep(2); shot("bigh")
    press("Back page"); sleep(4); shot("bigh"); web.swipeUp(); sleep(2); shot("bigh")
    home(); sleep(3); icon.tap(); sleep(3); shot("bigh")
    web.terminate(); sleep(1); home(); icon.tap(); sleep(6); shot("bigh")
    press("Journeys"); sleep(2); press("Play all"); sleep(1790); shot("bigh")
  }
  func journeyEnd() { home() }
}
