// The journal out as one zip, and files in as thoughts, for programs (spec 15). The same
// files and the same readers as the app's own export and import (`@feed/shared/archive`);
// here they are read from, and written to, the owner's Supabase as the caller.
import { decodeSketch, drawing } from "@feed/ink";
import type { ImportRequest } from "@feed/shared/api";
import {
  exportFiles,
  type ExportRevision,
  type ExportSketch,
  type ExportThought,
  sketchSvg,
} from "@feed/shared/archive/export";
import {
  type Imported,
  prepare,
  readCsv,
  readDayOne,
  readFeed,
  readMarkdown,
  readNote,
} from "@feed/shared/archive/import";
import { zip } from "@feed/shared/archive/zip";
import type { Caller } from "./auth";
import { ApiError } from "./http";
import { applyOps, uuidv7 } from "./thoughts";

const iso = (value: unknown) => new Date(value as string).toISOString();

/** Every row of a table that the caller may read, a thousand at a time, in a steady order. */
async function every<T>(
  caller: Caller,
  table: string,
  columns: string,
  order: string[],
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    let query = caller.supabase.from(table).select(columns);
    if (table === "fd_thoughts") query = query.is("deleted_at", null);
    for (const column of order) query = query.order(column);
    const { data, error } = await query.range(from, from + 999);
    if (error) throw new ApiError("upstream_error", `Could not read ${table}: ${error.message}`);
    rows.push(...((data ?? []) as T[]));
    if ((data?.length ?? 0) < 1000) return rows;
  }
}

/** The whole journal as the zip an export is (spec 15). */
export async function exportZip(caller: Caller): Promise<Blob> {
  const [thoughts, places, prompts, sketches, revisions] = await Promise.all([
    every<Record<string, unknown>>(caller, "fd_thoughts", "*", ["local_date", "written_at", "id"]),
    every<{ id: string; name: string }>(caller, "fd_places", "id,name", ["id"]),
    every<{ id: string; text: string; is_builtin: boolean }>(
      caller,
      "fd_prompts",
      "id,text,is_builtin",
      ["id"],
    ),
    every<{ id: string; aspect: ExportSketch["aspect"]; data: string }>(
      caller,
      "fd_sketches",
      "id,aspect,data",
      ["id"],
    ),
    every<ExportRevision>(
      caller,
      "fd_thought_revisions",
      "thought_id,revision,body,written_at,replaced_at",
      ["thought_id", "revision"],
    ),
  ]);
  const [placeOf, cardOf] = [
    new Map(places.map((place) => [place.id, place.name])),
    new Map(prompts.map((card) => [card.id, card])),
  ];
  const used = new Set(thoughts.map((row) => row.sketch_id as string | null));
  const files = exportFiles({
    made: new Date().toISOString().slice(0, 10),
    thoughts: thoughts.map((row): ExportThought => {
      const card = row.prompt_id ? cardOf.get(row.prompt_id as string) : undefined;
      return {
        id: row.id as string,
        body: row.body as string,
        written_at: iso(row.written_at),
        tz: row.tz as string,
        local_date: row.local_date as string,
        lat: row.lat as number | null,
        lng: row.lng as number | null,
        accuracy_m: row.accuracy_m as number | null,
        place_id: row.place_id as string | null,
        place: (row.place_id ? placeOf.get(row.place_id as string) : undefined) ?? null,
        weather: row.weather ?? null,
        reply_to: row.reply_to as string | null,
        prompt_id: row.prompt_id as string | null,
        prompt: card?.text ?? null,
        prompt_builtin: card?.is_builtin ?? false,
        sketch_id: row.sketch_id as string | null,
        pinned: row.pinned as boolean,
        source: row.source as string,
        revision: row.revision as number,
        tags: row.tags as string[],
        created_at: iso(row.created_at),
        updated_at: iso(row.updated_at),
      };
    }),
    sketches: sketches
      .filter((sketch) => used.has(sketch.id))
      .map((sketch) => {
        let svg = "";
        try {
          svg = sketchSvg(drawing(decodeSketch(sketch.data)));
        } catch {
          // Strokes this version cannot read are still in sketches.jsonl, as they are.
        }
        return { ...sketch, svg };
      }),
    revisions: revisions.map((revision) => ({
      ...revision,
      written_at: iso(revision.written_at),
      replaced_at: iso(revision.replaced_at),
    })),
  });
  const encoder = new TextEncoder();
  return new Blob(
    zip(
      files
        // (A sketch that could not be drawn has no drawing.)
        .filter((file) => file.text !== "" || !file.name.endsWith(".svg"))
        .map((file) => ({ name: file.name, data: encoder.encode(file.text) })),
    ) as BlobPart[],
    { type: "application/zip" },
  );
}

const ASKED = 50;
/** Which of some ids the journal has, in the trash or not. */
async function known(caller: Caller, table: string, ids: string[]): Promise<Set<string>> {
  const have = new Set<string>();
  // (They are asked for in the address, and there is a limit to how long that can be.)
  for (let i = 0; i < ids.length; i += ASKED) {
    const { data, error } = await caller.supabase
      .from(table)
      .select("id")
      .in("id", ids.slice(i, i + ASKED));
    if (error) throw new ApiError("upstream_error", `Could not read ${table}: ${error.message}`);
    for (const row of data ?? []) have.add((row as { id: string }).id);
  }
  return have;
}

const round5 = (value: number | null | undefined) =>
  value == null ? null : Math.round(value * 1e5) / 1e5;

/** Brings a file's thoughts in as the caller: each once, however often it is sent. */
export async function importText(
  caller: Caller,
  input: ImportRequest,
): Promise<{ added: number; already: number; problems: string[] }> {
  const fileDate = input.date ?? new Date().toISOString().slice(0, 10);
  try {
    new Intl.DateTimeFormat("en", { timeZone: input.tz });
  } catch {
    throw new ApiError("bad_request", `Unknown time zone: ${input.tz}`);
  }
  let found: Imported;
  if (input.format === "feed") found = readFeed(input.text, input.sketches);
  else if (input.format === "csv") found = readCsv(input.text, { tz: input.tz });
  else if (input.format === "dayone") found = readDayOne(input.text, { tz: input.tz });
  else if (input.format === "notes") found = readNote(input.text, { tz: input.tz, fileDate });
  else found = readMarkdown(input.text, { tz: input.tz, fileDate });
  if (found.thoughts.length === 0)
    throw new ApiError("bad_request", found.problems[0] ?? "There is no thought in it.");
  const fits = found.thoughts.filter(
    (thought) => thought.body.length <= 20_000 && !Number.isNaN(thought.writtenAt),
  );
  if (fits.length < found.thoughts.length)
    found.problems.push(
      `${found.thoughts.length - fits.length} are longer than 20,000 characters, or have no date, and are left out.`,
    );
  found.thoughts = fits;

  const ready = await prepare(found, (ids) => known(caller, "fd_thoughts", ids));
  const have = await known(
    caller,
    "fd_thoughts",
    ready.thoughts.map((thought) => thought.id),
  );
  const fresh = ready.thoughts.filter((thought) => !have.has(thought.id));
  // Places by their names: those there are, and those to be made.
  const places = new Map<string, string>();
  if (fresh.some((thought) => thought.place)) {
    const { data, error } = await caller.supabase.from("fd_places").select("id,name");
    if (error) throw new ApiError("upstream_error", `Could not read the places: ${error.message}`);
    for (const place of data ?? []) places.set(place.name as string, place.id as string);
  }
  const sketches = new Map(found.sketches.map((sketch) => [sketch.id, sketch]));
  const cards = new Map(ready.prompts.map((card) => [card.id, card]));
  const builtin = await known(caller, "fd_prompts", [
    ...new Set(fresh.flatMap((thought) => (thought.prompt_id ? [thought.prompt_id] : []))),
  ]);
  const ops: Record<string, unknown>[] = [];
  const sent = new Set<string>();
  for (const thought of fresh) {
    let place_id: string | null = null;
    if (thought.place) {
      place_id = places.get(thought.place) ?? null;
      if (!place_id) {
        place_id = uuidv7();
        places.set(thought.place, place_id);
        ops.push({
          kind: "place.create",
          place: {
            id: place_id,
            name: thought.place.slice(0, 200),
            lat: thought.lat ?? null,
            lng: thought.lng ?? null,
            source: "owner",
          },
        });
      }
    }
    const sketch = thought.sketch_id ? sketches.get(thought.sketch_id) : undefined;
    if (sketch && !sent.has(sketch.id)) {
      sent.add(sketch.id);
      ops.push({ kind: "sketch.create", sketch });
    }
    const card = thought.prompt_id ? cards.get(thought.prompt_id) : undefined;
    if (card && !sent.has(card.id)) {
      sent.add(card.id);
      ops.push({ kind: "prompt.create", prompt: card });
    }
    ops.push({
      kind: "thought.create",
      thought: {
        id: thought.id,
        body: thought.body,
        written_at: thought.written_at,
        tz: thought.tz,
        lat: round5(thought.lat),
        lng: round5(thought.lng),
        accuracy_m: thought.accuracy_m ?? null,
        place_id,
        reply_to: thought.reply_to ?? null,
        // A card or a sketch that is neither in the file nor in the journal is not pointed at.
        prompt_id:
          thought.prompt_id && (card || builtin.has(thought.prompt_id)) ? thought.prompt_id : null,
        sketch_id: sketch ? sketch.id : null,
        pinned: thought.pinned ?? false,
        source: thought.source,
      },
    });
  }
  let added = fresh.length;
  (await applyOps(caller, ops)).forEach((answer, n) => {
    if (answer.status !== "refused") return;
    const op = ops[n] as { kind: string; thought?: { body: string } };
    if (op.kind === "thought.create") added--;
    found.problems.push(
      `${op.kind === "thought.create" ? `"${op.thought?.body.slice(0, 40)}"` : `A ${op.kind.split(".")[0]}`} was refused: ${answer.message ?? answer.code}`,
    );
  });
  return {
    added,
    already: ready.thoughts.length - fresh.length,
    problems: found.problems.slice(0, 50),
  };
}
