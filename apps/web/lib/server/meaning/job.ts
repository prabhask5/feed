// The meaning job (spec 14): reads thoughts with the embedding model and keeps what it makes
// of each, a batch at a time, never using more than its share of the processor. What it
// reads and where it writes are handed to it, so that its rules can be tested with no model
// and no database.

/** A thought to be read: its words, and the name of the place it was written at. */
export interface ToRead {
  id: string;
  user_id: string;
  body: string;
  place: string | null;
  revision: number;
}
export interface MeaningDb {
  /** Whether the owner has switched meaning on. */
  on(): Promise<boolean>;
  /** Thoughts with no embedding by this model of their present version. */
  waiting(model: string, limit: number): Promise<ToRead[]>;
  store(
    rows: {
      thought_id: string;
      user_id: string;
      model: string;
      revision: number;
      embedding: Float32Array;
    }[],
  ): Promise<void>;
}
export interface Embedder {
  embed(texts: string[]): Promise<Float32Array[]>;
}
export interface MeaningClock {
  now(): number;
  wait(ms: number): Promise<void>;
}

/** What the model is given for a thought: its words, and where it was written. */
export const textOf = (thought: Pick<ToRead, "body" | "place">): string =>
  thought.place ? `${thought.body}\n(${thought.place})` : thought.body;

export interface MeaningOptions {
  /** Thoughts read at a time. */
  batch: number;
  /** The share of the time the job may be working, from 0 to 1: after each batch it rests for the remainder. */
  cpu: number;
  /** How long one run may go on, in milliseconds; the next run takes up where it stopped. */
  budgetMs: number;
}
export const MEANING_DEFAULTS: MeaningOptions = { batch: 32, cpu: 0.5, budgetMs: 45_000 };

/** The model as the job knows it before it is in memory: its name, and how to load it. */
export interface ModelAtRest {
  name: string;
  /** Nothing when the model is not there (the lite image). */
  load(): Promise<Embedder | null>;
}

/**
 * One run: reads what is waiting until nothing is, or until its time is up. The model is
 * loaded only when there is something to read, so that with meaning off, or nothing to do,
 * no model is ever in memory. Says how many thoughts it read and whether more are waiting.
 */
export async function readThoughts(
  db: MeaningDb,
  model: ModelAtRest,
  clock: MeaningClock,
  options: MeaningOptions = MEANING_DEFAULTS,
): Promise<{ read: number; more: boolean; workedMs: number; restedMs: number } | null> {
  if (!(await db.on())) return null;
  const began = clock.now();
  let [read, workedMs, restedMs] = [0, 0, 0];
  let embedder: Embedder | null | undefined;
  for (;;) {
    const batch = await db.waiting(model.name, options.batch);
    if (batch.length === 0) return { read, more: false, workedMs, restedMs };
    embedder ??= await model.load();
    if (!embedder) return { read, more: true, workedMs, restedMs };
    const start = clock.now();
    const vectors = await embedder.embed(batch.map(textOf));
    await db.store(
      batch.map((thought, i) => ({
        thought_id: thought.id,
        user_id: thought.user_id,
        model: model.name,
        revision: thought.revision,
        embedding: vectors[i] as Float32Array,
      })),
    );
    read += batch.length;
    const worked = clock.now() - start;
    workedMs += worked;
    // The rest that keeps the work to its share: at a half, as long resting as working.
    const rest = Math.round(worked * (1 / Math.min(1, Math.max(0.05, options.cpu)) - 1));
    if (clock.now() - began + rest >= options.budgetMs)
      return { read, more: true, workedMs, restedMs };
    if (rest > 0) {
      await clock.wait(rest);
      restedMs += rest;
    }
  }
}

// ── the constellation ────────────────────────────────────────────────────────

/** An embedding as the map job is handed it. */
export interface Embedded {
  id: string;
  vector: Float32Array;
}
/** The atlas as it is kept: the sample's thoughts and where each is, with no vectors. */
export interface KeptAtlas {
  model: string;
  /** How many thoughts had been read when it was laid out. */
  thoughts: number;
  fittedAt: string;
  points: { id: string; x: number; y: number }[];
}
export interface MapDb {
  /** The owner whose thoughts are read, when meaning is on. */
  owner(): Promise<string | null>;
  /** How many of the owner's thoughts have an embedding. */
  embedded(owner: string): Promise<number>;
  atlas(owner: string): Promise<KeptAtlas | null>;
  keepAtlas(owner: string, atlas: Omit<KeptAtlas, "fittedAt">): Promise<KeptAtlas>;
  sample(owner: string, limit: number): Promise<Embedded[]>;
  vectors(ids: string[]): Promise<Embedded[]>;
  /** Thoughts not on the sheet as it was laid out at `since`. */
  unplaced(owner: string, since: string, limit: number): Promise<Embedded[]>;
  put(rows: { id: string; x: number; y: number }[]): Promise<void>;
}
export interface Layout {
  fit(sample: Embedded[]): Promise<{ id: string; x: number; y: number; vector: Float32Array }[]>;
  place(
    atlas: readonly { id: string; x: number; y: number; vector: Float32Array }[],
    vector: Float32Array,
  ): [number, number];
  size: number;
}

/** The atlas in hand, with its vectors: read once and kept while it is the one in the database. */
let inHand:
  | { fittedAt: string; points: { id: string; x: number; y: number; vector: Float32Array }[] }
  | undefined;
/** Forgets the atlas in hand (for tests, which change the database under the job). */
export const forgetAtlas = (): void => void (inHand = undefined);

/**
 * One run of the map: the sheet is laid out when there is none, or when twice as many
 * thoughts have been read as when it last was; then thoughts not yet on it are put on it,
 * with the same rests and the same time's worth as the reading. Says what it did.
 */
export async function mapThoughts(
  db: MapDb,
  layout: Layout,
  model: string,
  clock: MeaningClock,
  options: MeaningOptions = MEANING_DEFAULTS,
): Promise<{ fitted: boolean; placed: number; more: boolean } | null> {
  const owner = await db.owner();
  if (!owner) return null;
  const embedded = await db.embedded(owner);
  if (embedded === 0) return { fitted: false, placed: 0, more: false };
  const began = clock.now();
  let kept = await db.atlas(owner);
  let fitted = false;
  if (!kept || kept.model !== model || embedded >= kept.thoughts * 2) {
    const sample = await db.sample(owner, layout.size);
    const points = await layout.fit(sample);
    kept = await db.keepAtlas(owner, {
      model,
      thoughts: embedded,
      points: points.map(({ id, x, y }) => ({ id, x, y })),
    });
    inHand = { fittedAt: kept.fittedAt, points };
    fitted = true;
  }
  if (inHand?.fittedAt !== kept.fittedAt) {
    const where = new Map(kept.points.map((point) => [point.id, point]));
    const vectors = await db.vectors(kept.points.map((point) => point.id));
    inHand = {
      fittedAt: kept.fittedAt,
      // A thought of the sample that has since gone is no longer a landmark.
      points: vectors.flatMap(({ id, vector }) => {
        const at = where.get(id);
        return at ? [{ id, x: at.x, y: at.y, vector }] : [];
      }),
    };
  }
  let placed = 0;
  for (;;) {
    const batch = await db.unplaced(owner, kept.fittedAt, 500);
    if (batch.length === 0) return { fitted, placed, more: false };
    const start = clock.now();
    const atlas = inHand.points;
    await db.put(
      batch.map(({ id, vector }) => {
        const [x, y] = layout.place(atlas, vector);
        return { id, x, y };
      }),
    );
    placed += batch.length;
    const worked = clock.now() - start;
    const rest = Math.round(worked * (1 / Math.min(1, Math.max(0.05, options.cpu)) - 1));
    if (clock.now() - began + rest >= options.budgetMs) return { fitted, placed, more: true };
    if (rest > 0) await clock.wait(rest);
  }
}
