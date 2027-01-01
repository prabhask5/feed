import Core
import SwiftUI

/// What is looked for, and what was found. It stays while a story of it is read.
@MainActor @Observable final class FindModel {
  var question = ""
  private(set) var found: Found?
  private(set) var hits: [Hit] = []
  /// It takes long enough to be seen: the first time of a long journal.
  private(set) var looks = false
  @ObservationIgnored var scrolled: CGFloat = 0
  @ObservationIgnored let places = StoryPlaces()
  @ObservationIgnored private var asks: Task<Void, Never>?
  @ObservationIgnored private var reads = false
  private static let page = 40

  /// From Siri, or a link: these words, and what they find.
  func ask(_ words: String, _ desk: Desk) {
    question = words
    ask(desk.journal, after: .zero)
  }

  /// At each letter, 60 ms after it.
  func ask(_ journal: Journal, after wait: Duration = .milliseconds(60)) {
    asks?.cancel()
    let asked = question.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !asked.isEmpty else {
      found = nil
      hits = []
      looks = false
      return
    }
    asks = Task { [weak self] in
      try? await Task.sleep(for: wait)
      guard !Task.isCancelled else { return }
      let sign = Task {
        try? await Task.sleep(for: .milliseconds(120))
        if !Task.isCancelled { self?.looks = true }
      }
      let found = await journal.find(asked)
      let first = journal.hits(found, from: 0, count: Self.page)
      sign.cancel()
      guard !Task.isCancelled, let self else { return }
      looks = false
      self.found = found
      hits = first
    }
  }

  /// The next forty, before one is at the end of these.
  func more(_ journal: Journal, at place: Int) {
    guard let found, !reads, hits.count < found.total, place >= hits.count - 8 else { return }
    reads = true
    Task {
      // (Not in the middle of the frame that asked for it.)
      await Task.yield()
      defer { reads = false }
      guard self.found?.question == found.question else { return }
      let known = Set(hits.map(\.id))
      hits += journal.hits(found, from: hits.count, count: Self.page).filter {
        !known.contains($0.id)
      }
    }
  }

  func clear() {
    asks?.cancel()
    question = ""
    found = nil
    hits = []
    looks = false
    scrolled = 0
  }

  /// Writes a filter behind what is there, or takes it out again.
  func turn(_ filter: String) {
    if let at = question.range(of: filter), filter != "\"" {
      question.removeSubrange(at)
      question = question.split(separator: " ").joined(separator: " ")
    } else {
      let before = question.trimmingCharacters(in: .whitespaces)
      question = (before.isEmpty ? "" : before + " ") + filter + (filter == "\"" ? "" : " ")
    }
  }
}

struct FindScreen: View {
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper
  @FocusState private var isUsed: Bool
  @State private var at = ScrollPosition()

  var body: some View {
    @Bindable var model = desk.pages.find
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        Title("Papers").padding(.trailing, 60)
        GlassField("Find a story", text: $model.question, inUse: isUsed) {
          Glyph(.find)
        } after: {
          Button {
            model.clear()
            isUsed = false
            desk.show(.papers)
          } label: {
            Glyph(.close, 18).frame(width: 44, height: 44).contentShape(.rect)
          }
          .padding(.trailing, -12)
          .accessibilityLabel("Clear")
        }
        .focused($isUsed)
        .submitLabel(.search)
        .autocorrectionDisabled()
        .textInputAutocapitalization(.never)
        .waits(model.looks)
        .padding(.top, 4)
        Filters(model: model).padding(.top, 12)
        what(model)
      }
      .padding(.horizontal, Measure.margin)
      .padding(.top, 64)
      .padding(.bottom, Measure.foot)
      .frame(maxWidth: .infinity, alignment: .leading)
      .coordinateSpace(.named(StoryPlaces.space))
    }
    .scrollPosition($at)
    .scrollIndicators(.hidden)
    .scrollDismissesKeyboard(.immediately)
    .ignoresSafeArea(.container)
    .dissolves()
    .foregroundStyle(paper.ink.color)
    .background(paper.paper.color, ignoresSafeAreaEdges: .all)
    .onScrollGeometryChange(for: CGFloat.self) {
      $0.contentOffset.y + $0.contentInsets.top
    } action: {
      model.scrolled = $1
      model.places.scrolled = $1
    }
    .onAppear {
      desk.storyOf = { model.places.place(of: $0) }
      if model.found == nil {
        isUsed = true
      } else if model.scrolled > 0 {
        at.scrollTo(y: model.scrolled)
      }
    }
    .onChange(of: model.question) {
      at.scrollTo(edge: .top)
      model.ask(desk.journal)
    }
    // (What was found may have changed, or be more now.)
    .onChange(of: desk.journal.book.count) { model.ask(desk.journal, after: .zero) }
    .onChange(of: desk.bar.tops) { isUsed = true }
  }

  @ViewBuilder private func what(_ model: FindModel) -> some View {
    if model.looks, model.found == nil {
      Note("Looking through \(Words.figures(desk.journal.book.count)) stories")
    } else if let found = model.found {
      if found.total == 0 {
        NothingHere(.under, "Nothing printed mentions “\(found.question)”.", wordsFirst: true)
      } else {
        Note(
          found.total == 1
            ? "One story with “\(found.question)”"
            : "\(Words.figures(found.total)) stories with “\(found.question)”")
        LazyVStack(alignment: .leading, spacing: 0) {
          ForEach(Array(model.hits.enumerated()), id: \.element.id) { place, hit in
            HitRow(hit: hit, place: place, places: model.places) {
              isUsed = false
              desk.go(.story(hit.id))
            }
            .onAppear { model.more(desk.journal, at: place) }
          }
        }
      }
    }
  }
}

private struct HitRow: View {
  let hit: Hit
  let place: Int
  let places: StoryPlaces
  let open: () -> Void
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper
  @State private var isThere = Press.isStill

  private var when: String {
    "\(Words.dateUnlessNow(hit.thought.day, desk.today)), \(Byline.words(hit.thought))"
  }
  var body: some View {
    Button(action: open) {
      VStack(alignment: .leading, spacing: 0) {
        paper.line.color.frame(height: 1).padding(.bottom, 12)
        Marked(text: hit.excerpt, spans: hit.marks)
          .font(Face.text(20)).set(1.3)
          .frame(maxWidth: .infinity, alignment: .leading)
          .background { places.reader(of: hit.thought, isLead: false) }
        Text(when)
          .font(Face.ui(13)).foregroundStyle(paper.soft.color)
          .padding(.top, 4).padding(.bottom, 12)
      }
      .contentShape(.rect)
    }
    .buttonStyle(PressedPaper())
    .offset(y: isThere ? 0 : 12)
    .opacity(isThere ? 1 : 0)
    .onAppear {
      guard !isThere else { return }
      if place >= 9 {
        isThere = true
        return
      }
      withAnimation(.easeOut(duration: 0.22).delay(Double(place) * 0.028)) { isThere = true }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("\(hit.excerpt). \(when)")
    .accessibilityAddTraits(.isButton)
  }
}

extension Words {
  /// "Thursday, 31 December", with its year when it is another one.
  static func dateUnlessNow(_ day: Day, _ today: Day) -> String {
    day.year == today.year ? date(day) : dateWithYear(day)
  }
}

/// Keys that write a filter into the field, for whoever does not know the words.
private struct Filters: View {
  let model: FindModel
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper

  private struct Filter: Identifiable {
    let name: String
    let writes: String
    var id: String { writes }
  }
  private var all: [Filter] {
    var all: [Filter] = []
    if let month = desk.pages.papers.month ?? desk.journal.book.months.first {
      let name = Words.months[month.month - 1]
      all.append(Filter(name: "in \(name)", writes: "in:\(name.lowercased())"))
    }
    if let place = desk.journal.book.places.first {
      let name = String(place.name.prefix { $0 != "," })
      // (A place of several words goes into quotation marks, as the language of the field has it.)
      let small = name.lowercased()
      all.append(
        Filter(
          name: Words.at(name), writes: small.contains(" ") ? "at:\"\(small)\"" : "at:\(small)"))
    }
    return all + [
      Filter(name: "at night", writes: "is:night"), Filter(name: "a phrase", writes: "\""),
      Filter(name: "with a drawing", writes: "has:sketch"),
    ]
  }

  var body: some View {
    GlassEffectContainer(spacing: 4) {
      Flow(gap: 8) {
        ForEach(all) { filter in
          let isOn = filter.writes != "\"" && model.question.contains(filter.writes)
          Button {
            Haptics.shared.play(.tick)
            model.turn(filter.writes)
          } label: {
            Text(filter.name).font(Face.ui(14))
              .foregroundStyle((isOn ? paper.on : paper.ink).color)
              .padding(.horizontal, 15)
              .frame(minHeight: 36)
              .glassy(isOn ? paper.spot.color : nil, in: .capsule)
              .padding(.vertical, 4)
              .contentShape(.rect)
          }
          .buttonStyle(Gives())
          .accessibilityAddTraits(isOn ? .isSelected : [])
        }
      }
    }
  }
}

/// Settings belongs to Papers, and its key is at the same place here.
struct FindKeys: View {
  @Environment(Desk.self) private var desk
  var body: some View { if desk.keyboard == 0 { PapersKeys() } }
}
