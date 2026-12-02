// The journal as files (spec 15): what an export holds, made from the rows the device has.
// Everything is plain text that reads without Feed: a line of JSON for each thought, a
// Markdown page for each day, each sketch as a drawing, and a note saying what is what.

/** The version of the export's own format, in its README and its first line of JSON. */
export const EXPORT_FORMAT = 1;

/** A thought as an export keeps it: its row, with the names of what it points at written in. */
export interface ExportThought {
  id: string;
  body: string;
  written_at: string;
  tz: string;
  local_date: string;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  place_id: string | null;
  /** The name of its place, as on its stamp. */
  place: string | null;
  weather: unknown;
  reply_to: string | null;
  prompt_id: string | null;
  /** The words of the card it was written under. */
  prompt: string | null;
  /** Whether that card is one of the built-in deck (and so is everywhere already). */
  prompt_builtin: boolean;
  sketch_id: string | null;
  pinned: boolean;
  source: string;
  revision: number;
  tags: string[];
  created_at: string;
  updated_at: string;
}
export interface ExportSketch {
  id: string;
  aspect: "square" | "landscape" | "portrait";
  /** Its strokes, encoded (spec 09): what an import draws it from again. */
  data: string;
  /** The same as a drawing any program can open. */
  svg: string;
}
export interface ExportRevision {
  thought_id: string;
  revision: number;
  body: string;
  written_at: string;
  replaced_at: string;
}
export interface ExportFile {
  name: string;
  text: string;
}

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
const pad = (n: number) => String(n).padStart(2, "0");
/** The time on the clock where a thought was written: its own date and zone say which. */
function clock(thought: ExportThought): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: thought.tz,
  }).formatToParts(new Date(thought.written_at));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return `${get("hour")}:${get("minute")}`;
}
const byTime = (a: { written_at: string; id: string }, b: { written_at: string; id: string }) =>
  a.written_at < b.written_at ? -1 : a.written_at > b.written_at ? 1 : a.id < b.id ? -1 : 1;
/** The order of an export: by the day a thought is on, then by its moment. */
const byPage = (a: ExportThought, b: ExportThought) =>
  a.local_date < b.local_date ? -1 : a.local_date > b.local_date ? 1 : byTime(a, b);

/** A thought as its line of `thoughts.jsonl`. */
export const thoughtLine = (thought: ExportThought): string =>
  `${JSON.stringify({ format: EXPORT_FORMAT, ...thought })}\n`;

/** The five inks of a sketch, as they are by day (spec 03's tokens). */
export const SKETCH_INKS = ["#6a645c", "#1f1c18", "#2f5f93", "#b23a2a", "#b8862a"] as const;
/** The paper under a sketch. */
export const SKETCH_PAPER = "#f3efe5";

/** A drawing as an SVG file that any program opens: its sheet of paper, and each stroke in its ink. */
export function sketchSvg(drawing: {
  width: number;
  height: number;
  paths: readonly { d: string; ink: number; opacity: number }[];
}): string {
  const paths = drawing.paths
    .map(
      (path) =>
        `<path d="${path.d}" fill="${SKETCH_INKS[path.ink] ?? SKETCH_INKS[1]}"${path.opacity === 1 ? "" : ` opacity="${path.opacity}"`}/>`,
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${drawing.width} ${drawing.height}" width="${drawing.width}" height="${drawing.height}"><rect width="100%" height="100%" fill="${SKETCH_PAPER}"/>${paths}</svg>\n`;
}

/** A day's thoughts as a page of Markdown, in the order they were written. */
export function dayPage(date: string, thoughts: readonly ExportThought[]): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const lines = [`# ${day} ${MONTHS[month - 1]} ${year}`, ""];
  for (const thought of [...thoughts].sort(byTime)) {
    lines.push(`## ${clock(thought)}${thought.place ? ` · ${thought.place}` : ""}`, "");
    if (thought.prompt) lines.push(`> ${thought.prompt}`, "");
    if (thought.body) lines.push(thought.body, "");
    if (thought.sketch_id) lines.push(`![a sketch](../../sketches/${thought.sketch_id}.svg)`, "");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

export const exportReadme = (
  count: number,
  sketches: number,
  made: string,
) => `Feed: an export of a journal
============================

Made ${made}. Format ${EXPORT_FORMAT}. ${count} thoughts, ${sketches} sketches.

Everything here is plain text, and none of it needs Feed to be read.

thoughts.jsonl
    One thought on each line, as JSON, day by day in the order they were written (a thought
    is on the day it was where it was written). Thoughts in the trash are not here. Every field Feed
    keeps: id, body, written_at (the moment, in UTC), tz (the time zone it was written in),
    local_date (its date there), lat and lng, place (its name) and place_id, weather,
    reply_to (the id of the thought it answers), prompt (the card it was written under),
    sketch_id, pinned, source, revision, tags, created_at, updated_at.
    This file, with sketches.jsonl, is what Feed imports to get the same journal back.

revisions.jsonl
    The earlier versions of thoughts that were edited, where this device had them.

sketches.jsonl
    One sketch on each line: its id, the shape of its sheet, and its strokes as Feed keeps
    them.

sketches/<id>.svg
    Each sketch as a drawing, on its paper, that any browser or drawing program opens.

thoughts/<year>/<yyyy-mm-dd>.md
    A page of Markdown for each day: a heading for each thought with its time on the clock
    where it was written and its place, then its words.
`;

/** The files of an export, in the order they are written into the archive. */
export function exportFiles(input: {
  thoughts: readonly ExportThought[];
  sketches: readonly ExportSketch[];
  revisions: readonly ExportRevision[];
  made: string;
}): ExportFile[] {
  const thoughts = [...input.thoughts].sort(byPage);
  const line = (value: unknown) => JSON.stringify(value);
  const files: ExportFile[] = [
    { name: "README.txt", text: exportReadme(thoughts.length, input.sketches.length, input.made) },
    {
      name: "thoughts.jsonl",
      text: thoughts.map(thoughtLine).join(""),
    },
    {
      name: "revisions.jsonl",
      text: [...input.revisions]
        .sort((a, b) => (a.thought_id + pad(a.revision) < b.thought_id + pad(b.revision) ? -1 : 1))
        .map((revision) => `${line(revision)}\n`)
        .join(""),
    },
    {
      name: "sketches.jsonl",
      text: [...input.sketches]
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .map(({ id, aspect, data }) => `${line({ id, aspect, data })}\n`)
        .join(""),
    },
  ];
  for (const sketch of input.sketches)
    files.push({ name: `sketches/${sketch.id}.svg`, text: sketch.svg });
  const days = new Map<string, ExportThought[]>();
  for (const thought of thoughts) {
    const list = days.get(thought.local_date);
    if (list) list.push(thought);
    else days.set(thought.local_date, [thought]);
  }
  for (const [date, list] of [...days].sort(([a], [b]) => (a < b ? -1 : 1))) {
    files.push({ name: `thoughts/${date.slice(0, 4)}/${date}.md`, text: dayPage(date, list) });
  }
  return files;
}
