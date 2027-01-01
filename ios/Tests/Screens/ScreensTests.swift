import XCTest

/// A finger walks through the app, on invented papers.
final class ScreensTests: XCTestCase {
  override func setUp() { continueAfterFailure = false }

  @MainActor private func open(_ step: String, still: Bool = true) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = ["-demo", step] + (still ? ["-still"] : [])
    app.launch()
    return app
  }
  @MainActor private func sees(_ it: XCUIElement, _ seconds: Double = 20, line: UInt = #line) {
    guard !it.waitForExistence(timeout: seconds) else { return }
    XCTFail("\(it) is not there. What is: \(XCUIApplication().debugDescription)", line: line)
  }
  @MainActor private func text(_ app: XCUIApplication, _ beginning: String) -> XCUIElement {
    app.descendants(matching: .any).matching(
      NSPredicate(format: "label BEGINSWITH %@", beginning)
    ).firstMatch
  }

  @MainActor func testAThoughtIsWrittenPrintedAndOnTodaysPaper() {
    let app = open("write", still: false)
    let field = app.textViews.firstMatch
    sees(field)
    field.typeText("The moon is a coin somebody dropped")
    app.buttons["Print it"].tap()
    sees(app.buttons["Today’s paper, Five thoughts"])
    app.buttons["Today’s paper, Five thoughts"].tap()
    sees(text(app, "The moon is a coin"))
  }

  @MainActor func testTheBarLeadsEverywhere() {
    let app = open("paper")
    sees(app.buttons["tab-papers"])
    app.buttons["tab-papers"].tap()
    sees(text(app, "Papers"))
    app.buttons["tab-back"].tap()
    sees(text(app, "The back page"))
    app.buttons["tab-today"].tap()
    sees(text(app, "The kettle sounds like rain"))
    app.buttons["write"].tap()
    sees(app.textViews.firstMatch)
  }

  @MainActor func testAStoryIsThrownAwayAndComesBack() {
    let app = open("story")
    sees(app.buttons["More"])
    app.buttons["More"].tap()
    app.buttons["Throw away"].tap()
    sees(app.staticTexts["said"])
    app.buttons["Undo"].tap()
    sees(text(app, "The kettle sounds like rain"))
  }

  @MainActor func testSettingsAndItsPagesAndBack() {
    let app = open("settings")
    for page in ["lock", "webPasscode", "devices", "tokens", "connection"] {
      let row = app.buttons["to-\(page)"]
      sees(row)
      row.tap()
      sees(app.buttons["back"])
      app.buttons["back"].tap()
      sees(row)
    }
  }

  @MainActor func testALockIsChosenAndAsksAndOpens() {
    let app = open("lock")
    sees(app.buttons["1"])
    for digit in ["1", "2", "3", "4", "5", "7"] { app.buttons[digit].tap() }
    sees(app.staticTexts["Not that one."])
    for digit in ["1", "2", "3", "4", "5", "6"] { app.buttons[digit].tap() }
    sees(app.textViews.firstMatch)
  }

  @MainActor func testThePasscodeOfTheWebAppIsAskedForEachTimeAndAWrongOneIsSaid() {
    let app = open("tokens")
    let stop = app.buttons["Stop My Shortcut"]
    sees(stop)
    stop.tap()
    sees(app.buttons["Stay"])
    app.buttons["Stop it"].firstMatch.tap()
    sees(app.buttons["1"])
    for _ in 0..<6 { app.buttons["1"].tap() }
    sees(app.staticTexts["Not that one."])
  }

  @MainActor func testAnAddressIsLookedAtAndTheTokenIsNext() {
    let app = open("connect")
    let address = app.textFields["Address"]
    sees(address)
    address.tap()
    address.typeText("feed.example.com\n")
    XCTAssertTrue(app.secureTextFields["Token"].waitForExistence(timeout: 8))
  }

  /// Every step can be opened, and none of them ends the app.
  @MainActor func testEveryStepOpens() throws {
    let app = open("write")
    app.terminate()
    for step in [
      "paper-full", "paper-empty", "story-correcting", "find-rain", "back-page", "set-up",
      "first-papers", "says-no-signal", "question", "gone",
    ] {
      app.launchArguments = ["-demo", step, "-still"]
      app.launch()
      XCTAssertEqual(app.state, .runningForeground, step)
      app.terminate()
    }
  }
}
