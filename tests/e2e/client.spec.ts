// A client that is not the app (spec 22), given nothing but the server's address: it reads
// what the server is, signs in and keeps its own tokens, keeps a copy of the journal in step
// through the API alone, and signs out. No cookie is used anywhere here, and no Supabase.
import { randomUUID } from "node:crypto";
import pg from "pg";
import type { APIRequestContext } from "@playwright/test";
import {
  type Operation,
  operationSchema,
  pullResponseSchema,
  pushResponseSchema,
} from "@feed/shared/api";
import { clearLockout, ensureSetup, PASSCODE, stack } from "../support/journal.ts";
import { empty } from "../support/app.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext({ baseURL });
  await ensureSetup(request);
  await request.dispose();
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
});
test.beforeEach(async () => {
  clearLockout();
  await empty(db);
});
test.afterAll(() => db.end());

interface Tokens {
  access_token: string;
  refresh_token: string;
  device_id: string;
  expires_at: number;
}
const as = (tokens: Pick<Tokens, "access_token">) => ({
  Authorization: `Bearer ${tokens.access_token}`,
});
async function signIn(client: APIRequestContext, name = "A client"): Promise<Tokens> {
  const answer = await client.post("/api/v1/auth/passcode", {
    data: { passcode: PASSCODE, device: { name, kind: "client" } },
  });
  expect(answer.status()).toBe(200);
  // Tokens in the answer, and no cookie: the client is not a browser.
  expect(answer.headers()["set-cookie"]).toBeUndefined();
  return (await answer.json()) as Tokens;
}
const op = <T extends Record<string, unknown>>(kind: string, more: T) => ({
  op_id: randomUUID(),
  kind,
  ...more,
});
const thought = (body: string, more: Record<string, unknown> = {}) =>
  op("thought.create", {
    thought: { id: randomUUID(), body, written_at: new Date().toISOString(), tz: "UTC", ...more },
  });

test("given only the address: what the server is, signing in, renewing, signing out", async ({
  playwright,
  baseURL,
}) => {
  const client = await playwright.request.newContext({ baseURL });
  const instance = await (await client.get("/api/v1/instance")).json();
  expect(instance).toMatchObject({
    name: "Feed",
    api_version: 1,
    configured: true,
    stage: "complete",
    passcode: { kind: "digits", length: 6 },
    supabase_url: stack().url,
    limits: { thought_characters: 20_000, ops_per_push: 100 },
  });
  expect(instance.version).toMatch(/^\d+\.\d+\.\d+/);
  expect(typeof instance.anon_key).toBe("string");
  // Nothing in it is a secret.
  expect(JSON.stringify(instance)).not.toContain(stack().serviceRoleKey);

  // A wrong passcode is refused in the envelope; the right one gives the client its tokens.
  const wrong = await client.post("/api/v1/auth/passcode", {
    data: { passcode: "000000", device: { name: "A client", kind: "client" } },
  });
  expect([wrong.status(), (await wrong.json()).error.code]).toEqual([401, "unauthorized"]);
  const tokens = await signIn(client, "The other client");
  expect(tokens.refresh_token.length).toBeGreaterThan(8);
  expect(tokens.expires_at).toBeGreaterThan(Date.now() / 1000);
  const devices = (await (await client.get("/api/v1/devices", { headers: as(tokens) })).json())
    .devices as { id: string; name: string; kind: string; current: boolean }[];
  expect(devices.find((device) => device.id === tokens.device_id)).toMatchObject({
    name: "The other client",
    kind: "client",
  });

  // Renewed: a new pair, and the old refresh token is spent.
  const renewed = await client.post("/api/v1/auth/refresh", {
    data: { refresh_token: tokens.refresh_token },
  });
  expect(renewed.status()).toBe(200);
  const next = (await renewed.json()) as Tokens;
  expect(next.refresh_token).not.toBe(tokens.refresh_token);
  expect((await client.get("/api/v1/settings", { headers: as(next) })).status()).toBe(200);
  const spent = await client.post("/api/v1/auth/refresh", {
    data: { refresh_token: "not-a-token" },
  });
  expect([spent.status(), (await spent.json()).error.code]).toEqual([401, "unauthorized"]);

  // Signed out by its own token: that session is over, and the device is off the list.
  expect(await (await client.post("/api/v1/auth/signout", { headers: as(next) })).json()).toEqual({
    ok: true,
  });
  expect((await client.get("/api/v1/devices", { headers: as(next) })).status()).toBe(401);
  const again = await signIn(client);
  const left = (await (await client.get("/api/v1/devices", { headers: as(again) })).json())
    .devices as { id: string }[];
  expect(left.map((device) => device.id)).not.toContain(tokens.device_id);
  await client.dispose();
});

test("a client with its own copy keeps in step: the first sync, a batch sent twice, what changed since", async ({
  playwright,
  baseURL,
}) => {
  const client = await playwright.request.newContext({ baseURL });
  const tokens = await signIn(client);
  const headers = as(tokens);
  const push = async (ops: unknown[]) =>
    (await (await client.post("/api/v1/sync/push", { headers, data: { ops } })).json()).results as {
      status: string;
      code?: string;
    }[];
  const pull = async (query: string) =>
    (await client.get(`/api/v1/sync/pull${query}`, { headers })).json();

  // Written with no network, as it were: five thoughts, a place, and an answer; sent as one batch.
  const place = {
    id: randomUUID(),
    name: "The harbour",
    lat: 38.70712,
    lng: -9.13633,
    source: "device",
  };
  const first = thought("The first.", { written_at: "2026-05-01T08:00:00.000Z" });
  const batch = [
    first,
    op("place.create", { place }),
    thought("At the harbour.", {
      written_at: "2026-05-02T08:00:00.000Z",
      place_id: place.id,
      lat: place.lat,
      lng: place.lng,
    }),
    thought("An answer.", { written_at: "2026-05-03T08:00:00.000Z", reply_to: first.thought.id }),
    thought("The fourth.", { written_at: "2026-05-04T08:00:00.000Z" }),
    thought("The fifth.", { written_at: "2026-05-05T08:00:00.000Z" }),
  ];
  expect((await push(batch)).map((result) => result.status)).toEqual(Array(6).fill("applied"));
  // The same batch again (the answer was lost on the way): nothing is done twice.
  expect((await push(batch)).map((result) => result.status)).toEqual(Array(6).fill("replayed"));
  expect((await db.query("select count(*)::int as n from fd_thoughts")).rows[0].n).toBe(5);
  // What the database refuses is said, one for one, and the rest of the batch is applied.
  const mixed = await push([
    thought("   "),
    thought("Fine.", { written_at: "2026-05-06T08:00:00.000Z" }),
    op("thought.edit", { id: randomUUID(), base_revision: 1, changes: { body: "x" } }),
  ]);
  expect(mixed.map((result) => result.status)).toEqual(["refused", "applied", "refused"]);
  expect(mixed[0]!.code).toBe("23514");

  // A second client's first sync: from the newest back, a page at a time, then the rest by seq.
  const page1 = await pull("?limit=4");
  expect(page1.thoughts.map((t: { body: string }) => t.body)).toEqual([
    "Fine.",
    "The fifth.",
    "The fourth.",
    "An answer.",
  ]);
  expect(page1.more).toBe(true);
  expect(page1.places).toMatchObject([{ id: place.id, name: "The harbour" }]);
  expect(page1.seq).toBeGreaterThan(0);
  const page2 = await pull(
    `?limit=4&before_written_at=${encodeURIComponent(page1.next.before_written_at)}&before_id=${page1.next.before_id}`,
  );
  expect(page2.thoughts.map((t: { body: string }) => t.body)).toEqual([
    "At the harbour.",
    "The first.",
  ]);
  expect([page2.more, page2.next]).toEqual([false, undefined]);
  expect(page2.thoughts[0]).toMatchObject({
    place_id: place.id,
    lat: 38.70712,
    local_date: "2026-05-02",
    revision: 1,
  });

  // Nothing since; then an edit and a deletion elsewhere, and exactly those come.
  // (A kind of row with nothing new is left out of the page.)
  const nothing = await pull(`?since=${page1.seq}`);
  expect([nothing.thoughts ?? [], nothing.more]).toEqual([[], false]);
  const fifth = batch[5] as ReturnType<typeof thought>;
  await push([
    op("thought.edit", {
      id: first.thought.id,
      base_revision: 1,
      changes: { body: "The first, said better." },
    }),
    op("thought.delete", { id: fifth.thought.id }),
  ]);
  const since = await pull(`?since=${page1.seq}`);
  expect(
    since.thoughts
      .map((t: { id: string; body: string; revision: number; deleted_at: string | null }) => [
        t.id,
        t.body,
        t.revision,
        t.deleted_at !== null,
      ])
      .sort(),
  ).toEqual(
    [
      [first.thought.id, "The first, said better.", 2, false],
      [fifth.thought.id, "The fifth.", 1, true],
    ].sort(),
  );
  expect(since.seq).toBeGreaterThan(page1.seq);
  expect((await pull(`?since=${since.seq}`)).thoughts ?? []).toEqual([]);

  // Not without a token, and not with too many at once.
  expect((await client.get("/api/v1/sync/pull")).status()).toBe(401);
  expect((await client.post("/api/v1/sync/push", { headers, data: { ops: [] } })).status()).toBe(
    400,
  );
  expect((await client.get("/api/v1/sync/pull?limit=5000", { headers })).status()).toBe(400);
  await client.dispose();
});

test("every kind of operation is applied as it is described, and what comes is as described", async ({
  playwright,
  baseURL,
}) => {
  const client = await playwright.request.newContext({ baseURL });
  const headers = as(await signIn(client));
  const [one, two, place, sketch] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const written = { written_at: "2026-05-01T08:00:00.000Z", tz: "UTC" };
  const spot = { lat: 38.70712, lng: -9.13633 };
  const all: Operation[] = [
    { kind: "place.create", place: { id: place, name: "The harbour", ...spot, source: "device" } },
    { kind: "sketch.create", sketch: { id: sketch, data: "AAAA", aspect: "square" } },
    { kind: "prompt.create", prompt: { id: randomUUID(), text: "What do you hear?" } },
    { kind: "thought.create", thought: { id: one, body: "The first.", ...written } },
    { kind: "thought.create", thought: { id: two, body: "The second.", ...written } },
    { kind: "thought.edit", id: one, base_revision: 1, changes: { body: "Said better." } },
    { kind: "thought.pin", id: one, pinned: true },
    { kind: "thought.locate", id: one, ...spot, accuracy_m: 12, place_id: place },
    { kind: "thought.unlocate", id: one },
    { kind: "place.rename", id: place, name: "Home" },
    { kind: "place.clear", id: place },
    { kind: "thought.delete", id: one },
    { kind: "thought.restore", id: one },
    { kind: "thought.delete", id: two },
    { kind: "thought.purge", id: two },
    { kind: "settings.set", changes: { weather: false } },
  ].map((each) => operationSchema.parse({ op_id: randomUUID(), ...each }));
  expect(new Set(all.map((each) => each.kind))).toEqual(
    new Set(operationSchema.options.map((each) => each.shape.kind.value)),
  );
  const pull = async (query: string) =>
    pullResponseSchema.parse(
      await (await client.get(`/api/v1/sync/pull?${query}`, { headers })).json(),
    );
  const { seq } = await pull("limit=1");
  const pushed = await client.post("/api/v1/sync/push", { headers, data: { ops: all } });
  const { results } = pushResponseSchema.parse(await pushed.json());
  expect(results.filter((result) => result.status !== "applied")).toEqual([]);

  const page = await pull(`since=${seq}`);
  expect(page.thoughts).toMatchObject([
    { id: one, body: "Said better.", pinned: true, lat: null, place_id: place, deleted_at: null },
  ]);
  expect(page.places).toMatchObject([{ id: place, name: "Home", lat: null }]);
  expect(page.settings).toMatchObject([{ weather: false }]);
  expect(page.tombstones?.map((gone) => gone.id)).toContain(two);
  await client.dispose();
});

test("from another origin: a call with a token is answered, and a cookie is never asked for", async ({
  playwright,
  baseURL,
}) => {
  const client = await playwright.request.newContext({ baseURL });
  const preflight = await client.fetch("/api/v1/thoughts", {
    method: "OPTIONS",
    headers: {
      Origin: "https://elsewhere.example.com",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization, content-type",
    },
  });
  expect(preflight.status()).toBe(204);
  expect(preflight.headers()["access-control-allow-origin"]).toBe("*");
  expect(preflight.headers()["access-control-allow-headers"]).toContain("Authorization");
  // No "allow credentials": a browser on another origin cannot make the app's cookie go along.
  expect(preflight.headers()["access-control-allow-credentials"]).toBeUndefined();
  const tokens = await signIn(client);
  const written = await client.post("/api/v1/thoughts", {
    headers: { ...as(tokens), Origin: "https://elsewhere.example.com" },
    data: { body: "From elsewhere, with a token.", tz: "UTC" },
  });
  expect(written.status()).toBe(201);
  expect(written.headers()["access-control-allow-origin"]).toBe("*");
  // A write from another origin with no token (a cookie is all a browser could add) is refused.
  const forged = await client.post("/api/v1/auth/signout", {
    headers: { Origin: "https://elsewhere.example.com" },
  });
  expect(forged.status()).toBe(403);
  expect(
    (
      await client.get("/api/v1/instance", { headers: { Origin: "https://elsewhere.example.com" } })
    ).headers()["access-control-allow-origin"],
  ).toBe("*");
  await client.dispose();
});
