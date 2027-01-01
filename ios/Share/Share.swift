import Core
import Standards
import SwiftUI
import UIKit
import Wire

/// "Print in Feed": what was shared is on the page under an empty line, with the cursor in that. Print it, and one is
/// back where one was.
final class Share: UIViewController {
  private let model = SharedWords()

  override func viewDidLoad() {
    super.viewDidLoad()
    Face.register()
    view.backgroundColor = .clear
    let page = UIHostingController(
      rootView: SharePage(model: model) { [weak self] in
        self?.extensionContext?.completeRequest(returningItems: nil)
      })
    page.view.backgroundColor = .clear
    addChild(page)
    page.view.frame = view.bounds
    page.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(page.view)
    page.didMove(toParent: self)
    Task { await read() }
  }

  private func read() async {
    var words: [String] = []
    var link: String?
    for item in (extensionContext?.inputItems ?? []).compactMap({ $0 as? NSExtensionItem }) {
      if let text = item.attributedContentText?.string, !text.isEmpty { words.append(text) }
      for one in item.attachments ?? [] {
        if one.canLoadObject(ofClass: URL.self) {
          if let found = await loaded(URL.self, one), !found.isFileURL {
            link = found.absoluteString
          }
        } else if one.canLoadObject(ofClass: String.self) {
          if let found = await loaded(String.self, one), !words.contains(found) {
            words.append(found)
          }
        }
      }
    }
    model.came(words.joined(separator: "\n"), link: link)
  }
}

private func loaded<It: _ObjectiveCBridgeable & Sendable>(
  _ kind: It.Type, _ from: NSItemProvider
) async -> It? where It._ObjectiveCType: NSItemProviderReading {
  await withCheckedContinuation { goesOn in
    _ = from.loadObject(ofClass: kind) { it, _ in goesOn.resume(returning: it) }
  }
}

@MainActor @Observable final class SharedWords {
  static let most = 20_000
  var text = ""
  private(set) var isCut = false
  private(set) var isRead = false
  let isConnected = Account.kept(in: Standards.shared) != nil
  private var left: Journal.Left?

  func came(_ words: String, link: String?) {
    var all = words.trimmingCharacters(in: .whitespacesAndNewlines)
    if let link, !all.contains(link) {
      all += (all.isEmpty ? "" : "\n") + link.replacing("https://", with: "", maxReplacements: 1)
    }
    let whole = "\n\n" + all
    isCut = whole.count > Self.most
    text = isCut ? String(whole.prefix(Self.most)) : whole
    isRead = true
  }

  /// On the phone for good first. False when there is no room, or nothing on the page.
  func print() -> Bool {
    let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !words.isEmpty else { return false }
    let new = Journal.Left(words)
    guard Tray.put(new) else { return false }
    left = new
    return true
  }
  /// And then sent from here, where that goes: the app takes it in later, and the server takes one thought once.
  func send() async {
    guard let left, let account = Account.kept(in: Standards.shared) else { return }
    let thought: JSON = [
      "id": .text(left.id), "body": .text(left.text), "written_at": .text(left.at.text),
      "tz": .text(left.zone), "source": "app",
    ]
    let op: JSON = ["op_id": .text(UUID7.make()), "kind": "thought.create", "thought": thought]
    let all: JSON = ["ops": .list([op])]
    var limits = Connection.Limits()
    limits.act = .seconds(4)
    let server = Connection(
      address: account.address, token: account.token, transport: Network(), limits: limits)
    guard let body = try? JSONEncoder().encode(all) else { return }
    guard let answer = try? await server.act("POST", "sync/push", body: body),
      let became = JSON(parsing: answer)?["results"]?.list?.first?["status"]?.text,
      became == "applied" || became == "replayed"
    else { return }
    Tray.took(left)
  }
}

struct SharePage: View {
  @Bindable var model: SharedWords
  let done: () -> Void
  @State private var goes = false
  @State private var refused = false
  @State private var place: TextSelection?
  @FocusState private var writes: Bool
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    let paper = Paper(weekday: Day.today().weekday, night: scheme == .dark)
    let isEmpty = model.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    VStack {
      Spacer(minLength: 60)
      VStack(alignment: .leading, spacing: 10) {
        HStack {
          Text("Print in Feed").font(Face.ui(15, .bold))
          Spacer()
          Button(action: done) { Glyph(.close, 18).frame(width: 44, height: 44) }
            .accessibilityLabel("Close")
        }
        VStack(spacing: 4) {
          paper.ink.color.frame(height: 4)
          paper.ink.color.frame(height: 1)
        }
        .accessibilityHidden(true)
        if model.isConnected {
          TextEditor(text: $model.text, selection: $place)
            .font(Face.head(25)).scrollContentBackground(.hidden)
            .tint(paper.spot.color).focused($writes)
            .frame(maxHeight: 260)
            .disabled(!model.isRead)
            .accessibilityIdentifier("shared-words")
          if model.isCut {
            Text("It was cut at 20,000 letters.").font(Face.ui(14, .medium))
              .foregroundStyle(paper.soft.color)
          }
          if refused {
            Text("There is no room left to keep it.").font(Face.ui(14))
              .foregroundStyle(paper.alarm.color)
          }
          HStack {
            Text(Words.clock(Moment.now().wall(in: TimeZone.current.identifier).minutes))
              .font(Face.ui(15, .medium)).foregroundStyle(paper.soft.color)
            Spacer()
            Button(action: print) {
              Text("Print it").font(Face.ui(18, .bold)).foregroundStyle(paper.on.color)
                .frame(width: 148, height: 52)
                .glassEffect(.regular.tint(paper.spot.color).interactive(), in: .capsule)
            }
            .disabled(goes || isEmpty)
            .accessibilityIdentifier("print")
          }
        } else {
          Text("Open Feed once, and tell it where your Feed is.").font(Face.head(25))
        }
      }
      .padding(20)
      .foregroundStyle(paper.ink.color)
      .glassEffect(.regular.tint(paper.paper.color.opacity(0.8)), in: .rect(cornerRadius: 40))
      .padding(.horizontal, 10)
      .scaleEffect(goes ? 0.5 : 1, anchor: .top)
      .offset(y: goes ? -900 : 0)
      Spacer(minLength: 20)
    }
    .onChange(of: model.isRead) {
      place = TextSelection(insertionPoint: model.text.startIndex)
      writes = true
    }
  }

  private func print() {
    guard !goes else { return }
    guard model.print() else {
      refused = true
      UINotificationFeedbackGenerator().notificationOccurred(.error)
      return
    }
    writes = false
    UINotificationFeedbackGenerator().notificationOccurred(.success)
    withAnimation(.easeIn(duration: 0.42)) { goes = true }
    Task {
      async let sent: Void = model.send()
      try? await Task.sleep(for: .milliseconds(450))
      await sent
      done()
    }
  }
}
