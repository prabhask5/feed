import ActivityKit
import Core
import SwiftUI
import WidgetKit

/// The first papers come in: on the Lock Screen and in the Dynamic Island while the app is left.
struct PapersLive: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: PapersActivity.self) { it in
      PapersCard(state: it.state, weekday: it.attributes.weekday)
    } dynamicIsland: { it in
      let light = Paper(weekday: it.attributes.weekday, night: true).spot.color
      let state = it.state
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Label {
            Text(state.isDone ? "All of them are here" : "Bringing your papers in").font(
              Face.ui(15)
            )
            .lineLimit(2)
          } icon: {
            Glyph(.paper, 24)
          }
          .foregroundStyle(light)
        }
        DynamicIslandExpandedRegion(.trailing) {
          Text(Words.figures(state.here)).font(Face.head(27)).foregroundStyle(light)
            .contentTransition(.numericText(value: Double(state.here)))
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(spacing: 6) {
            Meter(share: share(state), ink: light)
            HStack {
              Text(state.month.map { "Printing \($0)" } ?? "")
              Spacer()
              if let of = state.of { Text("of \(Words.figures(of))") }
            }
            .font(Face.ui(13, .medium)).foregroundStyle(.white.opacity(0.8))
          }
        }
      } compactLeading: {
        Glyph(.paper, 19).foregroundStyle(light)
      } compactTrailing: {
        Text(Words.figures(state.here)).font(Face.ui(14)).foregroundStyle(light)
          .contentTransition(.numericText(value: Double(state.here)))
      } minimal: {
        Glyph(.paper, 19).foregroundStyle(light)
      }
      .widgetURL(Doorway.today)
    }
  }
}

private func share(_ state: PapersActivity.ContentState) -> Double {
  guard !state.isDone, let of = state.of, of > 0 else { return state.isDone ? 1 : 0 }
  return min(1, Double(state.here) / Double(of))
}

private struct Meter: View {
  let share: Double
  let ink: Color
  var body: some View {
    GeometryReader { room in
      ink.opacity(0.22)
      ink.frame(width: room.size.width * share)
    }
    .frame(height: 4)
    .accessibilityHidden(true)
  }
}

private struct PapersCard: View {
  let state: PapersActivity.ContentState
  let weekday: Int
  @Environment(\.colorScheme) private var scheme
  var body: some View {
    let paper = Paper(weekday: weekday, night: scheme == .dark)
    VStack(alignment: .leading, spacing: 8) {
      HStack(alignment: .firstTextBaseline) {
        Text(
          state.isDone
            ? "All \(Words.figures(state.here)) are here" : "Bringing your papers in"
        ).font(Face.ui(16, .bold))
        Spacer()
        if !state.isDone { Text(Words.figures(state.here)).font(Face.head(27)) }
      }
      Meter(share: share(state), ink: paper.spot.color)
      if !state.isDone {
        HStack {
          Text(state.month.map { "Printing \($0)" } ?? "")
          Spacer()
          if let of = state.of { Text("of \(Words.figures(of))") }
        }
        .font(Face.ui(13, .medium)).foregroundStyle(paper.soft.color)
      }
    }
    .padding(16)
    .foregroundStyle(paper.ink.color)
    .activityBackgroundTint(paper.paper.color)
    .activitySystemActionForegroundColor(paper.ink.color)
  }
}

/// Thoughts that wait for a signal or for the server: there only while something waits.
struct KeptLive: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: KeptActivity.self) { it in
      KeptCard(state: it.state, weekday: it.attributes.weekday)
    } dynamicIsland: { it in
      let light = Paper(weekday: it.attributes.weekday, night: true).spot.color
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Text(said(it.state.count)).font(Face.ui(15)).foregroundStyle(light)
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(alignment: .leading, spacing: 10) {
            if let words = it.state.words {
              Text(words).font(Face.text(17)).lineLimit(2).privacySensitive()
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            HStack(spacing: 10) {
              Link(destination: Doorway.write) { key("Write", light) }
              Link(destination: Doorway.today) { key("Open", light) }
            }
          }
        }
      } compactLeading: {
        Dots().fill(light).frame(width: 24, height: 12)
      } compactTrailing: {
        Text("\(it.state.count) kept").font(Face.ui(14)).foregroundStyle(light)
      } minimal: {
        Dots().fill(light).frame(width: 22, height: 11)
      }
      .widgetURL(Doorway.today)
    }
  }
  private func key(_ word: String, _ light: Color) -> some View {
    Text(word).font(Face.ui(15, .bold)).foregroundStyle(light)
      .frame(maxWidth: .infinity, minHeight: 40).background(light.opacity(0.2), in: .capsule)
  }
}

private func said(_ count: Int) -> String {
  count == 1 ? "One thought is kept" : "\(Words.number(count)) thoughts are kept"
}

/// The wire without signal: dots over a line.
private nonisolated struct Dots: Shape {
  func path(in rect: CGRect) -> Path {
    let u = rect.width / 20
    var path = Path()
    for x in [2.0, 10, 18] {
      path.addEllipse(
        in: CGRect(
          x: rect.minX + (x - 1.8) * u, y: rect.minY + 1.2 * u, width: 3.6 * u, height: 3.6 * u))
    }
    path.addRect(CGRect(x: rect.minX, y: rect.minY + 8 * u, width: rect.width, height: u))
    return path
  }
}

private struct KeptCard: View {
  let state: KeptActivity.ContentState
  let weekday: Int
  @Environment(\.colorScheme) private var scheme
  var body: some View {
    let paper = Paper(weekday: weekday, night: scheme == .dark)
    VStack(alignment: .leading, spacing: 8) {
      HStack(alignment: .firstTextBaseline) {
        Text(said(state.count)).font(Face.ui(16, .bold))
        Spacer()
        Text(state.hasSignal ? "No answer" : "No signal").font(Face.ui(13))
          .foregroundStyle(paper.soft.color)
      }
      HStack(spacing: 4) {
        ForEach(0..<40, id: \.self) { _ in Circle().frame(height: 3.6) }
      }
      .frame(height: 4).clipped()
      .accessibilityHidden(true)
      if let words = state.words {
        Text(words).font(Face.text(18)).lineLimit(2).privacySensitive()
      }
    }
    .padding(16)
    .foregroundStyle(paper.ink.color)
    .activityBackgroundTint(paper.paper.color)
    .activitySystemActionForegroundColor(paper.ink.color)
  }
}
