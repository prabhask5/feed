// What the device keeps. A thought is the server's row (spec 04), column for column, so that
// what is on the device can be read without this app.

export interface ThoughtRow {
  id: string;
  body: string;
  sketch_id: string | null;
  /** ISO 8601 in UTC with milliseconds, so that the text sorts as the moments do. */
  written_at: string;
  tz: string;
  local_date: string;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  place_id: string | null;
  weather: unknown;
  reply_to: string | null;
  prompt_id: string | null;
  map_x: number | null;
  map_y: number | null;
  pinned: boolean;
  source: string;
  revision: number;
  tags: string[];
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  /** Edited on two devices that had not heard of each other; both versions are kept. */
  edit_conflict: boolean;
  /** The server's seq of this version. 0 until the server has it. */
  seq: number;
  /**
   * The device's own: the page the thought is on (its `local_date`) while it is not in the
   * trash, and nothing while it is. It is what the feed reads a page by.
   */
  page?: string;
}

/** What may be changed about a thought after it is written. */
export type ThoughtChanges = Partial<
  Pick<
    ThoughtRow,
    "body" | "written_at" | "tz" | "lat" | "lng" | "accuracy_m" | "place_id" | "sketch_id"
  >
>;

/** One change, as it is sent to the server (`fd_apply_ops`). */
export type Op = { op_id: string } & (
  | {
      kind: "thought.create";
      thought: Partial<ThoughtRow> & Pick<ThoughtRow, "id" | "body" | "written_at" | "tz">;
    }
  | { kind: "thought.edit"; id: string; base_revision: number; changes: ThoughtChanges }
  | { kind: "thought.delete"; id: string }
  | { kind: "thought.restore"; id: string }
  | { kind: "thought.pin"; id: string; pinned: boolean }
  /** A drawing, sent before the thought that carries it. */
  | { kind: "sketch.create"; sketch: SketchRow }
  /** For good: out of the trash and off every device. */
  | { kind: "thought.purge"; id: string }
);

/** A drawing as it is kept: its strokes, encoded (spec 09), and the shape of its sheet. */
export interface SketchRow {
  id: string;
  /** Left out when the device knows of the sketch and has not fetched its strokes yet. */
  data?: string;
  aspect: "square" | "landscape" | "portrait";
}

/** A version of a thought that an edit replaced, as the server keeps it. */
export interface Revision {
  thought_id: string;
  revision: number;
  body: string;
  written_at: string;
  /** When it was replaced. */
  replaced_at: string;
}

/** An operation waiting to be sent, in the order it was made. */
export interface OutboxEntry {
  n: number;
  op: Op;
  /** The thought it is about. */
  target: string;
  at: string;
}

/** An operation the server refused. It is kept, with the reason, until the owner decides. */
export interface DeadLetter extends OutboxEntry {
  code: string;
  message: string;
  refused_at: string;
}

export interface OpResult {
  op_id: string;
  status: "applied" | "replayed" | "refused";
  code?: string;
  message?: string;
}

/** A page of a pull: by seq, or (first sync) of thoughts from the newest back. */
export interface PullPage {
  seq?: number;
  more: boolean;
  thoughts?: ThoughtRow[];
  /** Sketches come without their strokes, which are fetched when a sketch is looked at. */
  sketches?: SketchRow[];
  places?: { id: string }[];
  prompts?: { id: string }[];
  settings?: Record<string, unknown>[];
  tombstones?: { table: string; id: string }[];
}

/** How a device talks to the server. The app's is Supabase; the tests' is a server in memory. */
export interface Transport {
  apply(ops: Op[]): Promise<OpResult[]>;
  pull(since: number, limit: number): Promise<PullPage>;
  pullInitial(before: { written_at: string; id: string } | null, limit: number): Promise<PullPage>;
}

/** Why a call to the server failed, when it is not about what was sent. */
export class TransportError extends Error {
  /** `network`: try again later. `auth`: nobody is signed in. `refused`: the call itself was not accepted. */
  readonly kind: "network" | "auth" | "refused";
  constructor(kind: TransportError["kind"], message: string) {
    super(message);
    this.name = "TransportError";
    this.kind = kind;
  }
}

/** What the app shows about sync, read from the store. */
export interface SyncStatus {
  /** Operations not yet sent. */
  unsent: number;
  /** Operations the server refused. */
  refused: number;
  /** A first sync is still bringing older pages. */
  unpacking: boolean;
  /** There are operations to send and nobody is signed in. */
  signedOut: boolean;
}
