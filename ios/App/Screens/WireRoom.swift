import Core
import SwiftUI
import Wire

// What Connection is made of: dials, columns of time, a tally, the tape, the five checks and the SQL.

struct Dials: View {
  let wire: Ledger
  let now: Date
  let told: Database?
  let isAway: Bool
  @Environment(Desk.self) private var desk
  @Environment(\.dynamicTypeSize) private var size

  private var all: [Dial] {
    let journal = desk.journal
    let waiting = journal.waiting
    return [
      Dial(
        name: "Your Feed",
        says: !journal.hasSignal ? "No signal" : journal.isReached ? "Answers" : "No answer",
        about: wire.usual.map { "in \(Words.figures($0)) ms, usually" } ?? "nothing asked yet",
        isWell: journal.isReached),
      Dial(
        name: "Live updates", says: wire.isLive ? "Listening" : "Not heard",
        about: "\(Words.figures(wire.heard)) heard\(ago(wire.heardAt))", isWell: wire.isLive),
      Dial(
        name: "To send", says: waiting == 0 ? "Nothing" : "\(Words.figures(waiting)) waiting",
        about: "\(Words.figures(wire.taken)) sent\(ago(wire.takenAt))", isWell: waiting == 0),
      Dial(
        name: "Database",
        says: told == nil || isAway
          ? "Not known" : told?.isReachable == true ? "Answers" : "No answer",
        about: told?.milliseconds.map { "in \(Words.figures($0)) ms, from your server" } ?? " ",
        isWell: told?.isReachable == true && !isAway),
    ]
  }
  var body: some View {
    Plate {
      if size.isAccessibilitySize {
        ForEach(all) { $0 }
      } else {
        HStack(alignment: .top, spacing: 22) {
          all[0]
          all[1]
        }
        HStack(alignment: .top, spacing: 22) {
          all[2]
          all[3]
        }
      }
    }
    .padding(.top, 8)
  }
  private func ago(_ date: Date?) -> String {
    date.map { ", \(Words.ago(Moment($0), now: Moment(now)))" } ?? ""
  }
}

struct Dial: View, Identifiable {
  let name: String
  let says: String
  let about: String
  let isWell: Bool
  nonisolated var id: String { name }
  @Environment(\.paper) private var paper
  init(name: String, says: String, about: String, isWell: Bool) {
    self.name = name
    self.says = says
    self.about = about
    self.isWell = isWell
  }
  var body: some View {
    VStack(alignment: .leading, spacing: 1) {
      HStack(spacing: 8) {
        Circle().fill(isWell ? paper.spot.color : .clear).frame(width: 10, height: 10)
          .overlay { Circle().stroke(paper.spot.color, lineWidth: 2) }
        Text(name).font(Face.ui(14, .medium)).foregroundStyle(paper.soft.color)
      }
      Text(says).font(Face.head(24)).lineLimit(1).minimumScaleFactor(0.7)
        .contentTransition(.opacity)
      Text(about).font(Face.ui(14, .medium)).foregroundStyle(paper.soft.color)
        .monospacedDigit()
        .fixedSize(horizontal: false, vertical: true)
    }
    .frame(maxWidth: .infinity, minHeight: 70, alignment: .topLeading)
    .padding(.vertical, 11)
    .accessibilityElement(children: .combine)
  }
}

/// A column for each of the last forty, as high as the root of its time.
struct Times: View {
  let crossings: [Crossing]
  @Environment(\.paper) private var paper
  var body: some View {
    VStack(spacing: 0) {
      HStack(alignment: .bottom, spacing: 3) {
        ForEach(crossings) { one in
          column(one).transition(.scale(scale: 0, anchor: .bottom))
        }
      }
      .frame(maxWidth: .infinity, minHeight: 84, maxHeight: 84, alignment: .bottomLeading)
      .animation(Springs.glide, value: crossings.last?.id)
      paper.ink.color.frame(height: 2)
    }
    .accessibilityElement()
    .accessibilityLabel("How long the last \(crossings.count) requests took")
  }
  private func column(_ one: Crossing) -> some View {
    let high = (Double(one.milliseconds) / 2500).squareRoot()
    let shape = UnevenRoundedRectangle(topLeadingRadius: 2, topTrailingRadius: 2)
    return ZStack {
      if one.isFine {
        shape.fill(paper.ink.color)
      } else {
        shape.strokeBorder(paper.spot.color, lineWidth: 2)
      }
    }
    .frame(maxWidth: 26)
    .frame(height: 84 * (one.isFine ? min(1, max(0.05, high)) : 1))
  }
}

struct Tally: View {
  let wire: Ledger
  @Environment(\.paper) private var paper
  @Environment(\.dynamicTypeSize) private var size
  private struct One: Identifiable {
    let id: String
    let value: String
  }
  var body: some View {
    let all = [
      One(id: "Requests", value: Words.figures(wire.requests)),
      One(id: "Failed", value: Words.figures(wire.failed)),
      One(id: "Sent", value: Self.bytes(wire.sent)),
      One(id: "Received", value: Self.bytes(wire.received)),
    ]
    let column = GridItem(.flexible(), spacing: 10, alignment: .topLeading)
    LazyVGrid(
      columns: Array(repeating: column, count: size.isAccessibilitySize ? 2 : 4),
      alignment: .leading, spacing: 10
    ) {
      ForEach(all) { one in
        VStack(alignment: .leading, spacing: 0) {
          Text(one.id).font(Face.ui(13, .medium)).foregroundStyle(paper.soft.color)
          Text(one.value).font(Face.head(23)).contentTransition(.numericText())
            .animation(Springs.glide, value: one.value)
        }
        .lineLimit(1).minimumScaleFactor(0.6)
        .accessibilityElement(children: .combine)
      }
    }
    .padding(.vertical, 6)
  }

  /// "18 KB", "2.1 MB"
  static func bytes(_ count: Int) -> String {
    switch count {
    case ..<1000: "\(count) B"
    case ..<1_000_000: "\(count / 1000) KB"
    case ..<10_000_000: "\(count / 1_000_000).\(count / 100_000 % 10) MB"
    default: "\(count / 1_000_000) MB"
    }
  }
}

/// The last forty requests on a strip of paper with holes at its sides.
struct Tape: View {
  let crossings: [Crossing]
  @Environment(\.paper) private var paper
  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if crossings.isEmpty { Text("Nothing has gone over the wire yet.").frame(height: 20) }
      ForEach(crossings.reversed()) { one in
        line(one).transition(.move(edge: .top).combined(with: .opacity))
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .font(.system(size: 12.5, weight: .medium, design: .monospaced))
    .padding(.horizontal, 22).padding(.vertical, 6)
    .background { Strip(paper: paper) }
    .clipped()
    .animation(Springs.cover, value: crossings.last?.id)
  }
  private func line(_ one: Crossing) -> some View {
    HStack(spacing: 7) {
      Text(Self.clock(one.at))
      Text(one.path).frame(maxWidth: .infinity, alignment: .leading).truncationMode(.middle)
      Text(one.status)
      Text("\(one.milliseconds) ms")
    }
    .lineLimit(1).frame(height: 20)
    .foregroundStyle((one.isFine ? paper.ink : paper.spot).color)
    .accessibilityElement(children: .combine)
  }
  private struct Strip: View {
    let paper: Paper
    var body: some View {
      Canvas { at, size in
        at.fill(Path(CGRect(origin: .zero, size: size)), with: .color(paper.dent.color))
        var holes = Path()
        for y in stride(from: CGFloat(16), to: size.height, by: 20) {
          for x in [9, size.width - 9] {
            holes.addEllipse(in: CGRect(x: x - 3.4, y: y - 3.4, width: 6.8, height: 6.8))
          }
        }
        at.fill(holes, with: .color(paper.paper.color))
      }
    }
  }

  /// "9:41:07"
  static func clock(_ date: Date) -> String {
    let at = Calendar.current.dateComponents([.hour, .minute, .second], from: date)
    let two = { (number: Int?) in
      let text = String(number ?? 0)
      return text.count < 2 ? "0" + text : text
    }
    return "\(((at.hour ?? 0) + 11) % 12 + 1):\(two(at.minute)):\(two(at.second))"
  }
}

extension Crossing {
  /// What came back, in a word.
  var status: String {
    switch end {
    case .answered(let status): String(status)
    case .none: "none"
    }
  }
  var said: String { end == .none ? "no answer" : "HTTP \(status)" }
}

/// What is tried, each with a stamp when it holds.
struct Checks: View {
  struct Line: Identifiable {
    let id: String
    let name: String
  }
  let lines: [Line]
  let checks: [Check]
  @Environment(\.paper) private var paper

  static let connection = [
    Line(id: "url", name: "It is reached"),
    Line(id: "auth", name: "It takes the publishable key"),
    Line(id: "rest", name: "Its database answers"),
    Line(id: "service", name: "It takes the secret key"),
    Line(id: "live", name: "It tells of changes"),
  ]
  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      ForEach(lines) { line in
        let found = checks.first { $0.id == line.id }
        HStack(spacing: 12) {
          Rectangle().stroke(paper.ink.color, lineWidth: 1.5).frame(width: 22, height: 22)
            .overlay {
              if found?.isFine == true {
                Glyph(.check, 15).foregroundStyle(paper.spot.color)
                  .transition(.scale(scale: 2.6).combined(with: .opacity))
              }
            }
          Text(line.name).font(Face.ui(16))
            .strikethrough(found?.isFine == false, color: paper.spot.color)
            .foregroundStyle((found?.isFine == false ? paper.spot : paper.ink).color)
        }
        .frame(minHeight: 38)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(line.name)
        .accessibilityValue(found.map { $0.isFine ? "Right" : "Not right" } ?? "Not tried")
      }
    }
  }
}

/// The SQL that is to be run by hand, with a key that copies it.
struct Coupon: View {
  let sql: String
  let says: String
  @Environment(Desk.self) private var desk
  @Environment(\.paper) private var paper
  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack {
        Text("Setup SQL").font(Face.ui(17, .bold))
        Spacer()
        Text(Tally.bytes(sql.utf8.count)).font(Face.ui(15, .medium))
          .foregroundStyle(paper.soft.color)
      }
      Text(sql.prefix(260) + "…")
        .font(.system(size: 12.5, weight: .medium, design: .monospaced)).lineLimit(7)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityHidden(true)
      Note(says)
      Key("Copy it", .small, sign: .copy) { desk.copy(sql) }
    }
    .padding(16)
    .overlay {
      RoundedRectangle(cornerRadius: 10)
        .stroke(paper.ink.color, style: StrokeStyle(lineWidth: 1.5, dash: [6, 5]))
    }
  }
}
