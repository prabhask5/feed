// The sky over a thought (spec 10), worked out on the device and sent nowhere: when the sun
// rose and set on a day at a place, whether a moment was after dark, and the season there.
// The sun's times follow the NOAA solar calculator's equations, good to about a minute
// away from the poles.

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;

/** The sun on one day at one place. */
export type SunDay =
  /** It rose and set: the moments, in epoch milliseconds. */
  | { kind: "day"; sunrise: number; sunset: number }
  /** It never set (a polar summer) or never rose (a polar winter). */
  | { kind: "up" | "down" };

/** The sun's declination and the equation of time (minutes) at a moment. */
function sun(moment: number): { declination: number; equation: number } {
  // Julian centuries since noon on 1 January 2000.
  const t = (moment / DAY_MS + 2440587.5 - 2451545) / 36525;
  const meanLongitude = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const meanAnomaly = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const eccentricity = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const centre =
    Math.sin(meanAnomaly * RAD) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * meanAnomaly * RAD) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * meanAnomaly * RAD) * 0.000289;
  const omega = 125.04 - 1934.136 * t;
  const apparentLongitude = meanLongitude + centre - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const obliquity =
    23 +
    (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 +
    0.00256 * Math.cos(omega * RAD);
  const declination =
    Math.asin(Math.sin(obliquity * RAD) * Math.sin(apparentLongitude * RAD)) / RAD;
  const y = Math.tan((obliquity / 2) * RAD) ** 2;
  const equation =
    (4 / RAD) *
    (y * Math.sin(2 * meanLongitude * RAD) -
      2 * eccentricity * Math.sin(meanAnomaly * RAD) +
      4 * eccentricity * y * Math.sin(meanAnomaly * RAD) * Math.cos(2 * meanLongitude * RAD) -
      0.5 * y * y * Math.sin(4 * meanLongitude * RAD) -
      1.25 * eccentricity * eccentricity * Math.sin(2 * meanAnomaly * RAD));
  return { declination, equation };
}

/**
 * Sunrise and sunset on a calendar day (`YYYY-MM-DD`, the day as it is at the place) at a
 * place. The sun's upper edge on the horizon, with the usual allowance for the air's bending.
 */
export function sunDay(date: string, lat: number, lng: number): SunDay {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  // The middle of that day where the place is: noon by the sun is within minutes of it.
  const middle = Date.UTC(year, month - 1, day, 12) - (lng / 15) * 3_600_000;
  const { declination, equation } = sun(middle);
  const cosHour =
    Math.cos(90.833 * RAD) / (Math.cos(lat * RAD) * Math.cos(declination * RAD)) -
    Math.tan(lat * RAD) * Math.tan(declination * RAD);
  if (cosHour < -1) return { kind: "up" };
  if (cosHour > 1) return { kind: "down" };
  const hour = Math.acos(cosHour) / RAD;
  const noon = middle - equation * 60_000;
  const half = hour * 4 * 60_000;
  return { kind: "day", sunrise: Math.round(noon - half), sunset: Math.round(noon + half) };
}

/** Whether a moment at a place was after dark: after that day's sunset or before its sunrise. */
export function afterDark(moment: number, date: string, lat: number, lng: number): boolean {
  const day = sunDay(date, lat, lng);
  if (day.kind !== "day") return day.kind === "down";
  return moment < day.sunrise || moment > day.sunset;
}

export type Season = "spring" | "summer" | "autumn" | "winter";
const NORTH: Season[] = ["winter", "spring", "summer", "autumn"];

/**
 * The season of a calendar day at a latitude, by whole months (March to May is the north's
 * spring), turned about for the south. With no place, the north's.
 */
export function season(date: string, lat: number | null = null): Season {
  const month = Number(date.slice(5, 7));
  const quarter = Math.floor((month % 12) / 3);
  return NORTH[(quarter + (lat !== null && lat < 0 ? 2 : 0)) % 4] as Season;
}
