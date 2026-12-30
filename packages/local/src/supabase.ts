// How the device talks to the owner's Supabase: the three RPCs of sync, over PostgREST, as
// the signed-in owner. Row level security is what guards the data; this only carries it.
import { type Op, type OpResult, type PullPage, type Transport, TransportError } from "./types.ts";

/** Where the Supabase is, and a token that is good for a while. */
export interface Access {
  url: string;
  anonKey: string;
  token: string;
  /** Epoch seconds. */
  expiresAt: number;
}

/** Gives the current access, or null when nobody is signed in. `fresh`: the one in hand was refused. */
export type GetAccess = (fresh: boolean) => Promise<Access | null>;

/** The longest a request of the sync may take: a hundred thoughts with drawings, on a slow line. */
const REQUEST_MS = 60_000;

/**
 * A `fetch` whose every request ends. A request that was under way when the network went, or
 * changed from Wi-Fi to mobile, can stay unanswered for ever; the engine does one thing at a
 * time, so it would wait for that one until the app was opened again, with the outbox full.
 * `cut` ends what is under way now: the network is known to have gone.
 */
export function mortal(
  fetcher: typeof fetch = fetch,
  ms = REQUEST_MS,
): { fetch: typeof fetch; cut: () => void } {
  const underway = new Set<AbortController>();
  return {
    fetch: (input, init) => {
      const ends = new AbortController();
      underway.add(ends);
      // The limit is for the answer's body too, so it is not lifted when the headers are in.
      // Ending a request that is over does nothing.
      setTimeout(() => {
        underway.delete(ends);
        ends.abort();
      }, ms);
      return fetcher(input, { ...init, signal: ends.signal });
    },
    cut: () => {
      for (const ends of underway) ends.abort();
      underway.clear();
    },
  };
}

export function supabaseTransport(access: GetAccess, fetcher: typeof fetch = fetch): Transport {
  async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const now = await access(attempt > 0);
      if (!now) throw new TransportError("auth", "Nobody is signed in.");
      let res: Response;
      try {
        res = await fetcher(`${now.url}/rest/v1/rpc/${name}`, {
          method: "POST",
          headers: {
            apikey: now.anonKey,
            Authorization: `Bearer ${now.token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(args),
        });
      } catch {
        throw new TransportError("network", "The server cannot be reached.");
      }
      if (res.ok) return (await res.json()) as T;
      // A token that has run out, once: ask for another. Twice: nobody is signed in.
      if (res.status === 401 || res.status === 403) {
        if (attempt === 0) continue;
        throw new TransportError("auth", "The session has ended.");
      }
      const message = await res.text().then(
        (text) => (JSON.parse(text) as { message?: string }).message ?? text,
        () => `HTTP ${res.status}`,
      );
      // The server is unwell or busy: later. Anything else is about what was sent.
      throw new TransportError(
        res.status >= 500 || res.status === 429 || res.status === 408 ? "network" : "refused",
        message,
      );
    }
  }
  return {
    apply: (ops: Op[]) => rpc<OpResult[]>("fd_apply_ops", { ops }),
    pull: (since, limit) => rpc<PullPage>("fd_pull", { since_seq: since, lim: limit }),
    pullInitial: (before, limit) =>
      rpc<PullPage>("fd_pull_initial", {
        before_written_at: before?.written_at ?? null,
        before_id: before?.id ?? null,
        lim: limit,
      }),
  };
}

/** How often the device asks for changes while it listens, whatever the channel has said. */
export const QUIET_PULL_MS = 30_000;

/** What Supabase tells of as it changes. The first of them always was. */
const LIVE_TABLES = ["fd_thoughts", "fd_places", "fd_settings"];

/**
 * Listens for changes on the server (Supabase Realtime, a Phoenix channel over a WebSocket)
 * and calls back when there is one. What changed is not read from the message: the device
 * pulls, so that there is one way in for data. Returns how to stop.
 */
export function listen(
  access: GetAccess,
  onChange: () => void,
  Socket: typeof WebSocket = WebSocket,
  /** Told how the channel is, and of each change it carries. */
  heard: (what: "open" | "lost" | "change") => void = () => {},
): () => void {
  let socket: WebSocket | undefined;
  let beat: ReturnType<typeof setInterval> | undefined;
  let again: ReturnType<typeof setTimeout> | undefined;
  let renew: ReturnType<typeof setTimeout> | undefined;
  let wanted = true;
  let failures = 0;
  let ref = 0;
  let tables = LIVE_TABLES;

  const retry = () => {
    clearInterval(beat);
    if (!wanted) return;
    again = setTimeout(() => void connect(), Math.min(1000 * 2 ** failures++, 60_000));
  };
  async function connect() {
    const now = await access(false).catch(() => null);
    if (!wanted) return;
    if (!now) return retry();
    const ws = new Socket(
      `${now.url.replace(/^http/, "ws")}/realtime/v1/websocket?apikey=${encodeURIComponent(now.anonKey)}&vsn=1.0.0`,
    );
    socket = ws;
    const send = (topic: string, event: string, payload: unknown) =>
      ws.send(JSON.stringify({ topic, event, payload, ref: String(++ref) }));
    ws.onopen = () => {
      send("realtime:feed", "phx_join", {
        config: {
          postgres_changes: tables.map((table) => ({ event: "*", schema: "public", table })),
        },
        access_token: now.token,
      });
      beat = setInterval(() => send("phoenix", "heartbeat", {}), 25_000);
    };
    ws.onmessage = (message) => {
      const { event, payload } = JSON.parse(String(message.data)) as {
        event: string;
        payload?: { status?: string };
      };
      // A change; or the subscription is in place, which takes a few seconds in which a
      // change may have gone by.
      if (event === "postgres_changes") heard("change");
      // (Not the answer to the join, which comes also where the subscription then fails: each device
      // would begin anew every second for as long as that lasts.)
      if (event === "system" && payload?.status === "ok") {
        failures = 0;
        heard("open");
      }
      if (event === "postgres_changes" || (event === "system" && payload?.status === "ok"))
        onChange();
      // The server could not set the subscription up: a channel that is joined and hears
      // nothing. Start again.
      else if (event === "system" && payload?.status === "error") {
        // One that it does not tell of (tables from before 0014) keeps all of them quiet: next
        // the one it always did, and after that all again, as it may have been something else.
        tables = tables === LIVE_TABLES ? LIVE_TABLES.slice(0, 1) : LIVE_TABLES;
        ws.close();
      }
      // The channel was closed from the other end (a token that ran out): start again.
      else if (event === "phx_close" || event === "phx_error") ws.close();
    };
    ws.onclose = () => {
      heard("lost");
      retry();
    };
    ws.onerror = () => ws.close();
    // A token lasts an hour; the channel is rejoined with a new one before that.
    clearTimeout(renew);
    renew = setTimeout(
      () => {
        tables = LIVE_TABLES;
        ws.close();
      },
      Math.max(60_000, (now.expiresAt - 120) * 1000 - Date.now()),
    );
  }
  void connect();
  // The channel is a hint, not a promise: a change it did not carry is found by asking,
  // every so often, for as long as the server is listened to.
  const ask = setInterval(onChange, QUIET_PULL_MS);
  return () => {
    wanted = false;
    clearInterval(ask);
    clearInterval(beat);
    clearTimeout(again);
    clearTimeout(renew);
    const ws = socket;
    if (!ws) return;
    heard("lost");
    ws.onclose = null;
    ws.onmessage = null;
    // A socket still on its way is left to arrive and then closed: closing it before it is
    // open is, to a browser, an error worth writing down.
    if (ws.readyState === ws.CONNECTING) ws.onopen = () => ws.close();
    else ws.close();
  };
}
