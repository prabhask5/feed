// Meaning in the server (spec 14): the one loaded model, the database as the job needs it,
// and the questions the app asks (how far the reading has come, what is near a thought,
// what is near some words). Off, none of it loads the model or asks the database for more
// than the owner's switch.
import { MIGRATIONS } from "@feed/db";
import { MAP_ROW } from "@feed/shared/constellation";
import type { Caller } from "../auth";
import { ApiError } from "../http";
import { runSql } from "../setup";
import type { Db } from "../supabase";
import { type LoadedModel, loadModel, modelAt } from "./embed";
import type { Embedded, KeptAtlas, Layout, MapDb, MeaningDb, ModelAtRest, ToRead } from "./job";
import { ATLAS_SIZE, fitAtlas, kept, place } from "./map";

/** The model stays in memory this long after it was last used, and is then let go. */
const IDLE_MS = 10 * 60_000;
let loaded:
  { model: Promise<LoadedModel | null>; timer?: ReturnType<typeof setTimeout> } | undefined;

/** Whether a model is in memory now (for the test that with meaning off there is none). */
const modelInMemory = (): boolean => loaded !== undefined;

/** The model, loaded if it is not: one for the job and the questions alike. */
function theModel(): Promise<LoadedModel | null> {
  loaded ??= { model: loadModel() };
  clearTimeout(loaded.timer);
  const mine = loaded;
  mine.timer = setTimeout(() => {
    if (loaded === mine) loaded = undefined;
    void mine.model.then((model) => model?.close()).catch(() => undefined);
  }, IDLE_MS);
  mine.timer.unref();
  return mine.model;
}

/** Lets the model go now: meaning has been switched off, and off means none in memory. */
function letGo(): void {
  const mine = loaded;
  if (!mine) return;
  loaded = undefined;
  clearTimeout(mine.timer);
  void mine.model.then((model) => model?.close()).catch(() => undefined);
}

/** The model as the job knows it before it is in memory. Nothing in the lite image. */
export function modelAtRest(): ModelAtRest | null {
  const manifest = modelAt();
  return manifest ? { name: manifest.name, load: theModel } : null;
}

/** A vector as pgvector reads one. */
const asVector = (vector: Float32Array): string =>
  `[${Array.from(vector, (x) => x.toFixed(6)).join(",")}]`;

/** The database as the meaning job needs it, through the service role. */
export function meaningDb(db: Db): MeaningDb & { ready(): Promise<boolean> } {
  return {
    on: async () => {
      const { data, error } = await db.from("fd_settings").select("meaning").limit(1).maybeSingle();
      if (error) throw new Error(error.message);
      const on = (data as { meaning: boolean } | null)?.meaning ?? false;
      // The job looks every minute: within one of being switched off, no model is in memory.
      if (!on) letGo();
      return on;
    },
    /** Whether the table of embeddings is there: pgvector may have been added since the migration ran. */
    ready: async () => {
      const there = async () =>
        !(await db.from("fd_embeddings").select("thought_id").limit(1)).error;
      if (await there()) return true;
      // The migrations are written to be run again; with no way in to run them, meaning waits.
      for (const migration of MIGRATIONS.filter((each) => each.name.includes("meaning")))
        await runSql(migration.sql).catch(() => null);
      // PostgREST is told that there are new tables and functions.
      await runSql("notify pgrst, 'reload schema'").catch(() => null);
      return there();
    },
    waiting: async (model, limit) => {
      const { data, error } = await db.rpc("fd_meaning_todo", { model_name: model, lim: limit });
      if (error) throw new Error(error.message);
      return (data ?? []) as ToRead[];
    },
    store: async (rows) => {
      const { error } = await db.from("fd_embeddings").upsert(
        rows.map((row) => ({
          thought_id: row.thought_id,
          user_id: row.user_id,
          model: row.model,
          revision: row.revision,
          embedding: asVector(row.embedding),
          embedded_at: new Date().toISOString(),
        })),
        { onConflict: "thought_id" },
      );
      if (error) throw new Error(error.message);
    },
  };
}

/** A vector as pgvector writes one. */
const fromVector = (text: string): Float32Array => Float32Array.from(JSON.parse(text) as number[]);
const embeddedRows = (rows: unknown): Embedded[] =>
  ((rows ?? []) as { thought_id: string; embedding: string }[]).map((row) => ({
    id: row.thought_id,
    vector: fromVector(row.embedding),
  }));

/** The database as the map job needs it, through the service role. */
export function mapDb(db: Db): MapDb {
  const must = <T>(answer: { data: T; error: { message: string } | null }): T => {
    if (answer.error) throw new Error(answer.error.message);
    return answer.data;
  };
  const atlasOf = (row: {
    model: string;
    thoughts: number;
    points: KeptAtlas["points"];
    fitted_at: string;
  }): KeptAtlas => ({
    model: row.model,
    thoughts: row.thoughts,
    points: row.points,
    fittedAt: row.fitted_at,
  });
  return {
    owner: async () =>
      (
        must(
          await db.from("fd_settings").select("user_id").eq("meaning", true).limit(1).maybeSingle(),
        ) as { user_id: string } | null
      )?.user_id ?? null,
    embedded: async (owner) => {
      const { count, error } = await db
        .from("fd_embeddings")
        .select("thought_id", { count: "exact", head: true })
        .eq("user_id", owner);
      if (error) throw new Error(error.message);
      return count ?? 0;
    },
    atlas: async (owner) => {
      const row = must(
        await db
          .from("fd_map_atlas")
          .select("model, thoughts, points, fitted_at")
          .eq("user_id", owner)
          .maybeSingle(),
      );
      return row ? atlasOf(row as Parameters<typeof atlasOf>[0]) : null;
    },
    keepAtlas: async (owner, atlas) =>
      atlasOf(
        must(
          await db
            .from("fd_map_atlas")
            .upsert(
              {
                user_id: owner,
                model: atlas.model,
                thoughts: atlas.thoughts,
                points: atlas.points,
                fitted_at: new Date().toISOString(),
              },
              { onConflict: "user_id" },
            )
            .select("model, thoughts, points, fitted_at")
            .single(),
        ) as Parameters<typeof atlasOf>[0],
      ),
    sample: async (owner, limit) =>
      embeddedRows(must(await db.rpc("fd_map_sample", { owner, lim: limit }))),
    vectors: async (ids) => embeddedRows(must(await db.rpc("fd_map_vectors", { ids }))),
    unplaced: async (owner, since, limit) =>
      embeddedRows(must(await db.rpc("fd_map_unplaced", { owner, since, lim: limit }))),
    put: async (rows) => void must(await db.rpc("fd_map_place", { rows })),
  };
}

/** The layout as the job uses it: UMAP for the sample, and the rest placed among it. */
export const layout: Layout = {
  size: ATLAS_SIZE,
  fit: async (sample) => fitAtlas(sample),
  place: (atlas, vector) => {
    const [x, y] = place(atlas, vector);
    return [kept(x), kept(y)];
  },
};

/** The sheet for a device (spec 14): every placed thought as 22 bytes, its id, where it is, and its day. */
export async function mapFile(
  caller: Caller,
): Promise<{ bytes: Uint8Array; count: number; fittedAt: string | null }> {
  await mustBeOn(caller);
  const { data: status } = await caller.supabase.rpc("fd_map_status");
  const pages: [string, number, number, number][][] = [];
  let after: string | null = null;
  for (;;) {
    const { data, error } = await caller.supabase.rpc("fd_map_page", { after, lim: 20_000 });
    if (error) throw new ApiError("upstream_error", `Could not read the sheet: ${error.message}`);
    const page = (data ?? []) as [string, number, number, number][];
    if (page.length === 0) break;
    pages.push(page);
    after = (page.at(-1) as [string, number, number, number])[0];
    if (page.length < 20_000) break;
  }
  const count = pages.reduce((sum, page) => sum + page.length, 0);
  const bytes = new Uint8Array(count * MAP_ROW);
  const view = new DataView(bytes.buffer);
  let at = 0;
  for (const page of pages)
    for (const [id, x, y, day] of page) {
      const hex = id.replaceAll("-", "");
      for (let i = 0; i < 16; i++) bytes[at + i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
      // Where it is, from -1 to 1, in sixteen bits each; its day, counted from 1970.
      view.setInt16(at + 16, Math.round(x * 32767), true);
      view.setInt16(at + 18, Math.round(y * 32767), true);
      view.setUint16(at + 20, Math.max(0, Math.min(65535, day)), true);
      at += MAP_ROW;
    }
  return {
    bytes,
    count,
    fittedAt: (status as { fitted_at: string | null } | null)?.fitted_at ?? null,
  };
}

export interface MeaningStatus {
  /** The owner's switch. */
  on: boolean;
  /** Whether this server can read thoughts at all, and if not, why. */
  available: boolean;
  reason?: "no-model" | "no-pgvector";
  model?: string;
  /** Thoughts with words, and how many of them have been read. */
  thoughts: number;
  embedded: number;
  /** Whether the model is in this server's memory now. Off, it never is. */
  loaded: boolean;
}

/** How meaning stands, for Settings. Never loads the model. */
export async function meaningStatus(caller: Caller): Promise<MeaningStatus> {
  const manifest = modelAt();
  const { data: settings } = await caller.supabase
    .from("fd_settings")
    .select("meaning")
    .limit(1)
    .maybeSingle();
  const on = (settings as { meaning: boolean } | null)?.meaning ?? false;
  // Switched off since it was last used: the model is not kept for its ten minutes.
  if (!on) letGo();
  const loaded = modelInMemory();
  if (!manifest)
    return { on, available: false, reason: "no-model", thoughts: 0, embedded: 0, loaded };
  const { data, error } = await caller.supabase.rpc("fd_meaning_status");
  if (error)
    return {
      on,
      available: false,
      reason: "no-pgvector",
      model: manifest.name,
      thoughts: 0,
      embedded: 0,
      loaded,
    };
  const counts = data as { thoughts: number; embedded: number };
  return {
    on,
    available: true,
    model: manifest.name,
    thoughts: counts.thoughts,
    embedded: counts.embedded,
    loaded,
  };
}

async function mustBeOn(caller: Caller): Promise<void> {
  const status = await meaningStatus(caller);
  if (!status.available)
    throw new ApiError(
      "conflict",
      status.reason === "no-model"
        ? "This server has no embedding model (the lite image)."
        : "The database has no pgvector.",
    );
  if (!status.on) throw new ApiError("conflict", "Meaning is switched off.");
}

export interface Near {
  id: string;
  /** From 0 (the same) upwards: the cosine distance. */
  distance: number;
}

/** The thoughts nearest in meaning to one thought, from other days. */
export async function related(caller: Caller, id: string, k: number): Promise<Near[]> {
  await mustBeOn(caller);
  const { data, error } = await caller.supabase.rpc("fd_related", { target: id, k });
  if (error) throw new ApiError("upstream_error", `Could not ask what is near: ${error.message}`);
  return (data ?? []) as Near[];
}

/** The thoughts nearest in meaning to some words. The words are read by the model here, and go nowhere. */
export async function searchMeaning(caller: Caller, text: string, k: number): Promise<Near[]> {
  await mustBeOn(caller);
  const model = await theModel();
  if (!model)
    throw new ApiError("conflict", "This server has no embedding model (the lite image).");
  const [vector] = await model.embed([text]);
  const { data, error } = await caller.supabase.rpc("fd_search_meaning", {
    query: asVector(vector as Float32Array),
    k,
  });
  if (error) throw new ApiError("upstream_error", `Could not ask what is near: ${error.message}`);
  return (data ?? []) as Near[];
}
