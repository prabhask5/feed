import Core
import SwiftUI
import Wire

/// The bar at the foot and Write beside it, of one piece of glass. It draws together to the place where one is when
/// one scrolls down, and goes when the keyboard comes.
struct FootBar: View {
  let desk: Desk
  @Environment(\.paper) private var paper
  @Environment(\.dynamicTypeSize) private var size
  @Namespace private var glass

  var body: some View {
    let small = desk.bar.isSmall
    GlassEffectContainer(spacing: 12) {
      HStack(spacing: 0) {
        HStack(spacing: 0) {
          ForEach(Tab.allCases) { tab in
            if !small || tab == (desk.place.tab ?? .today) { key(tab, small: small) }
          }
        }
        .padding(4)
        .frame(height: 62)
        .frame(maxWidth: small ? 62 : 302)
        .glassEffect(.regular.interactive(), in: .capsule)
        .glassEffectID("bar", in: glass)
        Spacer(minLength: 6)
        RoundKey(.pen, "Write", size: 62, tinted: true) { desk.go(.write) }
          .accessibilityIdentifier("write")
      }
    }
    .padding(.horizontal, Measure.glass)
    .padding(.bottom, 25)
    .frame(maxHeight: .infinity, alignment: .bottom)
    .ignoresSafeArea()
    .offset(y: desk.barIsDown ? 130 : 0)
    .opacity(desk.barIsDown ? 0 : 1)
    .allowsHitTesting(!desk.barIsDown)
    .accessibilityHidden(desk.barIsDown)
    .animation(Press.isStill ? nil : .spring(response: 0.42, dampingFraction: 0.75), value: small)
    .animation(Press.isStill ? nil : .smooth(duration: 0.42), value: desk.barIsDown)
    .animation(
      Press.isStill ? nil : .spring(response: 0.46, dampingFraction: 0.72), value: desk.place.tab)
  }

  private func key(_ tab: Tab, small: Bool) -> some View {
    let on = desk.place.tab == tab
    return Button {
      if small { return desk.bar.open() }
      Haptics.shared.play(.tick)
      go(tab)
    } label: {
      VStack(spacing: 1) {
        Glyph(tab.sign, size.isAccessibilitySize ? 26 : 22)
        if !small, !size.isAccessibilitySize {
          Text(tab.name).font(.custom(Face.semibold, fixedSize: 11)).lineLimit(1)
        }
      }
      .foregroundStyle((on ? paper.spot : paper.ink).color)
      .frame(maxWidth: .infinity).frame(height: 54)
      .background {
        if on {
          Capsule().fill(paper.ink.color.opacity(0.13))
            .matchedGeometryEffect(id: "mark", in: glass)
        }
      }
      .contentShape(.capsule)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(tab.name)
    .accessibilityAddTraits(on ? .isSelected : [])
    .accessibilityShowsLargeContentViewer { Text(tab.name) }
    .accessibilityIdentifier("tab-\(tab)")
  }

  private func go(_ tab: Tab) {
    switch tab {
    case .today: desk.go(.paper(desk.today))
    case .papers:
      // (the field stays where it is: no paper moves)
      if desk.place == .find { desk.show(.papers) } else { desk.go(.papers) }
    case .back: desk.go(.back(desk.today.year))
    }
  }
}

/// What one did: a capsule of glass over the bar, or over the keyboard. With Undo a line runs out under it.
struct DoneCapsule: View {
  let messages: Messages
  let keyboard: CGFloat
  @Environment(\.paper) private var paper
  @State private var pulled: CGFloat = 0

  var body: some View {
    VStack {
      Spacer(minLength: 0)
      if let message = messages.shown {
        capsule(message)
          .id(message.text)
          .offset(y: max(0, pulled))
          .gesture(
            DragGesture(minimumDistance: 6)
              .onChanged { pulled = $0.translation.height }
              .onEnded {
                if $0.translation.height > 18 { messages.putAway() }
                pulled = 0
              }
          )
          .transition(.scale(scale: 0.7).combined(with: .offset(y: 46)).combined(with: .opacity))
      }
    }
    .padding(.horizontal, Measure.glass)
    .padding(.bottom, keyboard > 0 ? keyboard + 74 : 99)
    .ignoresSafeArea()
    .animation(
      Press.isStill ? nil : .spring(response: 0.36, dampingFraction: 0.66),
      value: messages.shown?.text
    )
    .onChange(of: messages.shown?.text) {
      if let shown = messages.shown { AccessibilityNotification.Announcement(shown.text).post() }
    }
  }

  private func capsule(_ message: Messages.Message) -> some View {
    HStack(spacing: 8) {
      VStack(alignment: .leading, spacing: 0) {
        Text(message.text).font(Face.ui(15.5, .bold)).accessibilityIdentifier("said")
        if let about = message.about { Text(about).font(Face.ui(13.5, .medium)).opacity(0.8) }
      }
      .fixedSize(horizontal: false, vertical: true)
      .frame(maxWidth: .infinity, alignment: .leading)
      if let button = message.button {
        Button(button.label) { messages.pressButton() }
          .font(Face.ui(15, .bold))
          .padding(.horizontal, 17).frame(minHeight: 44)
          .background(paper.ink.color.opacity(0.15), in: .capsule)
          .waits(messages.isWorking)
          .buttonStyle(Gives(to: 1.08))
      }
    }
    .foregroundStyle(paper.ink.color)
    .padding(EdgeInsets(top: 5, leading: 20, bottom: 5, trailing: 6))
    .frame(minHeight: 54)
    .overlay(alignment: .bottom) {
      if message.button != nil, let end = messages.goesAt { RunsOut(until: end) }
    }
    .glassEffect(.regular, in: .rect(cornerRadius: 27))
  }
}

/// How long there is left for Undo.
private struct RunsOut: View {
  let until: ContinuousClock.Instant
  @State private var left = 1.0
  @Environment(\.paper) private var paper
  var body: some View {
    Capsule().fill(paper.spot.color).frame(height: 2.5)
      .scaleEffect(x: left, anchor: .leading)
      .padding(.horizontal, 20).padding(.bottom, 3)
      .onAppear {
        guard !Press.isStill else { return }
        let time = max(0, ContinuousClock.now.duration(to: until).seconds)
        left = min(1, time / 6)
        withAnimation(.linear(duration: time)) { left = 0 }
      }
      .accessibilityHidden(true)
  }
}

extension Duration {
  nonisolated var seconds: Double {
    Double(components.seconds) + Double(components.attoseconds) / 1e18
  }
}
