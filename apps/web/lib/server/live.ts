// Telling clients of the API that something has changed (spec 22): `GET /live`. The server listens to
// Supabase once, however many ask, and passes on that there is something to pull and up to which seq.
// Never what: there is one way in for data, and it is the pull.
import { listen } from "@feed/local/supabase";
import { serverAccess, serverClient } from "./auth";
import { ApiError } from "./http";

/** Changes that come together are told together. */
export const TOGETHER_MS = 50;
/** Realtime may miss one, and does not carry every table: the newest seq is looked at besides. */
export const LOOK_EVERY_MS = 3_000;
/** A phone that changes from Wi-Fi to mobile is back in a moment: what listens is kept for it. */
export const LINGER_MS = 30_000;
/** One owner has a few devices. More than this is something that does not hang up. */
const AT_MOST = 20;

/** What the hub is made of, so that a test can play the database and Realtime. */
export interface Around {
  /** The newest seq after this one, or the same when nothing changed. */
  newest: (since: number | null) => Promise<number>;
  /** Listens for hints that something changed. Gives how to stop. */
  hints: (hint: () => void) => () => void;
}
type Tell = (seq: number) => void;

/** One look at the database and one ear on Realtime, for everybody who asked. */
export class Hub {
  private readonly around: Around;
  private readonly tells = new Set<Tell>();
  private seq: number | null = null;
  private looking: Promise<void> | undefined;
  private more = false;
  private soon: ReturnType<typeof setTimeout> | undefined;
  private leaving: ReturnType<typeof setTimeout> | undefined;
  private stop: (() => void) | undefined;

  constructor(around: Around) {
    this.around = around;
  }

  /** Everything after the seq this gives is told of, until what it gives with it is called. */
  async join(tell: Tell): Promise<{ seq: number; leave: () => void }> {
    if (this.tells.size >= AT_MOST)
      throw new ApiError("rate_limited", "Too many are listening already.", 30);
    // (Before the first wait: whoever comes meanwhile is counted, and nobody closes up.)
    this.tells.add(tell);
    clearTimeout(this.leaving);
    const leave = () => {
      if (!this.tells.delete(tell) || this.tells.size > 0) return;
      clearTimeout(this.leaving);
      this.leaving = setTimeout(() => this.close(), LINGER_MS);
      this.leaving.unref?.();
    };
    this.stop ??= this.open();
    try {
      // What was found a moment ago may be behind by now.
      await this.look();
    } catch (error) {
      leave();
      throw error;
    }
    return { seq: this.seq ?? 0, leave };
  }

  get isOpen(): boolean {
    return this.stop !== undefined;
  }

  private open(): () => void {
    const quiet = () => void this.look().catch(() => undefined);
    const unhear = this.around.hints(() => {
      this.soon ??= setTimeout(() => {
        this.soon = undefined;
        quiet();
      }, TOGETHER_MS);
    });
    const every = setInterval(quiet, LOOK_EVERY_MS);
    return () => {
      unhear();
      clearInterval(every);
      clearTimeout(this.soon);
      this.soon = undefined;
    };
  }
  private close(): void {
    this.stop?.();
    this.stop = undefined;
    this.seq = null;
  }

  /** One at a time. What is asked for meanwhile is another look, as this one may have been too early. */
  private look(): Promise<void> {
    if (this.looking) {
      this.more = true;
      return this.looking;
    }
    const run = async () => {
      do {
        this.more = false;
        const was = this.seq;
        const seq = await this.around.newest(was);
        this.seq = seq;
        if (was !== null && seq > was) for (const tell of [...this.tells]) tell(seq);
      } while (this.more);
    };
    this.looking = run().finally(() => (this.looking = undefined));
    return this.looking;
  }
}

/** The owner's own Supabase, asked as the owner. */
const supabase: Around = {
  async newest(since) {
    const db = await serverClient();
    let at = since;
    for (;;) {
      const { data, error } =
        at === null
          ? await db.rpc("fd_pull_initial", { lim: 1 })
          : await db.rpc("fd_pull", { since_seq: at, lim: 2000 });
      if (error) throw new ApiError("upstream_error", `Could not look: ${error.message}`);
      const page = data as { seq: number; more: boolean };
      if (at === null || !page.more) return page.seq;
      at = page.seq;
    }
  },
  hints: (hint) => listen(serverAccess, hint),
};

let hub: Hub | undefined;
export const live = (): Hub => (hub ??= new Hub(supabase));

const asking = new Set<() => void>();
/** A token was stopped, or somebody signed out: each that listens is asked again whether it may. */
export function askAgain(): void {
  for (const ask of [...asking]) ask();
}
/** `ask` is called whenever somebody may have lost the right to listen. Gives how to take it back. */
export function whenAsked(ask: () => void): () => void {
  asking.add(ask);
  return () => void asking.delete(ask);
}

const open = new Set<() => void>();
/**
 * A server that is told to stop waits for its answers to end, and these do not by themselves: each
 * update of Feed would wait until it is killed. Gives how to take it back.
 */
export function endWithServer(end: () => void): () => void {
  if (open.size === 0) for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, endAll);
  open.add(end);
  return () => {
    open.delete(end);
    if (open.size === 0) for (const signal of ["SIGTERM", "SIGINT"]) process.off(signal, endAll);
  };
}
const endAll = () => {
  for (const end of [...open]) end();
};
