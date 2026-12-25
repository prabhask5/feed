// What goes over the wire between this device and the owner's Supabase, counted where it passes: in
// the worker that syncs (spec 24). It is a few assignments for each request, it holds no thought and
// no address beyond a path, and it is gone with the worker. Settings → Connection looks at it.
import type { OpResult, Transport } from "./types.ts";

/** One request, as it went. */
export interface Asked {
  /** Counts them, so that whoever draws them knows which are new. */
  n: number;
  /** Epoch milliseconds. */
  at: number;
  method: string;
  /** Without the host, and without what was asked for. */
  path: string;
  /** HTTP status, or 0 when there was no answer. */
  status: number;
  /** Until the answer began. */
  ms: number;
}

export interface WireState {
  since: number;
  requests: number;
  failed: number;
  /** Bytes, as they are before a server or a browser packs them. */
  sent: number;
  received: number;
  /** The last of them, oldest first. */
  recent: Asked[];
  /** The last that went wrong, with why, oldest first. */
  errors: (Asked & { why: string })[];
  /** What the server tells by itself. */
  live: { on: boolean; changes: number; last: number; drops: number };
  /** Changes made here, that the server took or refused. */
  ops: { sent: number; last: number; refused: number };
}

const RECENT = 40;
const ERRORS = 8;

export class Wire {
  private state: WireState = {
    since: Date.now(),
    requests: 0,
    failed: 0,
    sent: 0,
    received: 0,
    recent: [],
    errors: [],
    live: { on: false, changes: 0, last: 0, drops: 0 },
    ops: { sent: 0, last: 0, refused: 0 },
  };

  /** Everything so far. A copy: it is sent to a page. */
  look(): WireState {
    return structuredClone(this.state);
  }

  /** Notes a request that is over, or has been given up. */
  note(asked: Omit<Asked, "n">, bytes: { sent: number; received: number }, why = ""): void {
    const { state } = this;
    const entry = { ...asked, n: ++state.requests };
    state.sent += bytes.sent;
    state.received += bytes.received;
    state.recent = [...state.recent, entry].slice(-RECENT);
    if (asked.status > 0 && asked.status < 400) return;
    state.failed++;
    state.errors = [...state.errors, { ...entry, why }].slice(-ERRORS);
  }

  /** A `fetch` whose requests are counted. */
  counted(fetcher: typeof fetch): typeof fetch {
    return async (input, init) => {
      const from = performance.now();
      const asked = {
        at: Date.now(),
        method: (init?.method ?? "GET").toUpperCase(),
        path: new URL(input instanceof Request ? input.url : input, globalThis.location?.href)
          .pathname,
      };
      const sent = typeof init?.body === "string" ? new Blob([init.body]).size : 0;
      const ms = () => Math.round(performance.now() - from);
      let answer: Response;
      try {
        answer = await fetcher(input, init);
      } catch (error) {
        this.note(
          { ...asked, status: 0, ms: ms() },
          { sent, received: 0 },
          error instanceof Error && error.name === "AbortError" ? "given up" : "no answer",
        );
        throw error;
      }
      this.note({ ...asked, status: answer.status, ms: ms() }, { sent, received: 0 }, "");
      // (Some browsers give an empty body to an answer that may not have one.)
      if (!answer.body || [204, 205, 304].includes(answer.status)) return answer;
      // How much it is, is known as it is read: many servers do not say it before.
      const { state } = this;
      const body = answer.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(piece, on) {
            state.received += piece.byteLength;
            on.enqueue(piece);
          },
        }),
      );
      return new Response(body, answer);
    };
  }

  /** What the live channel does: it opens, it is lost, or it tells of a change. */
  heard = (what: "open" | "lost" | "change"): void => {
    const { live } = this.state;
    if (what === "change") {
      live.changes++;
      live.last = Date.now();
      return;
    }
    if (what === "lost" && live.on) live.drops++;
    live.on = what === "open";
  };

  /** A way to the server whose changes are counted as it answers for them. */
  over(transport: Transport): Transport {
    return {
      ...transport,
      apply: async (ops) => {
        const results = await transport.apply(ops);
        this.took(results);
        return results;
      },
    };
  }

  private took(results: OpResult[]): void {
    const { ops } = this.state;
    for (const { status } of results) {
      if (status === "refused") ops.refused++;
      else ops.sent++;
    }
    if (results.length > 0) ops.last = Date.now();
  }
}
