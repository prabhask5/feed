// The seven papers (spec 23): one pastel and one ink for each day of the week, by day and by night.
// `papers.json` is the source; `pnpm tokens` writes them as classes into css/papers.css.
import source from "../papers.json" with { type: "json" };

export type Theme = "day" | "night";

export const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

/** What a paper is printed with. Every value is `#rrggbb`. */
export interface Paper {
  paper: string;
  /** What is read. */
  ink: string;
  /** What is read second: times, places, notes. */
  soft: string;
  /** The day's own ink: buttons, marks, the roller. */
  spot: string;
  /** What is read on the day's ink. */
  on: string;
  /** The picture: its dots, and the paper they are on. */
  picture: string;
  "picture-paper": string;
  /** Blind type: pressed into the paper with no ink on it. */
  dent: string;
  /** The crossword's squares: a day with something in it, and a quiet one. */
  square: string;
  quiet: string;
  /** What is around the paper on a wide screen. */
  desk: string;
}

/** `share` of one colour in another, as `color-mix(in srgb, …)` does it. */
export function blend(a: string, share: number, b: string): string {
  const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2]
    .map((i) =>
      Math.round(channel(a, i) * share + channel(b, i) * (1 - share))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** The paper of a day of the week, Sunday being 0. */
export function paperOf(weekday: number, theme: Theme): Paper {
  const sheet = source.papers[weekday];
  if (!sheet) throw new RangeError(`There is no day ${weekday} in a week.`);
  if (theme === "night") {
    const { paper, ink, picture, spot, on } = sheet.night;
    return {
      paper,
      ink,
      soft: blend(ink, 0.74, paper),
      spot,
      on,
      picture,
      "picture-paper": blend(ink, 0.94, "#000000"),
      dent: blend(ink, 0.13, paper),
      square: blend(ink, 0.42, paper),
      quiet: source.night.square,
      desk: source.night.desk,
    };
  }
  const { paper, spot } = sheet.day;
  const { ink, soft, on, square } = source.ink;
  return {
    paper,
    ink,
    soft,
    spot,
    on,
    picture: spot,
    "picture-paper": paper,
    dent: blend(ink, 0.11, paper),
    square,
    quiet: ink,
    desk: blend(paper, 0.25, "#ffffff"),
  };
}

/**
 * The text of css/papers.css. `light-dark()` follows the element's own `color-scheme`, which the
 * theme sets, so a sheet can be by night on a page that is by day.
 */
export function renderPapers(): string {
  const sheets = WEEKDAYS.map((name, weekday) => {
    const day = paperOf(weekday, "day");
    const night = paperOf(weekday, "night");
    const lines = (Object.keys(day) as (keyof Paper)[]).map((key) =>
      day[key] === night[key]
        ? `  --${key}: ${day[key]};`
        : `  --${key}: light-dark(${day[key]}, ${night[key]});`,
    );
    return `/* ${name} */\n.paper-${weekday} {\n${lines.join("\n")}\n}`;
  });
  return `/* Generated from papers.json by \`pnpm tokens\`. Do not edit by hand. */\n${sheets.join("\n")}\n`;
}

/** How far apart two colours are in brightness, as WCAG measures it: 1 to 21. */
export function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const channel = (i: number) => {
      const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}
