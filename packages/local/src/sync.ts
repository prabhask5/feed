// The sync engine (spec 06). It sends the outbox in order and pulls what changed, whenever
// it is told there may be something to do, and it is the only thing that talks to the
// server about thoughts. One engine runs at a time, whatever the number of tabs.
import type { Store } from "./store.ts";
import { type OutboxEntry, type Transport, TransportError } from "./types.ts";

const BATCH = 100;
/** The first page of a first sync is a short one: it is what is waited for. */
const FIRST = 100;
/** A second, doubling to five minutes. */
export const backoffMs = (failures: number): number =>
  Math.min(1000 * 2 ** Math.max(0, failures - 1), 300_000);

export interface SyncOptions {
  /** Rows a pull asks for at a time. */
  page?: number;
  /** Whether there is a network at all. Without one nothing is tried; the app says when it is back. */
  online?: () => boolean;
  /** Told after each run whether the server could be reached. */
  onReach?: (reached: boolean) => void;
  /**
   * How long the first page of a first sync is left alone, in milliseconds. The next is written in
   * one go, and whoever wants to read today's paper would have to wait until it is.
   */
  breath?: number;
  /** Calls `run` back after a wait; the tests' clock. */
  later?: (run: () => void, ms: number) => unknown;
}

export class Sync {
  private running: Promise<void> | null = null;
  private again = false;
  private failures = 0;
  private stopped = false;
  private page: number;
  private online: () => boolean;
  private onReach: (reached: boolean) => void;
  private breath: number;
  private later: NonNullable<SyncOptions["later"]>;

  private store: Store;
  private transport: Transport;

  constructor(store: Store, transport: Transport, options: SyncOptions = {}) {
    this.store = store;
    this.transport = transport;
    this.page = options.page ?? 500;
    this.online = options.online ?? (() => true);
    this.onReach = options.onReach ?? (() => {});
    this.breath = options.breath ?? 0;
    this.later = options.later ?? ((run, ms) => setTimeout(run, ms));
  }

  stop(): void {
    this.stopped = true;
  }

  /**
   * There may be something to do: the app opened, the network came back, something was
   * written, the server said something changed. Runs now, or once more after the run in hand.
   */
  kick(): Promise<void> {
    if (this.stopped || !this.online()) return Promise.resolve();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.run().finally(() => {
      this.running = null;
      if (this.again) {
        this.again = false;
        void this.kick();
      }
    });
    return this.running;
  }

  private async run(): Promise<void> {
    try {
      await this.send();
      await this.pull();
      // What was written while pulling goes at once.
      await this.send();
      this.failures = 0;
      // Whoever could ask is signed in, whether or not there was anything to send.
      await this.store.setSignedOut(false);
      this.onReach(true);
    } catch (error) {
      if (error instanceof TransportError && error.kind === "auth") {
        // Nobody is signed in. The outbox is kept, and the app says how much is waiting.
        await this.store.setSignedOut(true);
        this.onReach(true);
        return;
      }
      // No network, or the server is unwell: again later, in the same order.
      this.failures++;
      this.onReach(false);
      this.later(() => void this.kick(), backoffMs(this.failures));
    }
  }

  /** Sends the outbox, oldest first, until it is empty. */
  private async send(): Promise<void> {
    for (;;) {
      const entries = await this.store.outbox(BATCH);
      if (entries.length === 0 || this.stopped) return;
      await this.sendBatch(entries);
    }
  }

  private async sendBatch(entries: OutboxEntry[]): Promise<void> {
    try {
      const results = await this.transport.apply(entries.map((entry) => entry.op));
      await this.store.settle(entries, results);
    } catch (error) {
      if (!(error instanceof TransportError) || error.kind !== "refused") throw error;
      // The call itself was not accepted. One of the operations is to blame: find it by
      // sending them one at a time, and set that one aside with the reason.
      if (entries.length > 1) {
        for (const entry of entries) await this.sendBatch([entry]);
        return;
      }
      const [entry] = entries as [OutboxEntry];
      await this.store.settle(entries, [
        { op_id: entry.op.op_id, status: "refused", code: "refused", message: error.message },
      ]);
    }
  }

  /** Brings what changed on the server: a first sync from the newest thought back, then by seq. */
  private async pull(): Promise<void> {
    let { seq, initial } = await this.store.cursor();
    while (!initial.done && !this.stopped) {
      const page = await this.transport.pullInitial(
        initial.before,
        initial.before ? this.page : Math.min(FIRST, this.page),
      );
      const last = page.thoughts?.at(-1);
      const isFirst = initial.before === null;
      initial = {
        done: !page.more,
        before: last ? { written_at: last.written_at, id: last.id } : initial.before,
        seq: initial.seq ?? page.seq ?? 0,
      };
      // With the last page in, the pull by seq starts from where the server stood at the first.
      if (initial.done) seq = initial.seq ?? 0;
      await this.store.ingest(page, initial.done ? { initial, seq } : { initial });
      if (isFirst && !initial.done && this.breath > 0)
        await new Promise((done) => setTimeout(done, this.breath));
    }
    for (let more = true; more && !this.stopped;) {
      const page = await this.transport.pull(seq, this.page);
      more = page.more;
      if (page.seq === undefined || page.seq === seq) break;
      seq = page.seq;
      await this.store.ingest(page, { seq });
    }
  }
}
