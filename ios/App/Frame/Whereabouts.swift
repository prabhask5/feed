import Core
import CoreLocation
import Observation

/// Where this iPhone is, for the name of a thought's place. Off until the owner presses the switch: that is the one
/// moment iOS asks. Core makes a name of it, on the phone.
@MainActor @Observable final class Whereabouts: NSObject {
  /// Switched on here, whatever other devices have.
  private(set) var isOn: Bool
  /// iOS says no: only its own Settings can change that.
  private(set) var isRefused = false
  /// It was found: latitude, longitude, and within how many metres.
  @ObservationIgnored var found: @MainActor (Double, Double, Double) -> Void = { _, _, _ in }

  @ObservationIgnored private let manager: CLLocationManager?
  @ObservationIgnored private let kept: UserDefaults?
  private static let key = "place.here"

  init(in kept: UserDefaults? = .standard, manager: CLLocationManager? = CLLocationManager()) {
    self.kept = kept
    self.manager = manager
    isOn = kept?.bool(forKey: Self.key) ?? false
    super.init()
    manager?.delegate = self
    manager?.desiredAccuracy = kCLLocationAccuracyHundredMeters
    reads()
  }

  /// For steps and tests.
  init(isOn: Bool, isRefused: Bool = false) {
    kept = nil
    manager = nil
    self.isOn = isOn
    super.init()
    self.isRefused = isRefused
  }

  /// The switch is pressed.
  func ask() {
    isOn = true
    kept?.set(true, forKey: Self.key)
    guard let manager else { return }
    if manager.authorizationStatus == .notDetermined { manager.requestWhenInUseAuthorization() }
    look()
  }
  func forget() {
    isOn = false
    kept?.set(false, forKey: Self.key)
    manager?.stopUpdatingLocation()
  }

  /// As a blank page comes: by the time the thought is printed it is usually known.
  func look() {
    guard isOn, let manager, !isRefused, manager.authorizationStatus != .notDetermined else {
      return
    }
    manager.requestLocation()
  }

  private func reads() {
    guard let manager else { return }
    isRefused = [.denied, .restricted].contains(manager.authorizationStatus)
  }
}

extension Whereabouts: @preconcurrency CLLocationManagerDelegate {
  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    reads()
    look()
  }
  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard let last = locations.last, (0..<2000).contains(last.horizontalAccuracy) else { return }
    found(last.coordinate.latitude, last.coordinate.longitude, last.horizontalAccuracy)
  }
  func locationManager(_ manager: CLLocationManager, didFailWithError error: any Error) {}
}
