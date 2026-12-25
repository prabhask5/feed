// A server in memory that keeps the rules of the real one (the migrations): each
// operation applies once, every change takes the next seq, an edit keeps the version it
// replaced. The SQL tests hold the real one to the same rules; this one lets the device's
// side be tested without a database, and made to fail in the ways a network does. The demo's server
// is this one too (spec 18).
import { tagsOf } from "@feed/shared/tags";
import { localDate } from "@feed/shared/time";
import {
  type Op,
  type PlaceRow,
  type PromptRow,
  type Settings,
  type OpResult,
  type PullPage,
  type Revision,
  type ThoughtRow,
  type Transport,
  TransportError,
} from "./types.ts";

export class MemoryServer {
  seq = 0;
  thoughts = new Map<string, ThoughtRow>();
  sketches = new Map<string, { id: string; data?: string; aspect: string }>();
  places = new Map<string, PlaceRow & { seq: number }>();
  settings: (Partial<Settings> & { seq: number }) | undefined;
  /** The deck: a few built-in cards, and whatever the owner adds. */
  prompts = new Map<string, PromptRow & { seq: number }>(
    ["What can you hear right now?", "What was warm?"].map((text, i) => [
      `00000000-0000-4000-8000-00000000000${i}`,
      { id: `00000000-0000-4000-8000-00000000000${i}`, text, is_builtin: true, seq: 0 },
    ]),
  );
  revisions: Revision[] = [];
  tombstones: { table: string; id: string; seq: number }[] = [];
  applied = new Set<string>();
  /** Every operation that arrived, replays included, in order. */
  received: Op[] = [];
  /** How many calls of each kind were made. */
  calls = { apply: 0, pull: 0, pullInitial: 0 };

  /** What each answer waits for first: a server is never there at once. */
  slowly: (() => Promise<void>) | undefined;
  offline = false;
  signedOut = false;
  /** The next answer to `apply` is lost on the way back: the server did the work. */
  loseNextAnswer = false;
  /** The next thought that is sent is refused, for this reason. */
  refuseNext: string | undefined;
  /** `apply` is not accepted at all when one of the operations has this id. */
  poison: string | null = null;

  private stamp(row: ThoughtRow): ThoughtRow {
    const next = { ...row, seq: ++this.seq, updated_at: new Date().toISOString() };
    this.thoughts.set(next.id, next);
    return next;
  }

  private applyOne(op: Op): void {
    if (op.kind === "thought.create") {
      const t = op.thought;
      if (this.refuseNext) {
        const why = this.refuseNext;
        this.refuseNext = undefined;
        throw new Refusal("54000", why);
      }
      if (this.thoughts.has(t.id)) return;
      if (!Intl.supportedValuesOf("timeZone").includes(t.tz) && t.tz !== "UTC")
        throw new Refusal("22023", `Unknown time zone: ${t.tz}`);
      if (t.body.trim() === "" && !t.sketch_id)
        throw new Refusal("23514", "fd_thoughts_content_chk");
      const now = new Date().toISOString();
      this.stamp({
        sketch_id: null,
        lat: null,
        lng: null,
        accuracy_m: null,
        place_id: null,
        weather: null,
        reply_to: null,
        prompt_id: null,
        map_x: null,
        map_y: null,
        pinned: false,
        source: "app",
        ...t,
        local_date: localDate(Date.parse(t.written_at), t.tz),
        revision: 1,
        tags: tagsOf(t.body),
        created_at: now,
        updated_at: now,
        deleted_at: null,
        edit_conflict: false,
        seq: 0,
      });
      return;
    }
    if (op.kind === "sketch.create") {
      if (!this.sketches.has(op.sketch.id)) this.sketches.set(op.sketch.id, op.sketch);
      return;
    }
    if (op.kind === "place.create") {
      if (!op.place.name.trim()) throw new Refusal("23514", "fd_places_name_chk");
      if (!this.places.has(op.place.id))
        this.places.set(op.place.id, { ...op.place, seq: ++this.seq });
      return;
    }
    if (op.kind === "place.rename" || op.kind === "place.clear") {
      const place = this.places.get(op.id);
      if (!place) throw new Refusal("P0002", "There is no such place");
      if (op.kind === "place.rename") {
        if (!op.name.trim()) throw new Refusal("23514", "fd_places_name_chk");
        this.places.set(op.id, { ...place, name: op.name, source: "owner", seq: ++this.seq });
        return;
      }
      this.places.set(op.id, { ...place, lat: null, lng: null, seq: ++this.seq });
      for (const row of [...this.thoughts.values()]) {
        if (row.place_id === op.id && (row.lat !== null || row.lng !== null))
          this.stamp({ ...row, lat: null, lng: null, accuracy_m: null });
      }
      return;
    }
    if (op.kind === "prompt.create") {
      if (!op.prompt.text.trim()) throw new Refusal("23514", "fd_prompts_text_chk");
      if (!this.prompts.has(op.prompt.id))
        this.prompts.set(op.prompt.id, { ...op.prompt, is_builtin: false, seq: ++this.seq });
      return;
    }
    if (op.kind === "settings.set") {
      this.settings = { ...this.settings, ...op.changes, seq: ++this.seq };
      return;
    }
    if (op.kind === "thought.purge") {
      if (this.thoughts.has(op.id)) this.purge(op.id);
      return;
    }
    const row = this.thoughts.get(op.id);
    if (!row) throw new Refusal("P0002", "There is no such thought");
    if (op.kind === "thought.edit") {
      const next = { ...row, ...op.changes };
      const edited =
        next.body !== row.body ||
        next.written_at !== row.written_at ||
        (row.place_id !== null && next.place_id !== row.place_id) ||
        next.sketch_id !== row.sketch_id;
      if (edited)
        this.revisions.push({
          thought_id: row.id,
          revision: row.revision,
          body: row.body,
          written_at: row.written_at,
          replaced_at: new Date().toISOString(),
        });
      this.stamp({
        ...next,
        local_date: localDate(Date.parse(next.written_at), next.tz),
        tags: tagsOf(next.body),
        revision: row.revision + (edited ? 1 : 0),
        edit_conflict: row.edit_conflict || op.base_revision < row.revision,
      });
    } else if (op.kind === "thought.locate") {
      // Only a thought with no place yet: the same fix twice changes nothing.
      if (row.lat === null && row.lng === null && row.place_id === null) {
        const { lat, lng, accuracy_m, place_id } = op;
        this.stamp({ ...row, lat, lng, accuracy_m, place_id });
      }
    } else if (op.kind === "thought.unlocate") {
      if (row.lat !== null || row.lng !== null)
        this.stamp({ ...row, lat: null, lng: null, accuracy_m: null });
    } else if (op.kind === "thought.delete")
      this.stamp({ ...row, deleted_at: row.deleted_at ?? new Date().toISOString() });
    else if (op.kind === "thought.restore") this.stamp({ ...row, deleted_at: null });
    else this.stamp({ ...row, pinned: op.pinned });
  }

  /** A thought is purged from the trash. */
  purge(id: string): void {
    this.thoughts.delete(id);
    this.tombstones.push({ table: "fd_thoughts", id, seq: ++this.seq });
  }

  private async check(): Promise<void> {
    await this.slowly?.();
    if (this.offline) throw new TransportError("network", "offline");
    if (this.signedOut) throw new TransportError("auth", "signed out");
  }

  /** What a device talks to. */
  transport(): Transport {
    return {
      apply: async (ops) => {
        await this.check();
        this.calls.apply++;
        if (ops.length > 100)
          throw new TransportError("refused", "At most 100 operations at a time");
        if (this.poison && ops.some((op) => op.op_id === this.poison))
          throw new TransportError("refused", "The operation could not be read");
        const results: OpResult[] = [];
        for (const op of ops) {
          this.received.push(op);
          if (this.applied.has(op.op_id)) {
            results.push({ op_id: op.op_id, status: "replayed" });
            continue;
          }
          try {
            this.applyOne(op);
            this.applied.add(op.op_id);
            results.push({ op_id: op.op_id, status: "applied" });
          } catch (error) {
            if (!(error instanceof Refusal)) throw error;
            results.push({
              op_id: op.op_id,
              status: "refused",
              code: error.code,
              message: error.message,
            });
          }
        }
        if (this.loseNextAnswer) {
          this.loseNextAnswer = false;
          throw new TransportError("network", "the answer was lost");
        }
        return results;
      },
      pull: async (since, limit) => {
        await this.check();
        this.calls.pull++;
        const changed = [
          ...[...this.thoughts.values()]
            .filter((t) => t.seq > since)
            .map((t) => ({ seq: t.seq, thought: t })),
          ...this.tombstones.filter((t) => t.seq > since).map((t) => ({ seq: t.seq, gone: t })),
          ...[...this.places.values()]
            .filter((p) => p.seq > since)
            .map((p) => ({ seq: p.seq, place: p })),
          ...[...this.prompts.values()]
            .filter((p) => p.seq > since)
            .map((p) => ({ seq: p.seq, prompt: p })),
          ...(this.settings && this.settings.seq > since
            ? [{ seq: this.settings.seq, settings: this.settings }]
            : []),
        ]
          .sort((a, b) => a.seq - b.seq)
          .slice(0, limit);
        if (changed.length === 0) return { seq: since, more: false };
        const page: PullPage = {
          seq: changed.at(-1)!.seq,
          more: changed.length === limit,
          thoughts: [],
          tombstones: [],
          places: [],
          settings: [],
          prompts: [],
        };
        for (const change of changed) {
          if ("thought" in change) page.thoughts!.push(wire(change.thought));
          else if ("place" in change) page.places!.push(change.place);
          else if ("prompt" in change) page.prompts!.push(change.prompt);
          else if ("settings" in change) page.settings!.push(change.settings);
          else page.tombstones!.push(change.gone);
        }
        // As the real pull does: the sketches of those thoughts, without their strokes.
        page.sketches = (page.thoughts ?? []).flatMap((t) => {
          const sketch = t.sketch_id ? this.sketches.get(t.sketch_id) : undefined;
          return sketch ? [{ id: sketch.id, aspect: sketch.aspect as "square" }] : [];
        });
        return page;
      },
      pullInitial: async (before, limit) => {
        await this.check();
        this.calls.pullInitial++;
        const newest = [...this.thoughts.values()].sort((a, b) =>
          a.written_at === b.written_at
            ? a.id < b.id
              ? 1
              : -1
            : a.written_at < b.written_at
              ? 1
              : -1,
        );
        const from = before
          ? newest.filter(
              // (As instants: the same one may be written down in two ways.)
              (t) =>
                Date.parse(t.written_at) < Date.parse(before.written_at) ||
                (Date.parse(t.written_at) === Date.parse(before.written_at) && t.id < before.id),
            )
          : newest;
        const thoughts = from.slice(0, limit).map(wire);
        // The first page carries the small tables whole: among them the sketches, without their strokes.
        const sketches = [...this.sketches.values()].map(({ id, aspect }) => ({
          id,
          aspect: aspect as "square",
        }));
        return {
          thoughts,
          more: thoughts.length === limit,
          ...(before
            ? {}
            : {
                seq: this.seq,
                sketches,
                places: [...this.places.values()],
                prompts: [...this.prompts.values()],
                settings: this.settings ? [this.settings] : [],
              }),
        };
      },
    };
  }
}

class Refusal extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** A thought as Postgres writes it into JSON: its moments with an offset, not a `Z`. */
function wire(row: ThoughtRow): ThoughtRow {
  const moment = (value: string) =>
    value.replace(
      /(\.\d+)?Z$/,
      (_, ms: string | undefined) => `${ms && ms !== ".000" ? ms : ""}+00:00`,
    );
  return {
    ...row,
    written_at: moment(row.written_at),
    created_at: moment(row.created_at),
    updated_at: moment(row.updated_at),
    deleted_at: row.deleted_at && moment(row.deleted_at),
  };
}
