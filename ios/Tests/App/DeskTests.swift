import Core
import Foundation
import Standards
import Testing

@testable import App

@MainActor @Suite struct DeskTests {
  @Test func everyStepIsThereAndHasItsOwnName() {
    #expect(Standards.steps.count > 50)
    #expect(Set(Standards.steps.map(\.id)).count == Standards.steps.count)
  }

  private func settled() async { try? await Task.sleep(for: .milliseconds(500)) }

  @Test func backGoesWhereOneCameFrom() async {
    let desk = await Demo.make("paper")
    desk.go(.papers)
    await settled()
    desk.go(.settings(.list))
    await settled()
    desk.go(.settings(.lock))
    await settled()
    desk.back()
    await settled()
    #expect(desk.place == .settings(.list))
    desk.back()
    await settled()
    #expect(desk.place == .papers)
    desk.go(.story("kettle"))
    await settled()
    desk.back()
    await settled()
    #expect(desk.place == .papers)
  }

  @Test func aStoryIsOnThePaperOfItsDay() async {
    let desk = await Demo.make("story-long")
    #expect(desk.paper.weekday == Invented.lamps.day.weekday)
    desk.show(.papers)
    #expect(desk.paper.weekday == Invented.today.weekday)
  }

  @Test func theBarDrawsTogetherAfterFortyPointsAndOpensAfterSeven() {
    let bar = Bar()
    for y in stride(from: 0.0, through: 90, by: 5) { bar.scrolled(to: y) }
    #expect(bar.isSmall)
    bar.scrolled(to: 86)
    #expect(bar.isSmall)
    bar.scrolled(to: 80)
    #expect(!bar.isSmall)
  }

  @Test func whatWantsAnAnswerStaysBeforeHowThingsAre() {
    let island = Island()
    island.say("refused", "A thought was not taken.", nil, "Look") { true }
    island.say("signal", "Back online.")
    #expect(island.word?.key == "refused")
    island.take(back: "refused")
    #expect(island.word == nil || island.word?.key == "signal")
  }

  @Test func aStoppedTokenLeadsToConnectAndKeepsWhatIsHere() async {
    let desk = await Demo.make("says-stopped")
    #expect(desk.island.word?.text == "Your token was stopped.")
    desk.island.press()
    await settled()
    #expect(desk.before == .connect)
    #expect(desk.connect.addressText == "feed.example.com")
    #expect(desk.journal.book.count > 0)
  }

  @Test func aDeedThatNeedsThePasscodeIsToldWhenItIsDoneAndWhenItIsNot() async {
    let desk = await Demo.make("tokens")
    async let asked = desk.withPasscode("To stop a token.") { _ in }
    await settled()
    desk.proof?.done(false)
    #expect(await asked == false)
  }

  @Test func midnightTurnsTodaysPaper() async {
    let desk = await Demo.make("paper")
    let next = Invented.today + 1
    desk.tick(Moment(day: next, minutes: 1, in: TimeZone.current.identifier).date)
    #expect(desk.today == next && desk.place == .paper(next))
  }

  /// A link, a widget or Siri leads somewhere, and the lock stays before it.
  @Test func aLinkDoesNotOpenTheLock() async {
    let desk = await Demo.make("lock")
    #expect(desk.lock.isLocked)
    desk.open(.story("kettle"))
    await settled()
    #expect(desk.lock.isLocked && desk.place == .story("kettle"))
  }

  @Test func anAddressThatDidNotAnswerIsAskedAgain() async {
    let desk = await Demo.make("connect-nothing")
    #expect(desk.connect.address == .wrong)
    desk.connect.look()
    await settled()
    #expect(desk.connect.address == .right)
  }

  @Test func aTokenGivenBeforeTheAddressWasLookedAtGoesOnByItself() async {
    let desk = await Demo.make("connect")
    desk.connect.addressText = "feed.example.com"
    desk.connect.tokenText = "fd_FAKE0000000000000000000000000000"
    desk.connect.connect(desk)
    try? await Task.sleep(for: .seconds(3))
    #expect(desk.journal.account != nil && desk.before != .connect)
  }

  @Test func undoOfATearTurnsNothingElseBack() async {
    let desk = await Demo.make("paper")
    desk.go(.papers)
    #expect(!desk.press.turnBack(tear: true))
    await settled()
    #expect(desk.place == .papers)
  }

  /// The store could not be opened while one connects: Connect stays, with the key that tries again.
  @Test func aFullDiskLeavesConnectWhereItIs() async {
    let desk = await Demo.make("spilled")
    #expect(desk.isSpilled)
    desk.before = .connect
    #expect(!desk.isSpilled)
  }

  @Test func lettersOfAHardwareKeyboardRestWhileAFieldHasTheCursor() async {
    let desk = await Demo.make("write")
    desk.field(begins: true)
    #expect(desk.isTyping)
    desk.field(begins: true)
    desk.field(begins: false)
    #expect(desk.isTyping, "one field after another")
    desk.field(begins: false)
    #expect(!desk.isTyping)
  }
}
