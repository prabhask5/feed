import { randomBytes } from "node:crypto";
import {
  type ApiSettings,
  type ApiThought,
  type CreateThoughtRequest,
  type EditThoughtRequest,
  type ListThoughtsQuery,
  THOUGHT_COLUMNS,
} from "@feed/shared/api";
import type { Caller } from "./auth";
import { ApiError } from "./http";
import { away, wordsFor } from "./rows";

/** A UUIDv7 for now: 48 bits of time, then random. */
export function uuidv7(): string {
  const bytes = randomBytes(16);
  bytes.writeUIntBE(Date.now(), 0, 6);
  bytes[6] = ((bytes[6] as number) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] as number) & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const moment = (value: unknown) => (value ? new Date(value as string).toISOString() : null);

export function toThought(row: Record<string, unknown>): ApiThought {
  // What something else said in the database's place is no thought.
  if (typeof row.id !== "string") throw away();
  return {
    ...(row as ApiThought),
    written_at: moment(row.written_at) as string,
    created_at: moment(row.created_at) as string,
    updated_at: moment(row.updated_at) as string,
    deleted_at: moment(row.deleted_at),
  };
}

/** Coordinates are kept to five decimal places, about a metre (spec 04). */
const round5 = (value: number | undefined) =>
  value === undefined ? null : Math.round(value * 1e5) / 1e5;

export async function readThought(caller: Caller, id: string): Promise<ApiThought | null> {
  const { data, error } = await caller.supabase
    .from("fd_thoughts")
    .select(THOUGHT_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new ApiError("upstream_error", `Could not read the thought: ${error.message}`);
  if (!data) return null;
  const row = data as unknown as Record<string, unknown>;
  if (row.id !== id) throw away();
  return toThought(row);
}

/** Writes a thought as the caller. An id that is already there is left as it is. */
export async function createThought(
  caller: Caller,
  input: CreateThoughtRequest,
): Promise<{ thought: ApiThought; created: boolean }> {
  const id = input.id ?? uuidv7();
  if ((input.lat === undefined) !== (input.lng === undefined)) {
    throw new ApiError("bad_request", "Send both lat and lng, or neither.");
  }
  // A place that is new goes first, by the same operation a device sends.
  const before: Record<string, unknown>[] = [];
  const placeId = input.where ? (input.where.id ?? uuidv7()) : input.place_id;
  if (input.where)
    before.push({
      kind: "place.create",
      place: {
        id: placeId,
        name: input.where.name,
        lat: round5(input.where.lat),
        lng: round5(input.where.lng),
        source: "owner",
      },
    });
  if (before.length > 0) refused(await applyOps(caller, before));
  const lat = input.lat ?? input.where?.lat;
  const lng = input.lng ?? input.where?.lng;
  const { data, error } = await caller.supabase
    .from("fd_thoughts")
    .upsert(
      {
        id,
        body: input.body,
        written_at: input.written_at ?? new Date().toISOString(),
        tz: input.tz,
        lat: round5(lat),
        lng: round5(lng),
        accuracy_m: input.accuracy_m ?? null,
        place_id: placeId ?? null,
        pinned: input.pinned ?? false,
        source: input.source ?? "api",
      },
      { onConflict: "id", ignoreDuplicates: true },
    )
    .select("id");
  if (error) {
    // What the database refuses about the thought itself is the caller's to fix.
    if (/^(22|23)/.test(error.code ?? ""))
      throw new ApiError("bad_request", refusal(error.message));
    throw new ApiError("upstream_error", `Could not save the thought: ${error.message}`);
  }
  const thought = await readThought(caller, id);
  if (!thought)
    throw new ApiError("internal_error", "The thought was saved and could not be read back.");
  return { thought, created: (data?.length ?? 0) > 0 };
}

/** One page of `GET /thoughts`, and with `updated_since`, what went since then. */
export async function listThoughts(
  caller: Caller,
  query: ListThoughtsQuery,
): Promise<{ thoughts: ApiThought[]; deleted_ids: string[]; more: boolean }> {
  let rows = caller.supabase.from("fd_thoughts").select(THOUGHT_COLUMNS);
  rows = query.trash ? rows.not("deleted_at", "is", null) : rows.is("deleted_at", null);
  if (query.day) rows = rows.eq("local_date", query.day);
  if (query.pinned) rows = rows.eq("pinned", query.pinned === "true");
  if (query.has === "sketch") rows = rows.not("sketch_id", "is", null);
  if (query.tag) rows = rows.contains("tags", [query.tag.toLowerCase()]);
  // The words as they are: `%` and `_` mean themselves.
  if (query.q) rows = rows.ilike("body", `%${query.q.replace(/[\\%_]/g, "\\$&")}%`);
  if (query.place_id) rows = rows.eq("place_id", query.place_id);
  if (query.from) rows = rows.gte("local_date", query.from);
  if (query.to) rows = rows.lte("local_date", query.to);
  const ordered = query.updated_since
    ? rows.gt("updated_at", query.updated_since).order("updated_at").order("id")
    : query.trash
      ? rows.order("deleted_at", { ascending: false }).order("id", { ascending: false })
      : rows.order("written_at", { ascending: false }).order("id", { ascending: false });
  // One more than asked for says whether there are more.
  const { data, error } = await ordered.range(query.offset, query.offset + query.limit);
  if (error) throw new ApiError("upstream_error", `Could not read the thoughts: ${error.message}`);
  const found = (data ?? []) as unknown as Record<string, unknown>[];
  const deleted = new Set<string>();
  if (query.updated_since) {
    const [trashed, purged] = await Promise.all([
      caller.supabase.from("fd_thoughts").select("id").gt("deleted_at", query.updated_since),
      caller.supabase
        .from("fd_tombstones")
        .select("row_id")
        .eq("table_name", "fd_thoughts")
        .gt("deleted_at", query.updated_since),
    ]);
    const failed = trashed.error ?? purged.error;
    if (failed) throw new ApiError("upstream_error", `Could not read what went: ${failed.message}`);
    for (const row of trashed.data ?? []) deleted.add((row as { id: string }).id);
    for (const row of purged.data ?? []) deleted.add((row as { row_id: string }).row_id);
  }
  return {
    thoughts: found.slice(0, query.limit).map(toThought),
    deleted_ids: [...deleted].sort(),
    more: found.length > query.limit,
  };
}

interface OpAnswer {
  status: "applied" | "replayed" | "refused";
  code?: string;
  message?: string;
}
/** Applies operations as the caller, by the rules every device's writing goes by (spec 06). */
export async function applyOps(
  caller: Caller,
  ops: Record<string, unknown>[],
): Promise<OpAnswer[]> {
  const answers: OpAnswer[] = [];
  // The database takes a hundred at a time.
  for (let i = 0; i < ops.length; i += 100) {
    const sent = ops.slice(i, i + 100).map((op) => ({ op_id: uuidv7(), ...op }));
    const { data, error } = await caller.supabase.rpc("fd_apply_ops", { ops: sent });
    if (error) throw new ApiError("upstream_error", `Could not write: ${error.message}`);
    answers.push(...wordsFor<OpAnswer>(data, sent.length));
  }
  return answers;
}
/** The first refusal among the answers, as the caller's mistake or as nothing found. */
function refused(answers: OpAnswer[]): void {
  const no = answers.find((answer) => answer.status === "refused");
  if (!no) return;
  if (no.code === "P0002") throw new ApiError("not_found", no.message ?? "There is no such thing.");
  if (/^(22|23)/.test(no.code ?? "")) throw new ApiError("bad_request", refusal(no.message ?? ""));
  throw new ApiError("upstream_error", `The change was refused: ${no.message ?? no.code}`);
}

/** Changes a thought, or pins it, as an edit in the app would: the version before is kept. */
export async function editThought(
  caller: Caller,
  id: string,
  input: EditThoughtRequest,
): Promise<ApiThought> {
  const before = await readThought(caller, id);
  if (!before || before.deleted_at) throw new ApiError("not_found", "There is no such thought.");
  const { pinned, ...changes } = input;
  const ops: Record<string, unknown>[] = [];
  if (Object.keys(changes).length > 0)
    ops.push({ kind: "thought.edit", id, base_revision: before.revision, changes });
  if (pinned !== undefined && pinned !== before.pinned)
    ops.push({ kind: "thought.pin", id, pinned });
  if (ops.length > 0) refused(await applyOps(caller, ops));
  return (await readThought(caller, id)) as ApiThought;
}

/**
 * Throws a thought away: into the trash. One already there is left there; or, asked to, is
 * deleted for good. Only what is in the trash can be: there are two steps to losing a thought.
 */
export async function deleteThought(caller: Caller, id: string, forGood = false): Promise<void> {
  const before = await readThought(caller, id);
  if (!before) throw new ApiError("not_found", "There is no such thought.");
  if (forGood) {
    if (!before.deleted_at)
      throw new ApiError("conflict", "Only a thought in the trash can be deleted for good.");
    refused(await applyOps(caller, [{ kind: "thought.purge", id }]));
  } else if (!before.deleted_at) {
    refused(await applyOps(caller, [{ kind: "thought.delete", id }]));
  }
}

const found = async (caller: Caller, id: string): Promise<ApiThought> => {
  const thought = await readThought(caller, id);
  if (!thought) throw new ApiError("not_found", "There is no such thought.");
  return thought;
};

export async function restoreThought(caller: Caller, id: string): Promise<ApiThought> {
  const before = await found(caller, id);
  if (before.deleted_at) refused(await applyOps(caller, [{ kind: "thought.restore", id }]));
  return found(caller, id);
}

/** Says where a thought was written. One that already says is left as it is (spec 10). */
export async function locateThought(
  caller: Caller,
  id: string,
  at: { lat?: number; lng?: number; accuracy_m?: number; place_id?: string },
): Promise<ApiThought> {
  const before = await found(caller, id);
  if (before.lat !== null || before.place_id !== null)
    throw new ApiError("conflict", "The thought already says where it was written.");
  refused(
    await applyOps(caller, [
      {
        kind: "thought.locate",
        id,
        lat: round5(at.lat),
        lng: round5(at.lng),
        accuracy_m: at.accuracy_m ?? null,
        place_id: at.place_id ?? null,
      },
    ]),
  );
  return found(caller, id);
}

export async function unlocateThought(caller: Caller, id: string): Promise<ApiThought> {
  await found(caller, id);
  refused(await applyOps(caller, [{ kind: "thought.unlocate", id }]));
  return found(caller, id);
}

const readPlace = async (caller: Caller, id: string): Promise<ApiPlace> => {
  const { data, error } = await caller.supabase
    .from("fd_places")
    .select("id,name,lat,lng,source")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new ApiError("upstream_error", `Could not read the place: ${error.message}`);
  if (!data) throw new ApiError("not_found", "There is no such place.");
  return data as ApiPlace;
};

export async function createPlace(
  caller: Caller,
  input: { id?: string; name: string; lat?: number; lng?: number },
): Promise<ApiPlace> {
  if ((input.lat === undefined) !== (input.lng === undefined))
    throw new ApiError("bad_request", "Send both lat and lng, or neither.");
  const id = input.id ?? uuidv7();
  refused(
    await applyOps(caller, [
      {
        kind: "place.create",
        place: {
          id,
          name: input.name,
          lat: round5(input.lat),
          lng: round5(input.lng),
          source: "owner",
        },
      },
    ]),
  );
  return readPlace(caller, id);
}

export async function clearPlace(caller: Caller, id: string): Promise<ApiPlace> {
  refused(await applyOps(caller, [{ kind: "place.clear", id }]));
  return readPlace(caller, id);
}

// ── settings ───────────────────────────────────────────────────────────────
const DEFAULTS: ApiSettings = {
  theme: "system",
  lock_after_s: null,
  place: false,
  place_refine: false,
  weather: false,
};
export async function readSettings(caller: Caller): Promise<ApiSettings> {
  const { data, error } = await caller.supabase
    .from("fd_settings")
    .select(Object.keys(DEFAULTS).join(","))
    .maybeSingle();
  if (error) throw new ApiError("upstream_error", `Could not read the settings: ${error.message}`);
  // No row until a setting is first changed: the defaults are what the app shows then.
  return { ...DEFAULTS, ...((data ?? {}) as unknown as Partial<ApiSettings>) };
}
export async function changeSettings(
  caller: Caller,
  changes: Partial<ApiSettings>,
): Promise<ApiSettings> {
  refused(await applyOps(caller, [{ kind: "settings.set", changes }]));
  return readSettings(caller);
}

export async function readRevisions(
  caller: Caller,
  id: string,
): Promise<{ revision: number; body: string; written_at: string; replaced_at: string }[]> {
  if (!(await readThought(caller, id)))
    throw new ApiError("not_found", "There is no such thought.");
  const { data, error } = await caller.supabase
    .from("fd_thought_revisions")
    .select("revision,body,written_at,replaced_at")
    .eq("thought_id", id)
    .order("revision");
  if (error) throw new ApiError("upstream_error", `Could not read the versions: ${error.message}`);
  return (data ?? []).map((row) => ({
    revision: row.revision as number,
    body: row.body as string,
    written_at: moment(row.written_at) as string,
    replaced_at: moment(row.replaced_at) as string,
  }));
}

export interface ApiPlace {
  id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  source: string;
}
export async function listPlaces(caller: Caller): Promise<(ApiPlace & { thoughts: number })[]> {
  const [places, thoughts] = await Promise.all([
    caller.supabase.from("fd_places").select("id,name,lat,lng,source").order("name"),
    // How many thoughts at each: counted here, a page of ids at a time.
    (async () => {
      const counts = new Map<string, number>();
      for (let from = 0; ; from += 1000) {
        const { data, error } = await caller.supabase
          .from("fd_thoughts")
          .select("place_id")
          .not("place_id", "is", null)
          .is("deleted_at", null)
          .order("id")
          .range(from, from + 999);
        if (error) throw new ApiError("upstream_error", `Could not count: ${error.message}`);
        for (const row of data ?? [])
          counts.set(row.place_id as string, (counts.get(row.place_id as string) ?? 0) + 1);
        if ((data?.length ?? 0) < 1000) return counts;
      }
    })(),
  ]);
  if (places.error)
    throw new ApiError("upstream_error", `Could not read the places: ${places.error.message}`);
  return ((places.data ?? []) as ApiPlace[]).map((place) => ({
    ...place,
    thoughts: thoughts.get(place.id) ?? 0,
  }));
}

export async function renamePlace(caller: Caller, id: string, name: string): Promise<ApiPlace> {
  refused(await applyOps(caller, [{ kind: "place.rename", id, name }]));
  return readPlace(caller, id);
}

export async function readSketch(
  caller: Caller,
  id: string,
): Promise<{ id: string; aspect: "square" | "landscape" | "portrait"; data: string }> {
  const { data, error } = await caller.supabase
    .from("fd_sketches")
    .select("id,aspect,data")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new ApiError("upstream_error", `Could not read the sketch: ${error.message}`);
  if (!data) throw new ApiError("not_found", "There is no such sketch.");
  return data as { id: string; aspect: "square" | "landscape" | "portrait"; data: string };
}

/** What the database says of an operation that it refuses, in words that can be shown. */
export const plainly = (message: string): string =>
  /violates|relation "/.test(message) ? refusal(message) : message;
function refusal(message: string): string {
  if (/Unknown time zone/.test(message)) return message;
  if (/fd_thoughts_content_chk/.test(message)) return "A thought needs some text.";
  if (/fd_thoughts_body_chk/.test(message)) return "It is longer than 20,000 letters.";
  if (/fd_places_name_chk/.test(message)) return "A place needs a name.";
  return "The thought was refused by the database.";
}
