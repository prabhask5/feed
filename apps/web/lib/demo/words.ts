// The small language of dates and counts, in the copy voice: warm, quiet, sentence case.

const ORDINALS = ["th", "st", "nd", "rd"];
function ordinal(n: number): string {
  const tens = n % 100;
  return `${n}${ORDINALS[tens > 10 && tens < 14 ? 0 : n % 10] ?? "th"}`;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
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

const parts = (date: string) => {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return { y, m, d, weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
};

/** "Tuesday, the 1st of December". */
export function dayTitle(date: string): string {
  const { m, d, weekday } = parts(date);
  return `${WEEKDAYS[weekday]}, the ${ordinal(d)} of ${MONTHS[m - 1]}`;
}

/** "1 DEC 2026", as a stamp prints it. */
export function stampDate(date: string): string {
  const { y, m, d } = parts(date);
  return `${d} ${(MONTHS[m - 1] as string).slice(0, 3).toUpperCase()} ${y}`;
}

const SMALL = [
  "no",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
];
/** Small numbers as words, larger ones as figures with thin separators. */
export function count(n: number): string {
  return SMALL[n] ?? n.toLocaleString("en-GB");
}

const clocks = new Map<string, Intl.DateTimeFormat>();
/** The time on the clock where a thought was written. */
export function clockTime(moment: number, tz: string): string {
  let clock = clocks.get(tz);
  if (!clock) {
    clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz });
    clocks.set(tz, clock);
  }
  return clock.format(moment);
}

/** The city of a place name: "Sellwood, Portland" → "Portland". */
export const cityOf = (place: string): string => place.split(", ").at(-1) ?? place;
