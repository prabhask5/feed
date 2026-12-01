// Calendar dates and time zones. A date is a `YYYY-MM-DD` string or a day number (whole days
// since 1970-01-01); a moment is epoch milliseconds.

const DAY_MS = 86_400_000;

export function dayNumber(date: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
}

export function dateOfDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(tz, f);
  }
  return f;
}

interface WallTime {
  date: string;
  minutes: number;
  /** The same wall time read as if it were UTC, in epoch milliseconds. */
  asUtc: number;
}

/** The wall-clock date and time that `tz` shows at a moment. */
export function wallTime(moment: number, tz: string): WallTime {
  const p: Record<string, number> = {};
  for (const part of formatter(tz).formatToParts(moment)) {
    if (part.type !== "literal") p[part.type] = Number(part.value);
  }
  const { year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0 } = p;
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  return { date: new Date(asUtc).toISOString().slice(0, 10), minutes: hour * 60 + minute, asUtc };
}

/** The hour of the day, 0 to 23, that `tz` shows at a moment. */
export function localHour(moment: number, tz: string): number {
  return Math.floor(wallTime(moment, tz).minutes / 60);
}

/** The calendar date a moment falls on in `tz`. */
export function localDate(moment: number, tz: string): string {
  return wallTime(moment, tz).date;
}

/**
 * The moment at which `tz` shows the given date and minutes after midnight. A wall time that a
 * clock change skips resolves to the moment just after the change.
 */
export function momentAt(date: string, minutes: number, tz: string): number {
  const wall = dayNumber(date) * DAY_MS + minutes * 60_000;
  const offset = (at: number) => wallTime(at, tz).asUtc - Math.floor(at / 1000) * 1000;
  let moment = wall - offset(wall);
  moment = wall - offset(moment);
  return moment;
}
