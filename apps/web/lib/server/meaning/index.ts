// Meaning in the server (spec 14): the one loaded model, the database as the job needs it,
// and the questions the app asks (how far the reading has come, what is near a thought,
// what is near some words). Off, none of it loads the model or asks the database for more
// than the owner's switch.
import { MIGRATIONS } from "@feed/db";
import type { Caller } from "../auth";
import { ApiError } from "../http";
import { runSql } from "../setup";
import type { Db } from "../supabase";
import { type LoadedModel, loadModel, modelAt } from "./embed";
import type { MeaningDb, ModelAtRest, ToRead } from "./job";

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
      return (data as { meaning: boolean } | null)?.meaning ?? false;
    },
    /** Whether the table of embeddings is there: pgvector may have been added since the migration ran. */
    ready: async () => {
      const there = async () =>
        !(await db.from("fd_embeddings").select("thought_id").limit(1)).error;
      if (await there()) return true;
      const migration = MIGRATIONS.find((each) => each.name.includes("meaning"));
      if (!migration) return false;
      // The migration is written to be run again; with no way in to run it, meaning waits.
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
