import AppIntents
import Core
import Standards
import SwiftUI
import WidgetKit

@main
struct Widgets: WidgetBundle {
  init() { Face.register() }
  var body: some Widget {
    WriteWidget()
    TodayWidget()
    YearAgoWidget()
    YearWidget()
    LockWrite()
    LockToday()
    WriteControl()
    SayControl()
    PapersLive()
    KeptLive()
  }
}

// MARK: What they show

nonisolated struct Edition: TimelineEntry {
  let date: Date
  /// What the app wrote down last. Nil before it ever did.
  let outside: Outside?
  var day: Day { Day.today(date) }
}

/// New with each thought, when the app says so, and at midnight.
nonisolated struct Printer: TimelineProvider {
  private func now(_ date: Date = Date()) -> Edition {
    Edition(date: date, outside: Standards.shared.value(Outside.self, for: Outside.key))
  }
  func placeholder(in context: Context) -> Edition { Edition(date: Date(), outside: nil) }
  func getSnapshot(in context: Context, completion: @escaping (Edition) -> Void) {
    completion(now())
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<Edition>) -> Void) {
    let calendar = Calendar.current
    let midnight =
      calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: Date()))
      ?? Date().addingTimeInterval(86400)
    completion(
      Timeline(entries: [now(), now(midnight)], policy: .after(midnight.addingTimeInterval(3600))))
  }
}

/// A sheet of the day's paper. On a tinted or a clear Home Screen the paper falls away, and the ink stays.
private struct OnPaper<Content: View>: View {
  let weekday: Int
  @ViewBuilder let content: (Paper) -> Content
  @Environment(\.colorScheme) private var scheme
  @Environment(\.widgetRenderingMode) private var mode
  var body: some View {
    let paper = Paper(weekday: weekday, night: scheme == .dark || mode != .fullColor)
    content(paper)
      .foregroundStyle(paper.ink.color)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .containerBackground(paper.paper.color, for: .widget)
      .environment(\.paper, paper)
  }
}

private struct Rule: View {
  @Environment(\.paper) private var paper
  var body: some View {
    VStack(spacing: 3) {
      paper.ink.color.frame(height: 3)
      paper.ink.color.frame(height: 1)
    }
    .accessibilityHidden(true)
  }
}

private struct PenKey: View {
  @Environment(\.paper) private var paper
  var body: some View {
    Button(intent: WriteIntent()) {
      Glyph(.pen, 20).foregroundStyle(paper.on.color).frame(width: 40, height: 40)
        .background(paper.spot.color, in: .circle)
    }
    .buttonStyle(.plain)
    .widgetAccentable()
    .accessibilityLabel("Write")
  }
}

// MARK: On the Home Screen

struct WriteWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "write", provider: Printer()) { edition in
      OnPaper(weekday: edition.day.weekday) { paper in
        VStack(alignment: .leading, spacing: 8) {
          Text(Words.date(edition.day)).font(Face.ui(12)).lineLimit(1).minimumScaleFactor(0.7)
          Rule()
          Text("What’s the news?").font(Face.head(24)).lineLimit(2).minimumScaleFactor(0.8)
            .opacity(0.5)
          Spacer(minLength: 0)
          Glyph(.pen, 20).foregroundStyle(paper.on.color).frame(width: 40, height: 40)
            .background(paper.spot.color, in: .circle)
            .frame(maxWidth: .infinity, alignment: .trailing)
            .widgetAccentable()
        }
      }
      .widgetURL(Doorway.write)
    }
    .configurationDisplayName("Write")
    .description("Press it, and the cursor is there.")
    .supportedFamilies([.systemSmall])
  }
}

struct TodayWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "today", provider: Printer()) { TodayFace(edition: $0) }
      .configurationDisplayName("Today’s front page")
      .description("Printed anew with every thought, from whichever device.")
      .supportedFamilies([.systemSmall, .systemMedium])
      .contentMarginsDisabled()
  }
}

private struct TodayFace: View {
  let edition: Edition
  @Environment(\.widgetFamily) private var family
  @Environment(\.widgetRenderingMode) private var mode
  @Environment(\.widgetContentMargins) private var margins

  var body: some View {
    let count = edition.outside?.count(on: edition.day) ?? 0
    let lead = edition.outside?.lead(on: edition.day)
    OnPaper(weekday: edition.day.weekday) { paper in
      HStack(spacing: 0) {
        VStack(alignment: .leading, spacing: 7) {
          Text("Today, \(Words.thoughts(count).lowercased())").font(Face.ui(12)).lineLimit(1)
            .minimumScaleFactor(0.7)
          Rule()
          if let lead, !lead.words.isEmpty {
            Text(lead.words).font(Face.head(21)).lineLimit(4).minimumScaleFactor(0.75)
              .privacySensitive()
          } else if edition.outside?.isLocked == true, count > 0 {
            Text("Locked.").font(Face.head(21))
          } else {
            Text("Nothing happened today. Yet.").font(Face.head(21)).lineLimit(3)
              .minimumScaleFactor(0.75)
          }
          Spacer(minLength: 0)
          if let lead {
            Text(
              [Words.clock(lead.minutes), lead.place.map(Words.at)].compactMap { $0 }.joined(
                separator: ", ")
            )
            .font(Face.ui(12)).foregroundStyle(paper.soft.color).lineLimit(1)
          }
        }
        .padding(margins)
        if family == .systemMedium {
          PrintedPicture(
            scene: lead?.scene
              ?? Core.Scene(
                day: edition.day,
                minutes: Calendar.current.component(.hour, from: edition.date) * 60,
                place: nil, weather: nil), paper: paper, inkAlone: mode != .fullColor
          )
          .frame(width: 150)
          .overlay(alignment: .bottomTrailing) { PenKey().padding(12) }
          .widgetAccentable()
        }
      }
    }
    .widgetURL(Doorway.today)
  }
}

struct YearAgoWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "year-ago", provider: Printer()) { YearAgoFace(edition: $0) }
      .configurationDisplayName("One year ago")
      .description("The paper of this day, in that day’s colour.")
      .supportedFamilies([.systemLarge])
  }
}

private struct YearAgoFace: View {
  let edition: Edition
  @Environment(\.widgetRenderingMode) private var mode
  var body: some View {
    let story = edition.outside?.yearAgo[edition.day]
    OnPaper(weekday: (story?.day ?? edition.day).weekday) { paper in
      VStack(alignment: .leading, spacing: 8) {
        Text("Feed").font(Face.name(58)).frame(maxWidth: .infinity).frame(height: 52)
        Rule()
        if let story {
          HStack {
            Text(Words.dateWithYear(story.day))
            Spacer(minLength: 6)
            Text("One year ago")
          }
          .font(Face.ui(12)).lineLimit(1).minimumScaleFactor(0.7)
          PrintedPicture(scene: story.scene, paper: paper, inkAlone: mode != .fullColor)
            .frame(height: 120).widgetAccentable()
          Text(story.words.isEmpty ? "Locked." : story.words).font(Face.head(27)).lineLimit(3)
            .minimumScaleFactor(0.7).privacySensitive()
          Spacer(minLength: 0)
          Text(
            [Words.clock(story.minutes), story.place.map(Words.at)].compactMap { $0 }.joined(
              separator: ", ")
          )
          .font(Face.ui(12)).foregroundStyle(paper.soft.color)
        } else {
          Spacer(minLength: 0)
          Text("Nothing was written yet, a year ago.").font(Face.head(27))
          Spacer(minLength: 0)
        }
      }
    }
    .widgetURL(story.map { Doorway.paper($0.day.text) } ?? Doorway.today)
  }
}

struct YearWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "year", provider: Printer()) { edition in
      let squares = edition.outside?.squares(on: edition.day) ?? []
      OnPaper(weekday: edition.day.weekday) { paper in
        VStack(alignment: .leading, spacing: 7) {
          Text("Your year").font(Face.ui(12))
          Canvas { at, size in
            let side = min(size.width / 21, size.height / 18)
            for day in 0..<366 {
              let place = CGRect(
                x: Double(day % 21) * side + 0.5, y: Double(day / 21) * side + 0.5, width: side - 1,
                height: side - 1)
              if day == squares.count - 1 {
                at.fill(Path(place), with: .color(paper.spot.color))
              } else if day < squares.count {
                at.fill(
                  Path(place), with: .color(squares[day] ? paper.square.color : paper.quiet.color))
              } else {
                at.stroke(
                  Path(place.insetBy(dx: 0.25, dy: 0.25)), with: .color(paper.line.color),
                  lineWidth: 0.5)
              }
            }
          }
          .widgetAccentable()
          .accessibilityHidden(true)
          Text("\(Words.figures(edition.outside?.written ?? 0)) days written").font(Face.ui(12))
            .foregroundStyle(paper.soft.color).lineLimit(1).minimumScaleFactor(0.7)
        }
      }
      .widgetURL(Doorway.back)
    }
    .configurationDisplayName("The crossword")
    .description("Your year, a square for each day.")
    .supportedFamilies([.systemSmall])
  }
}

// MARK: On the Lock Screen

struct LockWrite: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "lock-write", provider: Printer()) { _ in
      ZStack {
        AccessoryWidgetBackground()
        Glyph(.pen, 26)
      }
      .containerBackground(.clear, for: .widget)
      .widgetURL(Doorway.write)
      .accessibilityLabel("Write")
    }
    .configurationDisplayName("Write")
    .description("Press it, and the cursor is there.")
    .supportedFamilies([.accessoryCircular])
  }
}

struct LockToday: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "lock-today", provider: Printer()) { LockFace(edition: $0) }
      .configurationDisplayName("Today")
      .description("How many thoughts, and the newest.")
      .supportedFamilies([.accessoryCircular, .accessoryInline, .accessoryRectangular])
  }
}

private struct LockFace: View {
  let edition: Edition
  @Environment(\.widgetFamily) private var family
  var body: some View {
    let count = edition.outside?.count(on: edition.day) ?? 0
    let lead = edition.outside?.lead(on: edition.day)
    Group {
      switch family {
      case .accessoryInline:
        Text("\(Words.thoughts(count)), \(Words.moon(edition.day).lowercased())")
      case .accessoryRectangular:
        VStack(alignment: .leading, spacing: 2) {
          Text(
            lead.map { $0.words.isEmpty ? Words.thoughts(count) : $0.words }
              ?? "Nothing happened today. Yet."
          )
          .font(.custom(Face.head, size: 16)).lineLimit(2).widgetAccentable().privacySensitive()
          if let lead { Text(Words.clock(lead.minutes)).font(Face.ui(12)) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      default:
        ZStack {
          AccessoryWidgetBackground()
          VStack(spacing: -2) {
            Text(Words.figures(count)).font(.custom(Face.head, size: 24)).widgetAccentable()
            Text("today").font(.custom(Face.semibold, size: 10))
          }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Today, \(Words.thoughts(count).lowercased())")
      }
    }
    .containerBackground(.clear, for: .widget)
    .widgetURL(Doorway.today)
  }
}

// MARK: Controls

struct WriteControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "control-write") {
      ControlWidgetButton(action: WriteIntent()) {
        Label("Write", systemImage: "square.and.pencil")
      }
    }
    .displayName("Write")
    .description("A blank page, with the cursor in it.")
  }
}

struct SayControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "control-say") {
      ControlWidgetButton(action: SayIntent()) { Label("Say a thought", systemImage: "mic") }
    }
    .displayName("Say a thought")
    .description("It listens, and prints what you say.")
  }
}
