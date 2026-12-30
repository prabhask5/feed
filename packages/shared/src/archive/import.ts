// Reading other people's files, and Feed's own (spec 15): each format becomes the same list
// of thoughts to bring in. A thought read from a file has an id made from where it came from
// and what it says, so bringing the same file in twice brings nothing the second time.
import { localDate } from "../time.ts";
import type { ExportThought } from "./export.ts";

/** A thought read from a file, before it is a thought of the journal. */
export interface ImportThought {
  /** Feed's own exports carry their ids; everything else is given one from its content. */
  id?: string;
  body: string;
  /** Epoch milliseconds. */
  writtenAt: number;
  tz: string;
  place?: string | null;
  lat?: number | null;
  lng?: number | null;
  /** Everything else a Feed export says of it. */
  from?: ExportThought;
}
export interface ImportSketch {
  id: string;
  aspect: "square" | "landscape" | "portrait";
  data: string;
}
export interface Imported {
  format: "feed" | "markdown" | "csv" | "dayone" | "notes";
  thoughts: ImportThought[];
  sketches: ImportSketch[];
  /** Lines or rows that could not be read, said in the owner's words. */
  problems: string[];
}

/** The moment a wall time was in a zone: the reverse of what a clock there shows. */
function momentIn(
  tz: string,
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const shown = (moment: number) => {
    const parts: Record<string, number> = {};
    for (const part of new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    }).formatToParts(moment)) {
      if (part.type !== "literal") parts[part.type] = Number(part.value);
    }
    return Date.UTC(
      parts.year ?? 0,
      (parts.month ?? 1) - 1,
      parts.day ?? 1,
      parts.hour ?? 0,
      parts.minute ?? 0,
    );
  };
  // Twice, for the hours around a change of clocks.
  let moment = guess - (shown(guess) - guess);
  moment = guess - (shown(moment) - moment);
  return moment;
}

/** `9:41 pm`, `21:41`, `9.41`, `9pm`: the hour and minute, or nothing. */
function timeOf(text: string): [number, number] | undefined {
  const found = /^(\d{1,2})(?:[:.](\d{2}))?\s*([ap])?\.?m?\.?$/i.exec(text.trim());
  if (!found) return undefined;
  let hour = Number(found[1]);
  const minute = Number(found[2] ?? 0);
  const half = found[3]?.toLowerCase();
  if (half === "p" && hour < 12) hour += 12;
  if (half === "a" && hour === 12) hour = 0;
  return hour < 24 && minute < 60 ? [hour, minute] : undefined;
}
const DATE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;

// ── Feed's own ───────────────────────────────────────────────────────────────
/** `thoughts.jsonl` of a Feed export, with `sketches.jsonl` when it is there. */
export function readFeed(thoughts: string, sketches = ""): Imported {
  const out: Imported = { format: "feed", thoughts: [], sketches: [], problems: [] };
  thoughts.split("\n").forEach((line, n) => {
    if (!line.trim()) return;
    try {
      const row = JSON.parse(line) as ExportThought;
      if (
        typeof row.id !== "string" ||
        typeof row.written_at !== "string" ||
        typeof row.tz !== "string"
      )
        throw new Error("not a thought");
      out.thoughts.push({
        id: row.id,
        body: row.body ?? "",
        writtenAt: Date.parse(row.written_at),
        tz: row.tz,
        place: row.place,
        lat: row.lat,
        lng: row.lng,
        from: row,
      });
    } catch {
      out.problems.push(`Line ${n + 1} of thoughts.jsonl could not be read.`);
    }
  });
  sketches.split("\n").forEach((line, n) => {
    if (!line.trim()) return;
    try {
      const row = JSON.parse(line) as ImportSketch;
      if (typeof row.id !== "string" || typeof row.data !== "string")
        throw new Error("not a sketch");
      out.sketches.push({ id: row.id, aspect: row.aspect, data: row.data });
    } catch {
      out.problems.push(`Line ${n + 1} of sketches.jsonl could not be read.`);
    }
  });
  return out;
}

// ── Markdown and plain text ──────────────────────────────────────────────────
/**
 * Markdown or plain text: a heading that is a date (`# 2019-03-14`) begins a day, a heading
 * that is a time (`## 9:41 pm`) begins a thought at that time, and the paragraphs under them
 * are thoughts. Front matter (`date: 2019-03-14`) names the day of a file that has no date
 * heading; with neither, the day is `fileDate`. Paragraphs with no time are given noon and
 * the minutes after it, in the order they stand; on the day the file was `modified` they are never
 * later than that, or they would be written in time to come.
 */
export function readMarkdown(
  text: string,
  options: { tz: string; fileDate: string; modified?: number },
): Imported {
  const out: Imported = { format: "markdown", thoughts: [], sketches: [], problems: [] };
  let body = text.replace(/\r\n?/g, "\n");
  let date = options.fileDate;
  const front = /^---\n([\s\S]*?)\n---\n?/.exec(body);
  if (front) {
    body = body.slice(front[0].length);
    const named = /^date:\s*["']?(\d{4}-\d{1,2}-\d{1,2})/m.exec(front[1] as string);
    if (named) date = named[1] as string;
  }
  let time: [number, number] | undefined;
  let untimed = 0;
  /** Those at noon of the day the file was modified. */
  const today: ImportThought[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    const words = paragraph.join("\n").trim();
    paragraph = [];
    if (!words) return;
    const day = DATE.exec(date);
    if (!day) return void out.problems.push(`"${words.slice(0, 40)}" has no date.`);
    const [hour, minute] = time ?? [12, untimed++];
    const thought: ImportThought = {
      body: words,
      writtenAt: momentIn(
        options.tz,
        Number(day[1]),
        Number(day[2]),
        Number(day[3]),
        hour,
        minute % 60,
      ),
      tz: options.tz,
    };
    out.thoughts.push(thought);
    if (!time && options.modified !== undefined && date === localDate(options.modified, options.tz))
      today.push(thought);
    // A time heads one thought; what follows it under the same heading comes a minute later.
    if (time) time = [time[0], Math.min(59, time[1] + 1)];
  };
  for (const line of body.split("\n")) {
    const heading = /^#{1,6}\s+(.*?)\s*#*$/.exec(line);
    if (heading) {
      flush();
      const title = heading[1] as string;
      if (DATE.test(title)) {
        date = title;
        time = undefined;
        untimed = 0;
      } else if (timeOf(title)) time = timeOf(title);
      // Any other heading is words: it begins a thought of its own.
      else paragraph.push(title);
    } else if (line.trim() === "") flush();
    else paragraph.push(line);
  }
  flush();
  const late = (today.at(-1)?.writtenAt ?? 0) - (options.modified ?? 0);
  if (late > 0) for (const each of today) each.writtenAt -= late;
  return out;
}

// ── CSV ──────────────────────────────────────────────────────────────────────
/** The rows of a CSV file: quoted fields may hold commas, line breaks and doubled quotes. */
export function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let [row, field, quoted] = [[] as string[], "", false];
  const source = text.replace(/\r\n?/g, "\n");
  for (let i = 0; i < source.length; i++) {
    const c = source[i] as string;
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      [row, field] = [[], ""];
    } else field += c;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((each) => each.some((cell) => cell.trim() !== ""));
}

/** Which column is which, guessed from the header; the preview lets the owner say otherwise. */
export interface CsvColumns {
  date: number;
  text: number;
  place?: number;
  lat?: number;
  lng?: number;
}
export function guessColumns(header: readonly string[]): CsvColumns | undefined {
  const find = (...names: string[]) =>
    header.findIndex((cell) => names.includes(cell.trim().toLowerCase()));
  const [date, text] = [
    find("date", "datetime", "time", "when", "written_at", "created", "timestamp"),
    find("text", "body", "thought", "entry", "note", "content"),
  ];
  if (date < 0 || text < 0) return undefined;
  const optional = (index: number) => (index >= 0 ? index : undefined);
  return {
    date,
    text,
    place: optional(find("place", "location", "where")),
    lat: optional(find("lat", "latitude")),
    lng: optional(find("lng", "lon", "long", "longitude")),
  };
}

/** A date as files write them: ISO, with or without a time and a zone. Without a zone, it is a wall time in `tz`. */
function momentOf(text: string, tz: string): number | undefined {
  const found =
    /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/.exec(
      text.trim(),
    );
  if (!found) return undefined;
  if (found[6]) {
    const moment = Date.parse(text.trim().replace(" ", "T"));
    return Number.isNaN(moment) ? undefined : moment;
  }
  return momentIn(
    tz,
    Number(found[1]),
    Number(found[2]),
    Number(found[3]),
    Number(found[4] ?? 12),
    Number(found[5] ?? 0),
  );
}

export function readCsv(text: string, options: { tz: string; columns?: CsvColumns }): Imported {
  const out: Imported = { format: "csv", thoughts: [], sketches: [], problems: [] };
  const [header, ...rows] = csvRows(text);
  const columns = options.columns ?? (header && guessColumns(header));
  if (!header || !columns) {
    out.problems.push("The file needs a column for the date and a column for the text.");
    return out;
  }
  rows.forEach((row, n) => {
    const [when, words] = [
      momentOf(row[columns.date] ?? "", options.tz),
      (row[columns.text] ?? "").trim(),
    ];
    if (when === undefined || !words)
      return void out.problems.push(
        `Row ${n + 2} has no ${when === undefined ? "date that can be read" : "text"}.`,
      );
    const number = (index: number | undefined) =>
      index !== undefined && row[index]?.trim() && Number.isFinite(Number(row[index]))
        ? Number(row[index])
        : null;
    out.thoughts.push({
      body: words,
      writtenAt: when,
      tz: options.tz,
      place: (columns.place !== undefined && row[columns.place]?.trim()) || null,
      lat: number(columns.lat),
      lng: number(columns.lng),
    });
  });
  return out;
}

// ── Day One ──────────────────────────────────────────────────────────────────
/** Day One's JSON export: each entry's text, its moment, its time zone and where it was written. */
export function readDayOne(text: string, options: { tz: string }): Imported {
  const out: Imported = { format: "dayone", thoughts: [], sketches: [], problems: [] };
  let entries: {
    text?: string;
    creationDate?: string;
    timeZone?: string;
    location?: { placeName?: string; localityName?: string; latitude?: number; longitude?: number };
  }[];
  try {
    entries = (JSON.parse(text) as { entries?: typeof entries }).entries ?? [];
  } catch {
    out.problems.push("The file is not Day One's JSON.");
    return out;
  }
  entries.forEach((entry, n) => {
    const when = Date.parse(entry.creationDate ?? "");
    // Day One escapes its Markdown's punctuation; the words are wanted as they were written.
    const words = (entry.text ?? "").replace(/\\([.!()\-[\]#*_`>+])/g, "$1").trim();
    if (Number.isNaN(when) || !words)
      return void out.problems.push(
        `Entry ${n + 1} has no ${Number.isNaN(when) ? "date" : "text"}.`,
      );
    const place =
      entry.location &&
      [entry.location.placeName, entry.location.localityName]
        .filter((part, i, all) => part && all.indexOf(part) === i)
        .join(", ");
    out.thoughts.push({
      body: words,
      writtenAt: when,
      tz: entry.timeZone?.replace(/\\\//g, "/") || options.tz,
      place: place || null,
      lat: entry.location?.latitude ?? null,
      lng: entry.location?.longitude ?? null,
    });
  });
  return out;
}

// ── Apple Notes ──────────────────────────────────────────────────────────────
/** A note exported as text: one note is one thought, with the note's date. */
export function readNote(
  text: string,
  options: { tz: string; fileDate: string; modified?: number },
): Imported {
  const out: Imported = { format: "notes", thoughts: [], sketches: [], problems: [] };
  const words = text.replace(/\r\n?/g, "\n").trim();
  const day = DATE.exec(options.fileDate);
  if (!words) out.problems.push("The note is empty.");
  else if (options.modified !== undefined)
    out.thoughts.push({ body: words, writtenAt: options.modified, tz: options.tz });
  else if (day)
    out.thoughts.push({
      body: words,
      writtenAt: momentIn(options.tz, Number(day[1]), Number(day[2]), Number(day[3]), 12, 0),
      tz: options.tz,
    });
  else out.problems.push("The note has no date.");
  return out;
}

// ── ids ──────────────────────────────────────────────────────────────────────
/**
 * The id of a thought read from a file that gave it none: made from the format, its moment
 * and its words, so that the same thought from the same kind of file is the same thought
 * however often it is brought in. A UUID in shape; its version is 8 ("made by the app").
 */
export async function stableId(
  format: string,
  thought: Pick<ImportThought, "body" | "writtenAt">,
): Promise<string> {
  const bytes = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(`feed import\n${format}\n${thought.writtenAt}\n${thought.body}`),
    ),
  ).slice(0, 16);
  bytes[6] = ((bytes[6] as number) & 0x0f) | 0x80;
  bytes[8] = ((bytes[8] as number) & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** A thought ready to be brought in: its id made, and what a Feed export said of it carried over. */
export interface Prepared {
  id: string;
  body: string;
  written_at: string;
  tz: string;
  place?: string | null;
  lat?: number | null;
  lng?: number | null;
  accuracy_m?: number | null;
  reply_to?: string | null;
  prompt_id?: string | null;
  sketch_id?: string | null;
  pinned?: boolean;
  source: string;
}
const SOURCE = /^(app|shortcut|api|import:[a-z0-9-]{1,32})$/;

/**
 * What was read, ready to be brought in: every thought with its id, in the order they were
 * written with a thought before its answers, and the owner's own prompt cards that thoughts
 * in the file were written under. `known` says whether the journal already has a thought
 * that the file does not: an answer to a thought that is in neither answers nothing.
 */
export async function prepare(
  found: Imported,
  known: (ids: string[]) => Promise<Set<string>> = async () => new Set(),
): Promise<{ thoughts: Prepared[]; prompts: { id: string; text: string }[] }> {
  const prompts = new Map<string, { id: string; text: string }>();
  const all: Prepared[] = [];
  for (const thought of found.thoughts) {
    const from = thought.from;
    if (from?.prompt_id && from.prompt && !from.prompt_builtin)
      prompts.set(from.prompt_id, { id: from.prompt_id, text: from.prompt });
    all.push({
      id: thought.id ?? (await stableId(found.format, thought)),
      body: thought.body,
      written_at: new Date(thought.writtenAt).toISOString(),
      tz: thought.tz,
      place: thought.place,
      lat: thought.lat,
      lng: thought.lng,
      accuracy_m: from?.accuracy_m,
      reply_to: from?.reply_to,
      prompt_id: from?.prompt_id,
      sketch_id: from?.sketch_id,
      pinned: from?.pinned,
      source: from && SOURCE.test(from.source) ? from.source : `import:${found.format}`,
    });
  }
  all.sort((a, b) => (a.written_at < b.written_at ? -1 : a.written_at > b.written_at ? 1 : 0));
  const ids = new Set(all.map((thought) => thought.id));
  const outside = [
    ...new Set(all.flatMap((t) => (t.reply_to && !ids.has(t.reply_to) ? [t.reply_to] : []))),
  ];
  const there = outside.length > 0 ? await known(outside) : new Set<string>();
  const [placed, ordered, later] = [new Set<string>(), [] as Prepared[], [] as Prepared[]];
  for (const thought of all) {
    if (thought.reply_to && !ids.has(thought.reply_to) && !there.has(thought.reply_to))
      thought.reply_to = null;
    if (thought.reply_to && ids.has(thought.reply_to) && !placed.has(thought.reply_to))
      later.push(thought);
    else {
      ordered.push(thought);
      placed.add(thought.id);
    }
  }
  return { thoughts: [...ordered, ...later], prompts: [...prompts.values()] };
}

/** What a preview says of a file before anything is brought in. */
export function summary(imported: Imported): {
  count: number;
  from: string | null;
  to: string | null;
  sample: string[];
} {
  // The first and the last, each on the day it was where it was written.
  let [first, last]: (ImportThought | undefined)[] = [undefined, undefined];
  for (const thought of imported.thoughts) {
    if (!first || thought.writtenAt < first.writtenAt) first = thought;
    if (!last || thought.writtenAt > last.writtenAt) last = thought;
  }
  const day = (thought: ImportThought | undefined) =>
    thought ? localDate(thought.writtenAt, thought.tz) : null;
  return {
    count: imported.thoughts.length,
    from: day(first),
    to: day(last),
    sample: imported.thoughts.slice(0, 3).map((thought) => {
      const line = thought.body.split("\n")[0] ?? "";
      return line.length > 80 ? `${line.slice(0, 79).replace(/\s+\S*$/, "")}…` : line;
    }),
  };
}
