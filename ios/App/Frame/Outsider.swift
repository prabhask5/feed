import ActivityKit
import Core
import Foundation
import Standards
import WidgetKit

/// What is seen of Feed while it is not open: what its widgets read, and its Live Activities.
@MainActor final class Outsider {
  private let desk: Desk
  private var writing: Task<Void, Never>?
  private var written: Outside?
  private var papers: String?
  private var kept: String?

  init(desk: Desk) { self.desk = desk }

  /// After each change, once for many.
  func changed() {
    guard writing == nil else { return }
    writing = Task {
      try? await Task.sleep(for: .milliseconds(400))
      writing = nil
      write()
    }
  }
  func write() {
    guard desk.journal.isRead || desk.journal.account == nil else { return }
    let now = desk.journal.outside(isLocked: desk.lock.isOn, today: desk.today)
    guard now != written else { return }
    written = now
    Standards.shared.set(now, for: Outside.key)
    WidgetCenter.shared.reloadAllTimelines()
  }

  // MARK: Live Activities

  private var mayShow: Bool { ActivityAuthorizationInfo().areActivitiesEnabled }

  /// As the first papers come in. It is seen once the app is left.
  func brings() {
    guard let bringing = desk.journal.bringing else {
      guard let papers else { return }
      self.papers = nil
      let all = desk.journal.book.count
      let end = PapersActivity.ContentState(here: all, of: all, isDone: true)
      Task { await Self.end(papers, with: end) }
      return
    }
    let state = PapersActivity.ContentState(
      here: bringing.here, of: bringing.of,
      month: bringing.month.map { "\(Words.months[$0.month - 1]) \($0.year)" })
    let content = ActivityContent(state: state, staleDate: .now.addingTimeInterval(900))
    if let papers {
      Task { await Self.update(papers, content) }
    } else if mayShow, bringing.here > 0 {
      papers = try? Activity.request(
        attributes: PapersActivity(weekday: desk.today.weekday), content: content
      ).id
    }
  }

  /// The app goes out of sight with something that waits.
  func leaves() {
    guard desk.journal.waiting > 0, !desk.journal.isReached, mayShow, kept == nil,
      keptState.count > 0
    else { return }
    kept = try? Activity.request(
      attributes: KeptActivity(weekday: desk.today.weekday),
      content: ActivityContent(state: keptState, staleDate: .now.addingTimeInterval(8 * 3600))
    ).id
  }
  /// In the background: fewer wait, or none.
  func sends() {
    guard let kept else { return }
    if desk.journal.waiting == 0 { return end() }
    let content = ActivityContent(state: keptState, staleDate: nil)
    Task { await Self.update(kept, content) }
  }
  /// It was opened: what waits is seen inside now.
  func seen() { end() }

  private func end() {
    kept = nil
    Task { await Self.endKept() }
  }
  // (iOS keeps them, and they are not to be passed from one thread to another: each is asked for by its id)
  @concurrent nonisolated private static func update(
    _ id: String, _ content: ActivityContent<PapersActivity.ContentState>
  ) async {
    for one in Activity<PapersActivity>.activities where one.id == id { await one.update(content) }
  }
  @concurrent nonisolated private static func update(
    _ id: String, _ content: ActivityContent<KeptActivity.ContentState>
  ) async {
    for one in Activity<KeptActivity>.activities where one.id == id { await one.update(content) }
  }
  @concurrent nonisolated private static func end(
    _ id: String, with state: PapersActivity.ContentState
  ) async {
    for one in Activity<PapersActivity>.activities where one.id == id {
      await one.end(
        ActivityContent(state: state, staleDate: nil),
        dismissalPolicy: .after(.now.addingTimeInterval(4)))
    }
  }
  @concurrent nonisolated private static func endKept() async {
    for one in Activity<KeptActivity>.activities { await one.end(nil, dismissalPolicy: .immediate) }
  }
  private var keptState: KeptActivity.ContentState {
    let words =
      desk.lock.isOn ? nil : desk.journal.newest.flatMap { desk.journal.thought($0)?.body }
    return .init(
      count: desk.journal.book.all.count(where: \.waits),
      words: words.map { String($0.prefix(160)) },
      hasSignal: desk.journal.hasSignal)
  }
}
