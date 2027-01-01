import Foundation

/// When the sun rose and set on a day at a place, worked out on the phone: the equations of NOAA's solar calculator, good
/// to about a minute away from the poles.
public enum Sun {
  public enum OnDay: Equatable, Sendable {
    case rises(Moment, sets: Moment)
    /// A polar summer, and a polar winter.
    case staysUp, staysDown
  }
  private static let rad = Double.pi / 180

  private static func at(_ moment: Double) -> (declination: Double, equation: Double) {
    let t = (moment / 86_400_000 + 2_440_587.5 - 2_451_545) / 36525
    let meanLongitude = (280.46646 + t * (36000.76983 + t * 0.0003032))
      .truncatingRemainder(dividingBy: 360)
    let meanAnomaly = 357.52911 + t * (35999.05029 - 0.0001537 * t)
    let eccentricity = 0.016708634 - t * (0.000042037 + 0.0000001267 * t)
    let centre1 = sin(meanAnomaly * rad) * (1.914602 - t * (0.004817 + 0.000014 * t))
    let centre2 = sin(2 * meanAnomaly * rad) * (0.019993 - 0.000101 * t)
    let centre = centre1 + centre2 + sin(3 * meanAnomaly * rad) * 0.000289
    let omega = 125.04 - 1934.136 * t
    let apparent = meanLongitude + centre - 0.00569 - 0.00478 * sin(omega * rad)
    let seconds = 21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))
    let obliquity = 23 + (26 + seconds / 60) / 60 + 0.00256 * cos(omega * rad)
    let declination = asin(sin(obliquity * rad) * sin(apparent * rad)) / rad
    let half = tan((obliquity / 2) * rad)
    let y = half * half
    let a = y * sin(2 * meanLongitude * rad)
    let b = 2 * eccentricity * sin(meanAnomaly * rad)
    let c = 4 * eccentricity * y * sin(meanAnomaly * rad) * cos(2 * meanLongitude * rad)
    let d = 0.5 * y * y * sin(4 * meanLongitude * rad)
    let e = 1.25 * eccentricity * eccentricity * sin(2 * meanAnomaly * rad)
    return (declination, (4 / rad) * (a - b + c - d - e))
  }

  public static func on(_ day: Day, latitude: Double, longitude: Double) -> OnDay {
    // The middle of that day where the place is: noon by the sun is within minutes of it.
    let middle = (Double(day.number) + 0.5) * 86_400_000 - longitude / 15 * 3_600_000
    let (declination, equation) = at(middle)
    let cosHour =
      cos(90.833 * rad) / (cos(latitude * rad) * cos(declination * rad))
      - tan(latitude * rad) * tan(declination * rad)
    if cosHour < -1 { return .staysUp }
    if cosHour > 1 { return .staysDown }
    let noon = middle - equation * 60_000
    let half = acos(cosHour) / rad * 4 * 60_000
    return .rises(
      Moment(ms: Int64((noon - half).rounded())), sets: Moment(ms: Int64((noon + half).rounded())))
  }

  /// Written after dark where it was written or, of one that does not say where, at an hour that is dark almost anywhere.
  public static func isNight(_ thought: Thought) -> Bool {
    guard let latitude = thought.latitude, let longitude = thought.longitude else {
      let hour = thought.minutes / 60
      return hour >= 21 || hour < 5
    }
    switch on(thought.day, latitude: latitude, longitude: longitude) {
    case .staysUp: return false
    case .staysDown: return true
    case .rises(let up, let down): return thought.writtenAt < up || thought.writtenAt > down
    }
  }
}
