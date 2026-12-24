// How The Edition says a date, a time, a number and a sky (spec 23).
import { type WeatherKind } from "../weather.ts";

export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const NUMBERS = [
  "No",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
];
const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14) / 86_400_000;
const LUNATION = 29.530588;

const noon = (day: string) => Date.parse(`${day}T12:00:00Z`);
const dateOf = (day: string) => new Date(noon(day));

/** 0 is Sunday. It is also the number of the day's paper. */
export const weekday = (day: string): number => dateOf(day).getUTCDay();
export const weekdayName = (day: string): string => DAYS[weekday(day)] as string;
export const dayOfMonth = (day: string): number => dateOf(day).getUTCDate();
export const monthName = (day: string): string => MONTHS[dateOf(day).getUTCMonth()] as string;
/** "Wednesday, 23 December" */
export const longDate = (day: string): string =>
  `${weekdayName(day)}, ${dayOfMonth(day)} ${monthName(day)}`;

/** "10:52 pm", from minutes after midnight. */
export function clock(minutes: number): string {
  const hour = Math.floor(minutes / 60);
  return `${((hour + 11) % 12) + 1}:${String(minutes % 60).padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;
}

/** A number in words up to twelve, and in figures after it. */
export const number = (count: number): string => NUMBERS[count] ?? count.toLocaleString("en");
/** "Five thoughts" */
export const thoughts = (count: number): string =>
  `${number(count)} ${count === 1 ? "thought" : "thoughts"}`;

/** The moon's phase on the evening of a day: 0 new, 0.25 first quarter, 0.5 full. */
export function moonOn(day: string): number {
  const turns = (noon(day) / 86_400_000 + 0.45 - NEW_MOON) / LUNATION;
  return turns - Math.floor(turns);
}

export function moonName(day: string): string {
  const days = moonOn(day) * LUNATION;
  if (days < 1.5 || days > 28) return "New moon";
  if (days < 6.4) return "Young moon";
  if (days < 8.6) return "Half moon";
  if (days < 13.2) return "Nearly full";
  if (days < 16.4) return "Full moon";
  if (days < 21) return "Waning moon";
  if (days < 23.4) return "Half moon";
  return "Old moon";
}

const SKIES: Record<WeatherKind, string> = {
  clear: "clear skies",
  cloud: "cloudy",
  fog: "fog",
  rain: "rain",
  storm: "a storm",
  snow: "snow",
  wind: "wind",
};
/** The sky in a word or two; nothing when nobody knows it (yet). */
export const skyName = (kind: WeatherKind | null | undefined): string => (kind ? SKIES[kind] : "");

/** "Full moon, clear skies", or only the moon. */
export const skyLine = (day: string, kind: WeatherKind | null | undefined): string =>
  [moonName(day), skyName(kind)].filter(Boolean).join(", ");

/** Where a thought was written, in the fewest words that say it: "at home", "Lisbon". */
export function where(place: string): string {
  const name = place.split(",")[0] as string;
  if (/^(home|work|school)$/i.test(name)) return `at ${name.toLowerCase()}`;
  if (/^out(side)?$/i.test(name)) return "out";
  if (/^(train|bus|tram|plane)$/i.test(name)) return `on the ${name.toLowerCase()}`;
  if (/^(bakery|library|gym|office|caf[eé]|market|station)$/iu.test(name))
    return `at the ${name.toLowerCase()}`;
  return name;
}
