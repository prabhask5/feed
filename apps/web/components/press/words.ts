// How The Edition says a date, a time, a number and a sky.
import { type Sky } from "@feed/press";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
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
const monthName = (day: string): string => MONTHS[dateOf(day).getUTCMonth()] as string;
/** "Wednesday, 23 December" */
export const longDate = (day: string): string =>
  `${weekdayName(day)}, ${dayOfMonth(day)} ${monthName(day)}`;

/** "10:52 pm" */
export const clock = (hour: number, minute: number): string =>
  `${((hour + 11) % 12) + 1}:${String(minute).padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;

/** "Five thoughts" */
export const thoughts = (count: number): string =>
  `${NUMBERS[count] ?? count} ${count === 1 ? "thought" : "thoughts"}`;

/** The moon's phase on the evening of a day: 0 new, 0.5 full. */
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

export const skyName: Record<Sky, string> = {
  clear: "clear skies",
  cloud: "cloudy",
  rain: "rain",
  snow: "snow",
};
