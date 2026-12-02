// The journal out as files, and files in as thoughts (spec 15), off the main thread. An
// export reads the device a page at a time and hands back one zip; an import reads the files
// it is given, says what it found, and brings them in only when told to.
/// <reference lib="webworker" />
import { decodeSketch, drawing } from "@feed/ink";
import {
  bringIn,
  type Incoming,
  type Revision,
  type SketchRow,
  Store,
  type ThoughtRow,
} from "@feed/local";
import {
  dayPage,
  exportReadme,
  type ExportThought,
  sketchSvg,
  thoughtLine,
} from "@feed/shared/archive/export";
import {
  type CsvColumns,
  csvRows,
  guessColumns,
  type Imported,
  readCsv,
  readDayOne,
  readFeed,
  readMarkdown,
  readNote,
  stableId,
  summary,
} from "@feed/shared/archive/import";
import { unzip, zip, type ZipEntry } from "@feed/shared/archive/zip";
import { localDate } from "@feed/shared/time";

export type ArchiveAsk =
  | { type: "export" }
  | { type: "read"; files: File[]; tz: string; columns?: CsvColumns; notes?: boolean }
  | { type: "bring" };
export interface Preview {
  format: Imported["format"];
  count: number;
  from: string | null;
  to: string | null;
  sample: string[];
  problems: string[];
  /** A CSV's header, and which of its columns is which. */
  header?: string[];
  columns?: CsvColumns;
  /** The files are text that could be one note each. */
  notable: boolean;
}
export type ArchiveAnswer =
  | { type: "progress"; done: number; total: number }
  | {
      type: "exported";
      file: Blob;
      thoughts: number;
      sketches: number;
      missing: number;
      ms: number;
    }
  | { type: "preview"; preview: Preview }
  | { type: "brought"; added: number; already: number }
  | { type: "failed"; message: string };

const post = (answer: ArchiveAnswer) => self.postMessage(answer);
const encoder = new TextEncoder();
/** A long file as pieces of about a megabyte, so that it is never one string. */
class Pieces {
  readonly done: Uint8Array[] = [];
  private lines: string[] = [];
  private size = 0;
  add(line: string): void {
    this.lines.push(line);
    this.size += line.length;
    if (this.size > 1 << 20) this.flush();
  }
  flush(): Uint8Array[] {
    if (this.lines.length > 0) this.done.push(encoder.encode(this.lines.join("")));
    [this.lines, this.size] = [[], 0];
    return this.done;
  }
}

/** The owner's Supabase, asked directly as the owner; nothing when there is no network or no session. */
async function server(): Promise<((path: string) => Promise<unknown[]>) | undefined> {
  if (!navigator.onLine) return undefined;
  try {
    const session = await fetch("/api/v1/auth/session", { cache: "no-store" });
    if (!session.ok) return undefined;
    const { access_token, supabase_url, anon_key } = (await session.json()) as {
      access_token: string;
      supabase_url: string;
      anon_key: string;
    };
    return async (path) => {
      const answer = await fetch(`${supabase_url}/rest/v1/${path}`, {
        headers: { apikey: anon_key, Authorization: `Bearer ${access_token}` },
      });
      if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
      return (await answer.json()) as unknown[];
    };
  } catch {
    return undefined;
  }
}

// ── out ──────────────────────────────────────────────────────────────────────
const PAGE = 2000;
async function exportAll(): Promise<void> {
  const began = performance.now();
  const store = await Store.open();
  try {
    const [places, cards, total] = [
      new Map((await store.places()).map((place) => [place.id, place.name])),
      new Map((await store.prompts()).map((card) => [card.id, card])),
      await store.liveCount(),
    ];
    const entries: ZipEntry[] = [];
    const lines = new Pieces();
    const sketchIds: string[] = [];
    let [day, ofDay, done] = ["", [] as ExportThought[], 0];
    const turn = () => {
      if (ofDay.length > 0)
        entries.push({
          name: `thoughts/${day.slice(0, 4)}/${day}.md`,
          data: encoder.encode(dayPage(day, ofDay)),
        });
      ofDay = [];
    };
    let after: ThoughtRow | undefined;
    for (;;) {
      const rows = await store.livePage(after, PAGE);
      if (rows.length === 0) break;
      after = rows.at(-1);
      for (const row of rows) {
        const card = row.prompt_id ? cards.get(row.prompt_id) : undefined;
        const thought: ExportThought = {
          id: row.id,
          body: row.body,
          written_at: row.written_at,
          tz: row.tz,
          local_date: row.local_date,
          lat: row.lat,
          lng: row.lng,
          accuracy_m: row.accuracy_m,
          place_id: row.place_id,
          place: (row.place_id && places.get(row.place_id)) || null,
          weather: row.weather ?? null,
          reply_to: row.reply_to,
          prompt_id: row.prompt_id,
          prompt: card?.text ?? null,
          prompt_builtin: card?.is_builtin ?? false,
          sketch_id: row.sketch_id,
          pinned: row.pinned,
          source: row.source,
          revision: row.revision,
          tags: row.tags,
          created_at: row.created_at,
          updated_at: row.updated_at,
        };
        lines.add(thoughtLine(thought));
        if (row.sketch_id) sketchIds.push(row.sketch_id);
        if (row.local_date !== day) {
          turn();
          day = row.local_date;
        }
        ofDay.push(thought);
      }
      done += rows.length;
      post({ type: "progress", done, total });
    }
    turn();

    // The sketches: their strokes from the device, and from the server those it never fetched.
    const ask = await server();
    const sketches = new Pieces();
    const drawn: ZipEntry[] = [];
    let missing = 0;
    const write = (sketch: SketchRow) => {
      if (!sketch.data) return void missing++;
      sketches.add(
        `${JSON.stringify({ id: sketch.id, aspect: sketch.aspect, data: sketch.data })}\n`,
      );
      try {
        drawn.push({
          name: `sketches/${sketch.id}.svg`,
          data: encoder.encode(sketchSvg(drawing(decodeSketch(sketch.data)))),
        });
      } catch {
        // Strokes this version cannot read are still in sketches.jsonl, as they are.
      }
    };
    const away: string[] = [];
    for (const id of sketchIds.sort()) {
      const sketch = await store.sketch(id);
      if (sketch?.data) write(sketch);
      else away.push(id);
    }
    for (let i = 0; i < away.length; i += 100) {
      const ids = away.slice(i, i + 100);
      let rows: SketchRow[] = [];
      try {
        rows = ((await ask?.(
          `fd_sketches?id=in.(${ids.join(",")})&select=id,data,aspect&order=id`,
        )) ?? []) as SketchRow[];
      } catch {
        rows = [];
      }
      for (const row of rows) write(row);
      missing += ids.length - rows.length;
    }

    // The earlier versions: all of them from the server, or those the device has kept.
    let revisions: Revision[] | undefined;
    if (ask) {
      try {
        revisions = [];
        for (let from = 0; ; from += 1000) {
          const rows = (await ask(
            `fd_thought_revisions?select=thought_id,revision,body,written_at,replaced_at&order=thought_id,revision&limit=1000&offset=${from}`,
          )) as Revision[];
          revisions.push(...rows);
          if (rows.length < 1000) break;
        }
      } catch {
        revisions = undefined;
      }
    }
    revisions ??= (await store.allRevisions()).sort((a, b) =>
      a.thought_id === b.thought_id
        ? a.revision - b.revision
        : a.thought_id < b.thought_id
          ? -1
          : 1,
    );
    const made = new Date().toISOString().slice(0, 10);
    const file = new Blob(
      zip([
        {
          name: "README.txt",
          data: encoder.encode(
            exportReadme(done, sketchIds.length - missing, made) +
              (missing > 0
                ? `\n${missing} sketches are not here: this device had not fetched their strokes, and the server could not be asked.\n`
                : ""),
          ),
        },
        { name: "thoughts.jsonl", data: lines.flush() },
        {
          name: "revisions.jsonl",
          data: encoder.encode(
            revisions.map((revision) => `${JSON.stringify(revision)}\n`).join(""),
          ),
        },
        { name: "sketches.jsonl", data: sketches.flush() },
        ...drawn,
        ...entries,
      ]) as BlobPart[],
      { type: "application/zip" },
    );
    post({
      type: "exported",
      file,
      thoughts: done,
      sketches: sketchIds.length - missing,
      missing,
      ms: performance.now() - began,
    });
  } finally {
    store.close();
  }
}

// ── in ───────────────────────────────────────────────────────────────────────
const decoder = new TextDecoder();
const DATE_IN_NAME = /(\d{4})-(\d{2})-(\d{2})/;
const isText = (name: string) => /\.(md|markdown|txt)$/i.test(name);
const merge = (into: Imported, more: Imported, file: string, many: boolean) => {
  into.thoughts.push(...more.thoughts);
  into.sketches.push(...more.sketches);
  into.problems.push(...more.problems.map((problem) => (many ? `${file}: ${problem}` : problem)));
};

/** What was last read, waiting to be brought in. */
let read: Imported | undefined;

async function readFiles(ask: Extract<ArchiveAsk, { type: "read" }>): Promise<Preview> {
  // A zip is its files: Feed's own export, or a folder of text.
  const files: { name: string; text: string; modified: number }[] = [];
  for (const file of ask.files) {
    if (/\.zip$/i.test(file.name)) {
      for (const entry of unzip(new Uint8Array(await file.arrayBuffer())))
        files.push({
          name: entry.name,
          text: decoder.decode(entry.data),
          modified: file.lastModified,
        });
    } else files.push({ name: file.name, text: await file.text(), modified: file.lastModified });
  }
  const named = (name: string) =>
    files.find((file) => file.name === name || file.name.endsWith(`/${name}`));
  const own = named("thoughts.jsonl") ?? files.find((file) => /\.jsonl$/i.test(file.name));
  let found: Imported;
  let [header, columns]: [string[] | undefined, CsvColumns | undefined] = [undefined, undefined];
  if (own) found = readFeed(own.text, named("sketches.jsonl")?.text);
  else {
    const texts = files
      .filter((file) => isText(file.name))
      .sort((a, b) => (a.name < b.name ? -1 : 1));
    const [csv, json] = [
      files.find((file) => /\.csv$/i.test(file.name)),
      files.find((file) => /\.json$/i.test(file.name)),
    ];
    if (csv) {
      header = csvRows(csv.text.slice(0, 20_000))[0];
      columns = ask.columns ?? (header && guessColumns(header));
      found = readCsv(csv.text, { tz: ask.tz, columns });
    } else if (json) found = readDayOne(json.text, { tz: ask.tz });
    else {
      found = {
        format: ask.notes ? "notes" : "markdown",
        thoughts: [],
        sketches: [],
        problems: [],
      };
      for (const file of texts) {
        const date = DATE_IN_NAME.exec(file.name)?.[0] ?? localDate(file.modified, ask.tz);
        merge(
          found,
          ask.notes
            ? readNote(file.text, {
                tz: ask.tz,
                fileDate: date,
                modified: DATE_IN_NAME.test(file.name) ? undefined : file.modified,
              })
            : readMarkdown(file.text, { tz: ask.tz, fileDate: date }),
          file.name,
          texts.length > 1,
        );
      }
      if (texts.length === 0)
        found.problems.push(
          "Feed reads its own export, Markdown or plain text, CSV, and Day One's JSON; this is none of them.",
        );
    }
  }
  // What the journal would refuse is said now, and left out.
  const fits = found.thoughts.filter(
    (thought) => thought.body.length <= 20_000 && !Number.isNaN(thought.writtenAt),
  );
  if (fits.length < found.thoughts.length)
    found.problems.push(
      `${found.thoughts.length - fits.length} are longer than 20,000 characters, or have no date, and are left out.`,
    );
  found.thoughts = fits;
  read = found;
  return {
    format: found.format,
    ...summary(found),
    problems: found.problems.slice(0, 20),
    header,
    columns,
    notable: !own && found.format !== "csv" && found.format !== "dayone",
  };
}

const SOURCE = /^(app|shortcut|api|import:[a-z0-9-]{1,32})$/;
async function bring(): Promise<void> {
  if (!read) throw new Error("There is nothing read to bring in.");
  const found = read;
  const store = await Store.open();
  try {
    const sketches = new Map(found.sketches.map((sketch) => [sketch.id, sketch]));
    const incoming: Incoming["thoughts"] = [];
    const prompts = new Map<string, { id: string; text: string }>();
    for (const thought of found.thoughts) {
      const from = thought.from;
      if (from?.prompt_id && from.prompt && !from.prompt_builtin)
        prompts.set(from.prompt_id, { id: from.prompt_id, text: from.prompt });
      incoming.push({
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
    // In the order they were written, which puts a thought before its answers; an answer to
    // a thought the file does not have answers nothing.
    incoming.sort((a, b) =>
      a.written_at < b.written_at ? -1 : a.written_at > b.written_at ? 1 : 0,
    );
    const ids = new Set(incoming.map((thought) => thought.id));
    const placed = new Set<string>();
    const ordered: Incoming["thoughts"] = [];
    const later: Incoming["thoughts"] = [];
    for (const thought of incoming) {
      if (thought.reply_to && !ids.has(thought.reply_to) && !(await store.get(thought.reply_to)))
        thought.reply_to = null;
      if (thought.reply_to && ids.has(thought.reply_to) && !placed.has(thought.reply_to))
        later.push(thought);
      else {
        ordered.push(thought);
        placed.add(thought.id);
      }
    }
    ordered.push(...later);
    let added = 0;
    for (let i = 0; i < ordered.length; i += 500) {
      const thoughts = ordered.slice(i, i + 500);
      added += await bringIn(store, {
        thoughts,
        sketches: thoughts.flatMap((thought) => {
          const sketch = thought.sketch_id ? sketches.get(thought.sketch_id) : undefined;
          return sketch ? [sketch] : [];
        }),
        prompts: thoughts.flatMap((thought) => {
          const card = thought.prompt_id ? prompts.get(thought.prompt_id) : undefined;
          return card ? [card] : [];
        }),
      });
      post({ type: "progress", done: Math.min(ordered.length, i + 500), total: ordered.length });
    }
    read = undefined;
    post({ type: "brought", added, already: ordered.length - added });
  } finally {
    store.close();
  }
}

self.addEventListener("message", (event: MessageEvent<ArchiveAsk>) => {
  const ask = event.data;
  const work =
    ask.type === "export"
      ? exportAll()
      : ask.type === "read"
        ? readFiles(ask).then((preview) => post({ type: "preview", preview }))
        : bring();
  work.catch((error: unknown) =>
    post({
      type: "failed",
      message: error instanceof Error ? error.message : "It could not be done.",
    }),
  );
});
