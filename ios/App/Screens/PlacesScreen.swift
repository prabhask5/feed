import Core
import SwiftUI

/// The owner's own names for where thoughts were written.
struct PlacesScreen: View {
  @Environment(Desk.self) private var desk
  @State private var naming: String?
  @State private var name = ""
  @FocusState private var isUsed: Bool

  var body: some View {
    let places = desk.journal.book.places
    Page(printed: true) {
      Title("Places")
      Says(
        places.isEmpty
          ? "Call one Home, and everything written there says so."
          : "Call one Home, and everything written there says so. A thought written near a place of yours gets its name by itself."
      )
      Plate {
        RowSwitch(
          "Closer names",
          "Your server asks OpenStreetMap for the neighbourhood, with the place rounded to a hundred metres or so.",
          isOn: desk.journal.preferences.closerNames
        ) { desk.journal.set(.closerNames($0)) }
      }
      if places.isEmpty {
        Note("None so far. Switch on “Say where I am”, and they come by themselves.")
      } else {
        Plate {
          ForEach(places) { place in
            if naming == place.id {
              field(place).transition(.opacity)
            } else {
              row(place).transition(.opacity)
            }
          }
        }
      }
    }
    .onDisappear { keep() }
    #if STEPS
      .onAppear {
        guard desk.shows == "renaming", let first = desk.journal.book.places.first else { return }
        (naming, name, isUsed) = (first.id, first.name, true)
      }
    #endif
  }

  private func row(_ place: Core.Place) -> some View {
    Row(
      place.name, "\(Words.figures(place.thoughts)) \(place.thoughts == 1 ? "thought" : "thoughts")"
    ) {
      Key("Rename", .small) {
        keep()
        name = place.name
        withAnimation(Springs.glide) { naming = place.id }
        isUsed = true
      }
      .accessibilityLabel("Rename \(place.name)")
    }
  }

  private func field(_ place: Core.Place) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      GlassField("A name for \(place.name)", text: $name, inUse: isUsed)
        .focused($isUsed)
        .submitLabel(.done)
        .onSubmit { keep() }
      Flow(gap: 8) {
        Key("Keep", .small) { keep() }
        if place.isKnown {
          Key("Forget where it is", .small) {
            desk.ask(
              "Forget where \(place.name) is?",
              "Its name stays. A new thought written there no longer gets it by itself.",
              verb: "Forget it"
            ) {
              desk.journal.forget(place.id)
              withAnimation(Springs.glide) { naming = nil }
              desk.say("Forgotten.")
            }
          }
        }
      }
    }
    .padding(.vertical, 12)
  }

  private func keep() {
    guard let id = naming else { return }
    let new = String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(120))
    withAnimation(Springs.glide) { naming = nil }
    isUsed = false
    if !new.isEmpty, new != desk.journal.book.places.first(where: { $0.id == id })?.name {
      desk.journal.rename(id, new)
    }
  }
}
