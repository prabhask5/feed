import Core
import SwiftUI
import UIKit

/// Where words are written, and where a whole story is read: the same field for both, so that no letter moves when a
/// correction begins. Each word has the face and the size it will be printed in.
struct ThoughtField: UIViewRepresentable {
  enum Use { case write, story }
  let use: Use
  @Binding var text: String
  let hand: FieldHand
  let paper: Paper
  var isEditable = true
  /// How wide the words may be.
  let width: CGFloat
  /// Above the words, inside the field: they move up under what is there.
  var top: CGFloat = 0
  var onPrint: () -> Void = {}
  @ScaledMetric(relativeTo: .title) private var grown: CGFloat = 1

  init(
    _ use: Use, text: Binding<String>, hand: FieldHand, paper: Paper, isEditable: Bool = true,
    width: CGFloat, top: CGFloat = 0, onPrint: @escaping () -> Void = {}
  ) {
    self.use = use
    _text = text
    self.hand = hand
    self.paper = paper
    self.isEditable = isEditable
    self.width = width
    self.top = top
    self.onPrint = onPrint
  }

  func makeCoordinator() -> FieldHand { hand }
  func makeUIView(context: Context) -> WordsView {
    let view = WordsView(usingTextLayoutManager: true)
    view.backgroundColor = .clear
    view.textContainer.lineFragmentPadding = 0
    view.top = top
    view.textContainerInset = UIEdgeInsets(top: top, left: 0, bottom: 0, right: 0)
    view.contentInsetAdjustmentBehavior = .never
    view.showsVerticalScrollIndicator = false
    view.adjustsFontForContentSizeCategory = false
    view.allowsEditingTextAttributes = false
    view.isScrollEnabled = use == .write
    view.alwaysBounceVertical = use == .write
    view.keyboardDismissMode = .interactive
    view.delegate = hand
    view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
    hand.take(view)
    return view
  }

  func updateUIView(_ view: WordsView, context: Context) {
    hand.changed = { text = $0 }
    view.onPrint = onPrint
    hand.look = .init(use: use, paper: paper, width: width, grown: grown)
    if view.isEditable != isEditable {
      view.isEditable = isEditable
      view.ask()
    }
    view.isSelectable = true
    view.tintColor = UIColor(paper.spot.color)
    view.accessibilityLabel = use == .write ? "Your thought" : isEditable ? "The words" : text
    if hand.text != text { hand.show(text) } else { hand.dress() }
  }

  func sizeThatFits(_ size: ProposedViewSize, uiView: WordsView, context: Context) -> CGSize? {
    guard use == .story else { return nil }
    let wide = size.width ?? width
    return CGSize(
      width: wide,
      height: ceil(
        uiView.sizeThatFits(CGSize(width: wide, height: .greatestFiniteMagnitude)).height))
  }
}

/// The text view itself: Cmd-Return prints, and the keyboard can be asked for before it is on a screen.
final class WordsView: UITextView {
  var onPrint: () -> Void = {}
  var top: CGFloat = 0
  /// Comes up with its keyboard.
  var wants = false { didSet { ask() } }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    ask()
  }
  /// Takes the keyboard, if it was asked for and can be had by now.
  func ask() {
    guard wants, window != nil, isEditable else { return }
    wants = false
    becomeFirstResponder()
  }
  /// A story that is read is its words, and not a field with words in it.
  override var accessibilityValue: String? {
    get { isEditable ? super.accessibilityValue : nil }
    set { super.accessibilityValue = newValue }
  }
  override var keyCommands: [UIKeyCommand]? {
    guard isEditable else { return nil }
    let print = UIKeyCommand(
      title: "Print it", action: #selector(printIt), input: "\r", modifierFlags: .command)
    print.wantsPriorityOverSystemBehavior = true
    return [print]
  }
  @objc private func printIt() { onPrint() }
}

/// Holds the field for the page's model: what is in it, where its words stand, and how they are dressed.
@MainActor final class FieldHand: NSObject, UITextViewDelegate {
  struct Look: Equatable {
    var use: ThoughtField.Use
    var paper: Paper
    var width: CGFloat
    var grown: CGFloat
  }
  /// Between a headline and its story a line begins that is not in the text: here is what is.
  private static let gap = NSAttributedString.Key("feed.gap")

  private(set) weak var view: WordsView?
  var look: Look? { didSet { if look != oldValue { dressed = nil } } }
  var changed: (String) -> Void = { _ in }
  private var size: CGFloat = 0
  private var dressed: Int?
  private var wanted = false

  func take(_ view: WordsView) {
    self.view = view
    dressed = nil
    size = 0
    if wanted { begin() }
  }

  func cursor(isSeen: Bool) {
    view?.tintColor = isSeen ? look.map { UIColor($0.paper.spot.color) } : .clear
  }

  // MARK: What is in it

  var text: String {
    guard let words = view?.textStorage else { return "" }
    var out = ""
    words.enumerateAttribute(Self.gap, in: NSRange(location: 0, length: words.length)) {
      gap, range, _ in
      let part = words.attributedSubstring(from: range).string
      // (Typed in beside it, a letter can have got the mark of the gap, too.)
      out += (gap as? String).map { part.replacing("\n", with: $0, maxReplacements: 1) } ?? part
    }
    return out
  }

  func show(_ text: String) {
    guard let view else { return }
    let words = NSMutableAttributedString(string: text)
    if look?.use == .story {
      let (head, story) = Core.Headline.split(text)
      if !head.isEmpty, !story.isEmpty,
        let at = text.range(
          of: story,
          range: text.index(
            text.startIndex, offsetBy: head.count)..<text.endIndex)
      {
        let from = text.index(text.startIndex, offsetBy: head.count)
        words.replaceCharacters(
          in: NSRange(from..<at.lowerBound, in: text),
          with: NSAttributedString(
            string: "\n", attributes: [Self.gap: String(text[from..<at.lowerBound])]))
      }
    }
    view.textStorage.setAttributedString(words)
    dressed = nil
    dress()
  }

  /// Empties it for the next thought, in this very frame.
  func empty() {
    view?.textStorage.setAttributedString(NSAttributedString())
    view?.contentOffset = .zero
    size = 0
    dressed = nil
    dress()
  }

  // MARK: How it looks

  func dress() {
    guard let view, let look else { return }
    let words = view.textStorage
    guard dressed != words.length || dressed == nil else { return }
    dressed = words.length
    let whole = NSRange(location: 0, length: words.length)
    var gap: NSRange?
    words.enumerateAttribute(Self.gap, in: whole) { value, range, stop in
      if value != nil {
        gap = range
        stop.pointee = true
      }
    }
    let ink = UIColor(look.paper.ink.color)
    let isHead =
      look.use == .write || gap != nil || words.length <= 180
      || !Core.Headline.split(words.string).headline.isEmpty
    let letters = gap?.location ?? words.length
    let text = (words.string as NSString).substring(to: letters)
    let head = HeadSize.of(
      text, letters: letters == 0 ? 50 : letters, grown: look.grown, width: look.width)
    let heads = Self.dress(
      UIFont(name: Face.head, size: head), head, look.use == .write ? 1.14 : Headline.leading,
      tracking: head * Headline.tracking, ink)
    let story = UIFontMetrics(forTextStyle: .body).scaledValue(for: gap == nil ? 22 : 19)
    let stories = Self.dress(UIFont(name: Face.text, size: story), story, 1.4, tracking: 0, ink)

    words.beginEditing()
    words.addAttributes(isHead ? heads : stories, range: whole)
    if let gap, gap.upperBound <= words.length {
      let rest = NSRange(location: gap.upperBound, length: words.length - gap.upperBound)
      words.addAttributes(stories, range: rest)
      let first = (words.string as NSString).paragraphRange(
        for: NSRange(location: gap.upperBound, length: 0))
      if let style = stories[.paragraphStyle] as? NSParagraphStyle,
        let lower = style.mutableCopy() as? NSMutableParagraphStyle
      {
        lower.paragraphSpacingBefore = 14
        words.addAttribute(.paragraphStyle, value: lower, range: first)
      }
    }
    words.endEditing()
    // (A text view takes all that a line is lower from its top, and `Text` half of it from either side: a story would be
    // seen twice as it is lifted out of its paper, and the first letter would jump.)
    let first = isHead ? heads : stories
    if let font = first[.font] as? UIFont, let lines = first[.paragraphStyle] as? NSParagraphStyle {
      let inset = view.top + (font.lineHeight - lines.maximumLineHeight) / 2
      if abs(view.textContainerInset.top - inset) > 0.1 { view.textContainerInset.top = inset }
    }
    view.typingAttributes = isHead && gap == nil ? heads : stories
    if look.use == .write { grows(to: head) }
    view.invalidateIntrinsicContentSize()
  }

  private static func dress(
    _ font: UIFont?, _ size: CGFloat, _ leading: CGFloat, tracking: CGFloat, _ ink: UIColor
  ) -> [NSAttributedString.Key: Any] {
    let lines = NSMutableParagraphStyle()
    lines.minimumLineHeight = size * leading
    lines.maximumLineHeight = size * leading
    lines.baseWritingDirection = .natural
    lines.alignment = .natural
    // (As `Text` breaks them, or a headline has other lines on the paper than while it was written.)
    lines.lineBreakStrategy = .standard
    let font = font ?? .systemFont(ofSize: size)
    return [
      .font: font, .kern: tracking, .foregroundColor: ink, .paragraphStyle: lines,
    ]
  }

  /// Words that get another size grow into it out of their upper left corner.
  private func grows(to new: CGFloat) {
    defer { size = new }
    guard let view, size > 0, size != new, view.textStorage.length > 0, !Press.isStill,
      view.contentOffset.y <= 0
    else { return }
    let by = size / new
    let box = view.bounds.size
    let from = CATransform3DTranslate(
      CATransform3DMakeScale(by, by, 1), -box.width / 2 * (1 - by) / by,
      -box.height / 2 * (1 - by) / by, 0)
    let spring = CASpringAnimation(perceptualDuration: 0.26, bounce: 0.3)
    spring.keyPath = "transform"
    spring.fromValue = from
    spring.toValue = CATransform3DIdentity
    spring.duration = spring.settlingDuration
    view.layer.add(spring, forKey: "grows")
  }

  // MARK: The cursor

  /// The keyboard comes, as soon as the field is there.
  func begin(at cursor: Int? = nil) {
    wanted = view == nil
    guard let view else { return }
    if let cursor { self.cursor(at: cursor) }
    view.wants = true
  }
  func end() {
    wanted = false
    view?.wants = false
    view?.resignFirstResponder()
  }
  func cursor(at place: Int?) {
    guard let view else { return }
    let end = view.textStorage.length
    view.selectedRange = NSRange(location: min(place ?? end, end), length: 0)
  }
  var cursor: Int { view?.selectedRange.location ?? 0 }
  /// What is still being put together from several keys is taken as it stands.
  func settle() { view?.unmarkText() }

  /// The end of the last line above this place of the window.
  func end(ofLineAbove y: CGFloat) -> Int {
    guard let view else { return 0 }
    let at = view.convert(CGPoint(x: view.bounds.maxX, y: y), from: nil)
    guard at.y < view.bounds.maxY, let place = view.closestPosition(to: at) else {
      return view.textStorage.length
    }
    return view.offset(from: view.beginningOfDocument, to: place)
  }

  /// Where its words stand in the window.
  var box: CGRect {
    guard let view else { return .zero }
    var words = CGRect(
      x: 0, y: view.textContainerInset.top, width: view.bounds.width,
      height: max(0, view.contentSize.height - view.textContainerInset.top))
    words = words.intersection(view.bounds.inset(by: view.contentInset))
    return view.convert(words.isNull ? view.bounds : words, to: nil)
  }

  func textViewDidChange(_ view: UITextView) {
    dress()
    if Typing.isHeard {
      Sounds.shared.play(.key)
      Haptics.shared.play(.tick)
    }
    changed(text)
  }
}

/// A tick of type under each letter: off until it is switched on, and this phone's alone.
enum Typing {
  static let key = "typing.ticks"
  static var isHeard: Bool { UserDefaults.standard.bool(forKey: key) }
}
