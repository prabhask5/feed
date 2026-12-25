// The wire between a device and the owner's Supabase, counted where it passes (spec 24).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type OpResult, type Transport, Wire } from "@feed/local";

const PULL = "https://supabase.example.com/rest/v1/rpc/fd_pull?of=nothing";
const answering = (status: number, body: string | null) =>
  vi.fn(async () => new Response(body, { status })) as unknown as typeof fetch;

let wire: Wire;
beforeEach(() => {
  wire = new Wire();
});

describe("a request", () => {
  it("is noted with its path alone, what it carried, and what came back once that is read", async () => {
    const answer = await wire.counted(answering(200, "ééé"))(PULL, {
      method: "post",
      body: "né",
    });
    expect(wire.look().received).toBe(0);
    expect(await answer.text()).toBe("ééé");
    const now = wire.look();
    expect(now).toMatchObject({ requests: 1, failed: 0, sent: 3, received: 6, errors: [] });
    expect(now.recent).toEqual([
      expect.objectContaining({ n: 1, method: "POST", path: "/rest/v1/rpc/fd_pull", status: 200 }),
    ]);
  });

  it("without a body is passed on as it is", async () => {
    const answer = await wire.counted(answering(204, null))(PULL);
    expect(answer.status).toBe(204);
    expect(wire.look()).toMatchObject({ requests: 1, failed: 0, received: 0 });
  });

  it("that is refused, not answered or given up has failed, and says why", async () => {
    await wire.counted(answering(503, "busy"))(PULL);
    const failing = (name: string) =>
      wire.counted(async () => {
        throw Object.assign(new Error("no"), { name });
      });
    await expect(failing("TypeError")(PULL)).rejects.toThrow("no");
    await expect(failing("AbortError")(PULL)).rejects.toThrow("no");
    const { failed, errors } = wire.look();
    expect(failed).toBe(3);
    expect(errors.map(({ status, why }) => [status, why])).toEqual([
      [503, ""],
      [0, "no answer"],
      [0, "given up"],
    ]);
  });

  it("is forgotten after forty others, and still counted", () => {
    for (let i = 0; i < 100; i++)
      wire.note({ at: i, method: "GET", path: "/", status: 500, ms: 1 }, { sent: 1, received: 1 });
    const now = wire.look();
    expect(now).toMatchObject({ requests: 100, failed: 100, sent: 100 });
    expect(now.recent).toHaveLength(40);
    expect(now.recent.at(-1)?.n).toBe(100);
    expect(now.errors).toHaveLength(8);
  });
});

it("the live channel is on once it is open, and a loss is counted once", () => {
  wire.heard("lost");
  expect(wire.look().live).toMatchObject({ on: false, drops: 0 });
  wire.heard("open");
  wire.heard("change");
  expect(wire.look().live).toMatchObject({ on: true, changes: 1, drops: 0 });
  wire.heard("lost");
  wire.heard("lost");
  expect(wire.look().live).toMatchObject({ on: false, changes: 1, drops: 1 });
});

it("what the server took and what it refused are told apart", async () => {
  const results = [{ status: "applied" }, { status: "refused" }] as unknown as OpResult[];
  const transport = { apply: async () => results } as unknown as Transport;
  expect(await wire.over(transport).apply([])).toBe(results);
  expect(wire.look().ops).toMatchObject({ sent: 1, refused: 1 });
});

it("a look is a copy: what comes after does not change it", () => {
  const before = wire.look();
  wire.heard("open");
  expect(before.live.on).toBe(false);
});
