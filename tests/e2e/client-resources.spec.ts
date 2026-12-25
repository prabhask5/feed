// Spec 22's parity, for what is written and kept: everything here is done through the API
// alone, by a client that signed in with the passcode and keeps its own tokens. No cookie,
// no page, no Supabase client.
import { randomUUID } from "node:crypto";
import pg from "pg";
import type { APIRequestContext } from "@playwright/test";
import { clearLockout, ensureSetup, PASSCODE, stack } from "../support/journal.ts";
import { empty } from "../support/app.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
let client: APIRequestContext;
let headers: { Authorization: string };
test.beforeAll(async ({ playwright, baseURL }) => {
  client = await playwright.request.newContext({ baseURL });
  await ensureSetup(client);
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
});
test.beforeEach(async () => {
  clearLockout();
  await empty(db);
  const answer = await client.post("/api/v1/auth/passcode", {
    data: { passcode: PASSCODE, device: { name: "A client", kind: "client" } },
  });
  headers = { Authorization: `Bearer ${(await answer.json()).access_token}` };
});
test.afterAll(async () => {
  await db.end();
  await client.dispose();
});

const get = async (path: string) => (await client.get(`/api/v1${path}`, { headers })).json();
const send = async (method: "post" | "put" | "patch" | "delete", path: string, data?: unknown) => {
  const answer = await client[method](`/api/v1${path}`, { headers, data });
  return { status: answer.status(), body: await answer.json() };
};
const bodies = (answer: { thoughts: { body: string }[] }) => answer.thoughts.map((t) => t.body);

test("a thought is written with its place, and may lead its day; a day has one lead", async () => {
  const first = await send("post", "/thoughts", {
    body: "At the harbour, early.",
    tz: "Europe/Lisbon",
    written_at: "2026-05-02T07:00:00.000Z",
    where: { name: "The harbour", lat: 38.707123, lng: -9.136331 },
    accuracy_m: 12,
    pinned: true,
  });
  expect(first.status).toBe(201);
  expect(first.body).toMatchObject({
    body: "At the harbour, early.",
    local_date: "2026-05-02",
    lat: 38.70712,
    lng: -9.13633,
    accuracy_m: 12,
    pinned: true,
    weather: null,
    edit_conflict: false,
    revision: 1,
  });
  const { place_id } = first.body;
  expect((await get("/places")).places).toMatchObject([
    { id: place_id, name: "The harbour", thoughts: 1 },
  ]);
  const later = await send("post", "/thoughts", {
    body: "Later: the same gulls.",
    tz: "Europe/Lisbon",
    written_at: "2026-05-02T18:00:00.000Z",
    place_id,
  });
  expect(later.body).toMatchObject({ place_id, pinned: false });
  // With no words there is no thought.
  expect((await send("post", "/thoughts", { body: " ", tz: "UTC" })).status).toBe(400);

  expect(bodies(await get("/thoughts?pinned=true"))).toEqual(["At the harbour, early."]);
  expect(bodies(await get("/thoughts?day=2026-05-02"))).toEqual([
    "Later: the same gulls.",
    "At the harbour, early.",
  ]);
  expect((await send("patch", `/thoughts/${later.body.id}`, { pinned: true })).body.pinned).toBe(
    true,
  );
  expect(bodies(await get("/thoughts?pinned=true"))).toEqual(["Later: the same gulls."]);
});

test("thrown away, taken back, and deleted for good in two steps", async () => {
  const { body: thought } = await send("post", "/thoughts", {
    body: "Not for keeping.",
    tz: "UTC",
  });
  // Not for good while it is not in the trash.
  expect((await send("delete", `/thoughts/${thought.id}?for_good=true`)).status).toBe(409);
  await send("delete", `/thoughts/${thought.id}`);
  expect(bodies(await get("/thoughts"))).toEqual([]);
  expect(bodies(await get("/thoughts?trash=true"))).toEqual(["Not for keeping."]);
  const back = await send("post", `/thoughts/${thought.id}/restore`);
  expect([back.status, back.body.deleted_at]).toEqual([200, null]);
  expect(bodies(await get("/thoughts?trash=true"))).toEqual([]);
  await send("delete", `/thoughts/${thought.id}`);
  expect((await send("delete", `/thoughts/${thought.id}?for_good=true`)).body).toEqual({
    ok: true,
  });
  expect((await client.get(`/api/v1/thoughts/${thought.id}`, { headers })).status()).toBe(404);
  expect((await db.query("select count(*)::int as n from fd_thoughts")).rows[0].n).toBe(0);
  expect((await send("post", `/thoughts/${randomUUID()}/restore`)).status).toBe(404);
});

test("where a thought was written is said afterwards, and forgotten; a place is made, renamed and cleared", async () => {
  const place = await send("post", "/places", { name: "The yard", lat: 51.5, lng: -0.12 });
  expect([place.status, place.body.name]).toEqual([201, "The yard"]);
  const { body: thought } = await send("post", "/thoughts", { body: "Somewhere.", tz: "UTC" });
  expect((await send("put", `/thoughts/${thought.id}/location`, { lat: 51.5 })).status).toBe(400);
  const located = await send("put", `/thoughts/${thought.id}/location`, {
    lat: 51.500004,
    lng: -0.12,
    accuracy_m: 30,
    place_id: place.body.id,
  });
  expect(located.body).toMatchObject({
    lat: 51.5,
    lng: -0.12,
    accuracy_m: 30,
    place_id: place.body.id,
  });
  // It says where already: a second fix is refused, not quietly dropped.
  expect((await send("put", `/thoughts/${thought.id}/location`, { lat: 1, lng: 1 })).status).toBe(
    409,
  );
  expect(
    (await send("patch", `/places/${place.body.id}`, { name: "The old yard" })).body.name,
  ).toBe("The old yard");
  // The place forgets where it is, and so does each thought there; the name stays on both.
  expect((await send("delete", `/places/${place.body.id}/location`)).body).toMatchObject({
    name: "The old yard",
    lat: null,
    lng: null,
  });
  expect(await get(`/thoughts/${thought.id}`)).toMatchObject({
    lat: null,
    lng: null,
    place_id: place.body.id,
  });
  const again = await send("post", "/thoughts", {
    body: "Elsewhere.",
    tz: "UTC",
    lat: 10,
    lng: 20,
  });
  expect((await send("delete", `/thoughts/${again.body.id}/location`)).body).toMatchObject({
    lat: null,
    lng: null,
  });
  expect((await send("delete", `/places/${randomUUID()}/location`)).status).toBe(404);
});

test("every setting is read and changed, and only what is named changes", async () => {
  expect(await get("/settings")).toEqual({
    theme: "system",
    lock_after_s: null,
    place: false,
    place_refine: false,
    weather: false,
  });
  const changed = await send("patch", "/settings", {
    theme: "night",
    lock_after_s: null,
    place: true,
  });
  expect(changed.body).toEqual({
    theme: "night",
    lock_after_s: null,
    place: true,
    place_refine: false,
    weather: false,
  });
  expect((await send("patch", "/settings", { weather: true })).body).toMatchObject({
    theme: "night",
    weather: true,
  });
  for (const bad of [{ theme: "dusk" }, { lock_after_s: 7 }, { nudges: true }, {}])
    expect((await send("patch", "/settings", bad)).status).toBe(400);
  // A token made for one program reads them too.
  expect((await client.get("/api/v1/settings")).status()).toBe(401);
});

test("the connection to Supabase is told and tested, for the owner alone and without a key", async () => {
  expect((await client.get("/api/v1/connection")).status()).toBe(401);
  expect((await client.post("/api/v1/connection/test")).status()).toBe(401);
  const told = await get("/connection");
  expect(told).toMatchObject({ reachable: true, reset_passcode_set: false });
  expect(told.schema_version).toBe(told.latest_version);
  // A key of Supabase is a token of three parts, or says what it is.
  expect(JSON.stringify(told)).not.toMatch(/eyJ|sb_|service_role/);
  const { status, body } = await send("post", "/connection/test");
  expect(status).toBe(200);
  expect(body.ok).toBe(true);
  expect(body.checks.map((check: { id: string }) => check.id)).toEqual(
    expect.arrayContaining(["url", "auth", "rest", "service"]),
  );
});
