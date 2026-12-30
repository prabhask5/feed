// Listening to the server (spec 06): the channel says when to pull, and is not trusted to
// say it every time.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listen, QUIET_PULL_MS } from "@feed/local";

/** A WebSocket that goes nowhere: the test plays the server. */
class FakeSocket {
  static made: FakeSocket[] = [];
  readonly CONNECTING = 0;
  readyState = 0;
  sent: { topic: string; event: string }[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((message: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readonly url: string;
  constructor(url: string) {
    this.url = url;
    FakeSocket.made.push(this);
  }
  send(text: string): void {
    this.sent.push(JSON.parse(text) as { topic: string; event: string });
  }
  close(): void {
    this.readyState = 3;
    this.onclose?.();
  }
  open(): void {
    this.readyState = 1;
    this.onopen?.();
  }
  says(event: string, payload: object = {}): void {
    this.onmessage?.({ data: JSON.stringify({ event, payload }) });
  }
}
const access = async () => ({
  url: "http://supabase.example.com",
  anonKey: "anon",
  token: "token",
  expiresAt: Date.now() / 1000 + 3600,
});
const start = async (heard: () => void) => {
  const stop = listen(access, heard, FakeSocket as unknown as typeof WebSocket);
  await vi.advanceTimersByTimeAsync(0);
  return stop;
};

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.made = [];
});
afterEach(() => vi.useRealTimers());

describe("listening to the server", () => {
  it("joins the channel, and a change or the subscription being in place means: pull", async () => {
    const heard = vi.fn();
    const stop = await start(heard);
    const [socket] = FakeSocket.made as [FakeSocket];
    expect(socket.url).toBe(
      "ws://supabase.example.com/realtime/v1/websocket?apikey=anon&vsn=1.0.0",
    );
    socket.open();
    expect(socket.sent.map((m) => [m.topic, m.event])).toEqual([["realtime:feed", "phx_join"]]);
    socket.says("phx_reply", { status: "ok" });
    expect(heard).not.toHaveBeenCalled();
    socket.says("system", { status: "ok" });
    socket.says("postgres_changes");
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
  });

  it("asks every so often whatever the channel says, and no longer once stopped", async () => {
    const heard = vi.fn();
    const stop = await start(heard);
    (FakeSocket.made[0] as FakeSocket).open();
    // A channel that is joined and silent: what changed meanwhile is still found.
    await vi.advanceTimersByTimeAsync(QUIET_PULL_MS * 3);
    expect(heard).toHaveBeenCalledTimes(3);
    stop();
    await vi.advanceTimersByTimeAsync(QUIET_PULL_MS * 3);
    expect(heard).toHaveBeenCalledTimes(3);
    expect(FakeSocket.made).toHaveLength(1);
  });

  it("starts again when the subscription could not be set up, or the channel is closed", async () => {
    const stop = await start(() => {});
    (FakeSocket.made[0] as FakeSocket).open();
    (FakeSocket.made[0] as FakeSocket).says("system", { status: "error" });
    expect((FakeSocket.made[0] as FakeSocket).readyState).toBe(3);
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSocket.made).toHaveLength(2);
    (FakeSocket.made[1] as FakeSocket).open();
    (FakeSocket.made[1] as FakeSocket).says("phx_error");
    // Each failure in a row waits twice as long as the one before.
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSocket.made).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSocket.made).toHaveLength(3);
    stop();
  });

  it("waits longer each time also where the channel is joined and its subscription fails", async () => {
    const stop = await start(() => {});
    const fails = () => {
      const socket = FakeSocket.made.at(-1) as FakeSocket;
      socket.open();
      socket.says("phx_reply", { status: "ok" });
      socket.says("system", { status: "error" });
    };
    for (const [i, seconds] of [1, 2, 4, 8, 16].entries()) {
      fails();
      await vi.advanceTimersByTimeAsync(seconds * 1000 - 1);
      expect(FakeSocket.made).toHaveLength(i + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(FakeSocket.made).toHaveLength(i + 2);
    }
    // One that is in place begins the count anew.
    const last = FakeSocket.made.at(-1) as FakeSocket;
    last.open();
    last.says("phx_reply", { status: "ok" });
    last.says("system", { status: "ok" });
    last.says("phx_error");
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSocket.made).toHaveLength(7);
    stop();
  });

  it("asks for thoughts alone where the rest is not told of, and for all of it again after", async () => {
    const stop = await start(() => {});
    const asked = (nth: number) => {
      const socket = FakeSocket.made[nth] as FakeSocket;
      socket.open();
      const [join] = socket.sent as unknown as [
        { payload: { config: { postgres_changes: { table: string }[] } } },
      ];
      return join.payload.config.postgres_changes.map((each) => each.table);
    };
    const all = ["fd_thoughts", "fd_places", "fd_settings"];
    expect(asked(0)).toEqual(all);
    (FakeSocket.made[0] as FakeSocket).says("system", { status: "error" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(asked(1)).toEqual(["fd_thoughts"]);
    // It was the server that was not ready, then.
    (FakeSocket.made[1] as FakeSocket).says("system", { status: "error" });
    await vi.advanceTimersByTimeAsync(2000);
    expect(asked(2)).toEqual(all);
    stop();
  });
});
