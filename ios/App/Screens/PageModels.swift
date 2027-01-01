import SwiftUI

/// What the pages and the keys that stand over them have in common. There is one of each, for as long as the app lives:
/// a page that is left and opened again is where it was.
@MainActor @Observable final class PageModels {
  let write = WriteModel()
  let paper = PaperModel()
  let story = StoryModel()
  let papers = PapersModel()
  let find = FindModel()
  let back = BackModel()
  init() {}
}
