// Spec 22's parity, for what is read: search, a day's paper and the back page through the API
// answer exactly what the app's own code works out on a device holding the same journal.
// The "device" here is this test: it pulls every row through the API and runs the shared
// code on them, as the app's workers do.
import { randomUUID } from "node:crypto";
import pg from "pg";
import type { APIRequestContext } from "@playwright/test";
import type { ThoughtRow } from "@feed/local";
import { searchRow } from "@feed/local/search";
import { backPage } from "@feed/shared/edition/back-page";
import { headlineSize, splitThought } from "@feed/shared/edition/headline";
import { type Entry, entryOf, layOut } from "@feed/shared/edition/paper";
import { sceneOf } from "@feed/shared/edition/scene";
import { SearchIndex } from "@feed/shared/search/index";
import { highlights } from "@feed/shared/search/match";
import { parseQuery } from "@feed/shared/search/query";
import { archive, generateArchive } from "@feed/shared/seed";
import { clearLockout, ensureSetup, PASSCODE, stack } from "../support/journal.ts";
import { empty } from "../support/app.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
let client: APIRequestContext;
let headers: { Authorization: string };
/** The journal as a device would hold it. */
let rows: ThoughtRow[];
let places: Map<string, string>;

const get = async (path: string) => {
  const answer = await client.get(`/api/v1${path}`, { headers });
  expect(answer.status(), path).toBe(200);
  return answer.json();
};
const push = async (ops: unknown[]) => {
  const answer = await client.post("/api/v1/sync/push", { headers, data: { ops } });
  expect(answer.status(), await answer.text()).toBe(200);
  const results = (await answer.json()).results as { status: string; message?: string }[];
  expect(results.filter((result) => result.status === "refused")).toEqual([]);
};
/** Everything, as a first sync brings it. */
async function pullAll(): Promise<void> {
  rows = [];
  let page = await get("/sync/pull?limit=2000");
  places = new Map((page.places as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  for (;;) {
    rows.push(...(page.thoughts as ThoughtRow[]).filter((row) => !row.deleted_at));
    if (!page.more) return;
    page = await get(
      `/sync/pull?limit=2000&before_written_at=${encodeURIComponent(page.next.before_written_at)}&before_id=${page.next.before_id}`,
    );
  }
}
const indexOf = () => {
  const index = new SearchIndex();
  for (const row of rows) index.add(searchRow(row, places));
  return index;
};
const ids = (thoughts: { id: string }[]) => thoughts.map((thought) => thought.id);
const json = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

test.beforeAll(async ({ playwright, baseURL }) => {
  test.setTimeout(120_000);
  client = await playwright.request.newContext({ baseURL });
  await ensureSetup(client);
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
  clearLockout();
  await empty(db);
  const answer = await client.post("/api/v1/auth/passcode", {
    data: { passcode: PASSCODE, device: { name: "A client", kind: "client" } },
  });
  headers = { Authorization: `Bearer ${(await answer.json()).access_token}` };

  // An invented journal of some years: places, tags, answers, nights. Oldest first, so that
  // what is answered is there before its answer.
  const invented = generateArchive(archive("small", "2026-06-30"))
    .filter((thought) => thought.body.trim() !== "")
    .slice(0, 900)
    .reverse();
  const known = new Set(invented.map((thought) => thought.id));
  const placeIds = new Map<string, string>();
  const ops: unknown[] = [];
  for (const thought of invented) {
    if (thought.place && !placeIds.has(thought.place)) {
      placeIds.set(thought.place, randomUUID());
      ops.push({
        op_id: randomUUID(),
        kind: "place.create",
        place: {
          id: placeIds.get(thought.place),
          name: thought.place,
          lat: thought.lat,
          lng: thought.lng,
          source: "device",
        },
      });
    }
    ops.push({
      op_id: randomUUID(),
      kind: "thought.create",
      thought: {
        id: thought.id,
        body: thought.body,
        written_at: new Date(thought.writtenAt).toISOString(),
        tz: thought.tz,
        lat: thought.lat,
        lng: thought.lng,
        place_id: thought.place ? placeIds.get(thought.place) : null,
        reply_to: thought.replyTo && known.has(thought.replyTo) ? thought.replyTo : null,
        // One of them leads its day, though it is not the last of it.
        pinned: thought === invented[400],
      },
    });
  }
  for (let from = 0; from < ops.length; from += 100) await push(ops.slice(from, from + 100));
  await pullAll();
  expect(rows.length).toBeGreaterThan(500);
});
test.afterAll(async () => {
  await empty(db);
  await db.end();
  await client.dispose();
});

test("search answers as the device's index does, in the whole query language", async () => {
  const index = indexOf();
  const place = [...places.values()][0]!;
  const tag = rows.find((row) => row.tags.length > 0)?.tags[0];
  const word = rows[10]!.body.split(/\s+/).find((w) => /^[a-z]{5,}$/i.test(w))!;
  const queries = [
    "",
    word,
    `${word} -the`,
    `"${rows[3]!.body.split(/\s+/).slice(0, 2).join(" ")}"`,
    `at:"${place}"`,
    ...(tag ? [`#${tag}`] : []),
    "has:reply",
    "is:pinned",
    "before:2025-01-01",
    "after:2025-06-01 hour:6-11",
    `on:${rows[0]!.local_date}`,
    "zzzznothing",
  ];
  for (const q of queries) {
    for (const order of ["newest", "oldest", "best"] as const) {
      const query = parseQuery(q);
      const expected = index.search(query, { order, limit: 20 });
      const answer = await get(`/search?q=${encodeURIComponent(q)}&order=${order}&limit=20`);
      expect([answer.total, ids(answer.thoughts)], `${q} (${order})`).toEqual([
        expected.total,
        expected.ids,
      ]);
      expect(answer.per_year).toEqual([...expected.perYear].sort(([a], [b]) => a - b));
      const byId = new Map(rows.map((row) => [row.id, row]));
      expect(answer.marks).toEqual(expected.ids.map((id) => highlights(query, byId.get(id)!.body)));
    }
  }
  // Something was really found, and a thought in the answer is a thought as everywhere else.
  const found = await get(`/search?q=${encodeURIComponent(word)}`);
  expect(found.total).toBeGreaterThan(0);
  expect(found.thoughts[0]).toEqual(await get(`/thoughts/${found.thoughts[0].id}`));
  expect((await client.get("/api/v1/search?q=x")).status()).toBe(401);
});

test("a day’s paper is laid out as the app lays it out, and says which days are beside it", async () => {
  const days = [...new Set(rows.map((row) => row.local_date))].sort();
  const written = (day: string) => rows.filter((row) => row.local_date === day);
  const fullest = [...days].sort((a, b) => written(b).length - written(a).length)[0]!;
  const led = rows.find((row) => row.pinned)!.local_date;
  for (const day of [days[0]!, days.at(-1)!, fullest, led]) {
    const { lead, columns, brief } = layOut(written(day).map((row) => entryOf(row, places)));
    const story = (entry: Entry) => {
      const { headline, story } = splitThought(entry.body);
      return {
        thought: { id: entry.id, body: entry.body },
        place: entry.place,
        minutes: entry.minutes,
        headline: headline ? { text: headline, size: headlineSize(headline.length) } : null,
        story,
      };
    };
    const at = days.indexOf(day);
    const answer = await get(`/papers/${day}`);
    expect(answer, day).toMatchObject(
      json({
        day,
        thoughts: written(day).length,
        lead: story(lead!),
        columns: columns.map((column) => column.map(story)),
        brief: brief.map(story),
        picture: sceneOf(lead!),
        before: at > 0 ? { day: days[at - 1], thoughts: written(days[at - 1]!).length } : null,
        after: days[at + 1] ?? null,
      }),
    );
    expect(answer.lead.thought).toEqual(await get(`/thoughts/${answer.lead.thought.id}`));
  }
  expect(await get("/papers/1999-01-01")).toMatchObject({
    thoughts: 0,
    lead: null,
    picture: null,
    before: null,
    after: days[0],
  });
  expect((await client.get("/api/v1/papers/yesterday", { headers })).status()).toBe(400);
  expect((await client.get(`/api/v1/papers/${fullest}`)).status()).toBe(401);
});

test("the back page of a year is what the device counts, with the clues of the date asked for", async () => {
  const years = [...new Set(rows.map((row) => Number(row.local_date.slice(0, 4))))].sort();
  for (const year of years)
    for (const today of ["2026-07-01", "2026-07-02"]) {
      const counted = backPage(
        year,
        rows
          .filter((row) => row.local_date.startsWith(String(year)))
          .map((row) => entryOf(row, places)),
        today,
      );
      expect(await get(`/back-page/${year}?today=${today}`), `${year}, ${today}`).toEqual(
        json({
          ...counted,
          squares: counted.squares.map((square) => (square === "written" ? "#" : ".")).join(""),
          before: years[years.indexOf(year) - 1] ?? null,
        }),
      );
    }
  expect((await client.get("/api/v1/back-page/2026", { headers })).status()).toBe(400);
});

test("what changes is in the next answer: an edit, a thought thrown away, a place renamed", async () => {
  const mark = `zq${Date.now().toString(36)}`;
  const target = rows[5]!;
  const before = (await get("/search?q=")).total as number;
  await client.patch(`/api/v1/thoughts/${target.id}`, {
    headers,
    data: { body: `${target.body} ${mark}` },
  });
  expect(ids((await get(`/search?q=${mark}`)).thoughts)).toEqual([target.id]);
  await client.delete(`/api/v1/thoughts/${rows[6]!.id}`, { headers });
  expect((await get("/search?q=")).total).toBe(before - 1);
  await client.post(`/api/v1/thoughts/${rows[6]!.id}/restore`, { headers });
  expect((await get("/search?q=")).total).toBe(before);
  // A place's new name is how its thoughts are found, and the old name finds none.
  const [placeId, name] = [...places][0]!;
  const there = (await get(`/search?q=${encodeURIComponent(`at:"${name}"`)}`)).total as number;
  expect(there).toBeGreaterThan(0);
  await client.patch(`/api/v1/places/${placeId}`, { headers, data: { name: `Quay ${mark}` } });
  expect((await get(`/search?q=${encodeURIComponent(`at:"Quay ${mark}"`)}`)).total).toBe(there);
  expect((await get(`/search?q=${encodeURIComponent(`at:"${name}"`)}`)).total).toBe(0);
  // And it is the same again as a device that pulled afresh works out.
  await pullAll();
  const index = indexOf();
  const all = await get("/search?q=&limit=200&order=oldest");
  expect(ids(all.thoughts)).toEqual(
    index.search(parseQuery(""), { order: "oldest", limit: 200 }).ids,
  );
});
