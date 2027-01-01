import SwiftUI

/// The squares of a passcode, pressed into the paper. What is filled springs up; they can shake and turn away.
struct Squares: View {
  let filled: Int
  let of: Int
  var shaken = 0
  /// They have turned away, one after another: the page opens out of them.
  var gone = false
  @Environment(\.paper) private var paper

  var body: some View {
    let gap: CGFloat = of > 6 ? 5 : 9
    HStack(spacing: gap) {
      ForEach(0..<of, id: \.self) { at in
        RoundedRectangle(cornerRadius: 12)
          .fill(
            LinearGradient(
              colors: [paper.ink.color.opacity(0.17), paper.ink.color.opacity(0.07)],
              startPoint: .top, endPoint: .bottom)
          )
          .overlay {
            RoundedRectangle(cornerRadius: 12)
              .strokeBorder(.black.opacity(0.22), lineWidth: 1.5)
              .mask(LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .center))
          }
          .overlay {
            Circle().fill(paper.spot.color).frame(width: 18, height: 18)
              .scaleEffect(at < filled ? 1 : 0.001)
              .animation(.spring(response: 0.25, dampingFraction: 0.5), value: filled)
          }
          .frame(maxWidth: 44).frame(height: 50)
          .rotation3DEffect(.degrees(gone ? 90 : 0), axis: (1, 0, 0), perspective: 0.6)
          .opacity(gone ? 0 : 1)
          .animation(.easeIn(duration: 0.16).delay(Double(at) * 0.024), value: gone)
      }
    }
    .padding(.horizontal, 24)
    .shakes(shaken)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("Passcode")
    .accessibilityValue("\(filled) of \(of)")
  }
}

/// Ten keys of glass and two beside the 0.
struct Keypad: View {
  enum Special: Equatable {
    case none
    case word(String)
    case face
  }
  var special = Special.none
  /// On the sheet they are lower.
  var low = false
  var rests = false
  let digit: @MainActor (Int) -> Void
  let other: @MainActor () -> Void
  let delete: @MainActor () -> Void
  @Environment(\.paper) private var paper

  var body: some View {
    GlassEffectContainer(spacing: 4) {
      Grid(horizontalSpacing: low ? 14 : 16, verticalSpacing: low ? 9 : 12) {
        ForEach(0..<3) { row in
          GridRow { ForEach(1..<4) { number(row * 3 + $0) } }
        }
        GridRow {
          switch special {
          case .none: Color.clear.frame(width: 92, height: 1)
          case .word(let word): key(word) { other() }
          case .face:
            button {
              Glyph(.face, 30)
            } action: {
              other()
            }
            .accessibilityLabel("Face ID")
          }
          number(0)
          key("Delete") { delete() }
        }
      }
    }
    .foregroundStyle(paper.ink.color)
    .dynamicTypeSize(...DynamicTypeSize.accessibility1)
  }

  private func number(_ digit: Int) -> some View {
    button {
      Text(String(digit)).font(Face.head(32))
    } action: {
      self.digit(digit)
    }
    .disabled(rests)
    .opacity(rests ? 0.45 : 1)
  }
  private func key(_ word: String, action: @escaping @MainActor () -> Void) -> some View {
    button {
      Text(word).font(Face.ui(16)).minimumScaleFactor(0.7).lineLimit(1)
    } action: {
      action()
    }
  }
  private func button(
    @ViewBuilder label: () -> some View, action: @escaping @MainActor () -> Void
  ) -> some View {
    Button {
      Haptics.shared.play(.tick)
      Sounds.shared.play(.tick)
      action()
    } label: {
      label().frame(width: 92, height: low ? 58 : 72).glassy(in: .capsule)
    }
    .buttonStyle(KeyGives())
  }
}

/// (A digit has its own tick, so the key gives without another.)
private struct KeyGives: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .scaleEffect(configuration.isPressed ? 1.13 : 1)
      .animation(.spring(response: 0.30, dampingFraction: 0.5), value: configuration.isPressed)
  }
}

/// A hardware keyboard types digits, too.
extension View {
  func typesDigits(
    _ digit: @escaping @MainActor (Int) -> Void, delete: @escaping @MainActor () -> Void
  ) -> some View { modifier(TypesDigits(digit: digit, delete: delete)) }
}
private struct TypesDigits: ViewModifier {
  let digit: @MainActor (Int) -> Void
  let delete: @MainActor () -> Void
  @FocusState private var has: Bool
  func body(content: Content) -> some View {
    content
      .focusable()
      .focusEffectDisabled()
      .focused($has)
      .onAppear { has = true }
      .onKeyPress(characters: .decimalDigits) { press in
        guard let number = Int(press.characters) else { return .ignored }
        digit(number)
        return .handled
      }
      .onKeyPress(.delete) {
        delete()
        return .handled
      }
  }
}
