// Spec 22's parity, for what is written and kept: everything here is done through the API
// alone, by a client that signed in with the passcode and keeps its own tokens. No cookie,
// no page, no Supabase client.
import { randomUUID } from "node:crypto";
import pg from "pg";
import type { APIRequestContext } from "@playwright/test";
import { encodeSketch } from "@feed/ink";
import { clearLockout, ensureSetup, PASSCODE, stack } from "../support/journal.ts";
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
  await db.query(
    "truncate fd_thoughts, fd_sketches, fd_places, fd_tombstones, fd_applied_ops, fd_settings cascade",
  );
  await db.query("delete from fd_prompts where not is_builtin");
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
const drawn = encodeSketch({
  aspect: "square",
  strokes: [
    {
      tool: "pen",
      ink: 1,
      size: 4,
      points: [
        [10, 10, 0.5, 0],
        [200, 220, 0.6, 50],
      ],
    },
  ],
});

test("a thought is written with its place, its drawing, what it answers and its card", async () => {
  const cards = (await get("/prompts")).prompts as { id: string; builtin: boolean }[];
  const card = cards.find((each) => each.builtin)!;
  const first = await send("post", "/thoughts", {
    body: "At the harbour, early.",
    tz: "Europe/Lisbon",
    written_at: "2026-05-02T07:00:00.000Z",
    where: { name: "The harbour", lat: 38.707123, lng: -9.136331 },
    accuracy_m: 12,
    sketch: { data: drawn },
    prompt_id: card.id,
    pinned: true,
  });
  expect(first.status).toBe(201);
  expect(first.body).toMatchObject({
    body: "At the harbour, early.",
    local_date: "2026-05-02",
    lat: 38.70712,
    lng: -9.13633,
    accuracy_m: 12,
    prompt_id: card.id,
    pinned: true,
    weather: null,
    edit_conflict: false,
    revision: 1,
  });
  const { place_id, sketch_id, id } = first.body;
  expect((await get(`/sketches/${sketch_id}`)).data).toBe(drawn);
  expect((await get("/places")).places).toMatchObject([
    { id: place_id, name: "The harbour", thoughts: 1 },
  ]);

  // An answer to it, at the same place; and a drawing sent by itself first, with no words.
  const answer = await send("post", "/thoughts", {
    body: "Later: the same gulls.",
    tz: "Europe/Lisbon",
    written_at: "2026-05-02T18:00:00.000Z",
    reply_to: id,
    place_id,
  });
  expect(answer.body).toMatchObject({ reply_to: id, place_id });
  const sketch = await send("post", "/sketches", { data: drawn, aspect: "landscape" });
  expect([sketch.status, sketch.body.aspect]).toEqual([201, "landscape"]);
  const wordless = await send("post", "/thoughts", {
    body: "",
    tz: "UTC",
    written_at: "2026-05-03T09:00:00.000Z",
    sketch_id: sketch.body.id,
  });
  expect(wordless.status).toBe(201);
  // With neither words nor a drawing there is no thought.
  expect((await send("post", "/thoughts", { body: " ", tz: "UTC" })).status).toBe(400);

  // The lists the app's doorways are made of.
  expect(bodies(await get("/thoughts?pinned=true"))).toEqual(["At the harbour, early."]);
  expect(bodies(await get("/thoughts?has=sketch"))).toEqual(["", "At the harbour, early."]);
  expect(bodies(await get("/thoughts?replies=true"))).toEqual([
    "Later: the same gulls.",
    "At the harbour, early.",
  ]);
  expect(bodies(await get("/thoughts?day=2026-05-02"))).toEqual([
    "Later: the same gulls.",
    "At the harbour, early.",
  ]);
  expect(bodies(await get(`/thoughts/${answer.body.id}/thread`))).toEqual([
    "At the harbour, early.",
    "Later: the same gulls.",
  ]);
  expect(bodies(await get(`/thoughts/${id}/thread`))).toEqual([
    "At the harbour, early.",
    "Later: the same gulls.",
  ]);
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
    lock_after_s: 300,
    place: false,
    place_refine: false,
    weather: false,
    nudges: false,
    meaning: false,
    prompts: "off",
    nudge_from: 9,
    nudge_to: 21,
    nudge_days: [0, 1, 2, 3, 4, 5, 6],
    nudge_tz: "UTC",
  });
  const changed = await send("patch", "/settings", {
    theme: "night",
    lock_after_s: null,
    place: true,
    nudges: true,
    nudge_from: 8,
    nudge_to: 20,
    nudge_days: [1, 3, 5],
    nudge_tz: "Europe/Lisbon",
  });
  expect(changed.body).toMatchObject({
    theme: "night",
    lock_after_s: null,
    place: true,
    weather: false,
    nudges: true,
    nudge_from: 8,
    nudge_to: 20,
    nudge_days: [1, 3, 5],
    nudge_tz: "Europe/Lisbon",
  });
  expect((await send("patch", "/settings", { meaning: true })).body).toMatchObject({
    theme: "night",
    meaning: true,
    nudge_days: [1, 3, 5],
  });
  for (const bad of [{ theme: "dusk" }, { lock_after_s: 7 }, { nudge_from: 30 }, {}])
    expect((await send("patch", "/settings", bad)).status).toBe(400);
  // A token made for one program reads them too.
  expect((await client.get("/api/v1/settings")).status()).toBe(401);
});

test("prompt cards: the deck, a card of the owner's own, put away and brought back", async () => {
  const deck = (await get("/prompts")).prompts as {
    id: string;
    text: string;
    builtin: boolean;
    retired: boolean;
  }[];
  expect(deck.length).toBeGreaterThan(50);
  expect(deck.every((card) => card.builtin && !card.retired)).toBe(true);
  const mine = await send("post", "/prompts", { text: "What did the tide leave?" });
  expect([mine.status, mine.body]).toEqual([
    201,
    { id: mine.body.id, text: "What did the tide leave?", builtin: false, retired: false },
  ]);
  expect((await send("post", "/prompts", { text: "  " })).status).toBe(400);
  expect((await send("put", `/prompts/${mine.body.id}/retired`)).body.retired).toBe(true);
  expect((await send("put", `/prompts/${deck[0]!.id}/retired`)).body).toMatchObject({
    retired: true,
  });
  const now = (await get("/prompts")).prompts as { id: string; retired: boolean }[];
  expect(
    now
      .filter((card) => card.retired)
      .map((card) => card.id)
      .sort(),
  ).toEqual([mine.body.id, deck[0]!.id].sort());
  expect((await send("delete", `/prompts/${mine.body.id}/retired`)).body.retired).toBe(false);
  expect((await send("put", `/prompts/${randomUUID()}/retired`)).status).toBe(404);
  // Putting a card away is not one of the settings a client sees, and changing those leaves it be.
  await send("patch", "/settings", { theme: "day" });
  expect(
    ((await get("/prompts")).prompts as { retired: boolean }[]).filter((card) => card.retired),
  ).toHaveLength(1);
});
