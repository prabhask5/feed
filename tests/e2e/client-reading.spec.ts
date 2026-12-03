// Spec 22's parity, for what is read: search, the doorways and the almanac through the API
// answer exactly what the app's own code works out on a device holding the same journal.
// The "device" here is this test: it pulls every row through the API and runs the shared
// code on them, as the app's workers do.
import { randomUUID } from "node:crypto";
import pg from "pg";
import type { APIRequestContext } from "@playwright/test";
import type { ThoughtRow } from "@feed/local";
import { statRow } from "@feed/local/almanac";
import { searchRow } from "@feed/local/search";
import { definingWords, lifeStats, newPlaces, yearStats } from "@feed/shared/almanac";
import { drawDay } from "@feed/shared/riffle";
import { SearchIndex } from "@feed/shared/search/index";
import { highlights } from "@feed/shared/search/match";
import { parseQuery } from "@feed/shared/search/query";
import { archive, generateArchive } from "@feed/shared/seed";
import { clearLockout, ensureSetup, PASSCODE, stack } from "../support/journal.ts";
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
  await db.query(
    "truncate fd_thoughts, fd_sketches, fd_places, fd_tombstones, fd_applied_ops cascade",
  );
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
        pinned: thought.pinned,
      },
    });
  }
  for (let from = 0; from < ops.length; from += 100) await push(ops.slice(from, from + 100));
  await pullAll();
  expect(rows.length).toBeGreaterThan(500);
});
test.afterAll(async () => {
  await db.query(
    "truncate fd_thoughts, fd_sketches, fd_places, fd_tombstones, fd_applied_ops cascade",
  );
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
      const answer = await get(
        `/search?q=${encodeURIComponent(q)}&order=${order}&limit=20&when=true`,
      );
      expect([answer.total, ids(answer.thoughts)], `${q} (${order})`).toEqual([
        expected.total,
        expected.ids,
      ]);
      expect(answer.per_year).toEqual([...expected.perYear].sort(([a], [b]) => a - b));
      const when = index.when(query);
      expect(answer.when).toEqual(json({ ...when, months: [...when.months] }));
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

test("the doorways: on this day, the riffle, the clock, the index, the threads", async () => {
  const index = indexOf();
  // On this day: a date that has thoughts in an earlier year.
  const earlier = rows.at(-1)!.local_date;
  const date = `2026${earlier.slice(4)}`;
  const today = (await get(`/explore/today?date=${date}`)).years as {
    year: number;
    thoughts: { id: string }[];
  }[];
  const expected = new Map<number, string[]>();
  for (const row of rows) {
    if (row.local_date.slice(4) !== date.slice(4) || row.local_date >= date) continue;
    const year = Number(row.local_date.slice(0, 4));
    expected.set(year, [...(expected.get(year) ?? []), row.id]);
  }
  expect(today.length).toBeGreaterThan(0);
  expect(today.map((each) => each.year)).toEqual([...expected.keys()].sort((a, b) => b - a));
  for (const each of today)
    expect(ids(each.thoughts).sort()).toEqual(expected.get(each.year)!.sort());
  expect((await client.get("/api/v1/explore/today", { headers })).status()).toBe(400);

  // The riffle: the same seed, the same thought the device would draw.
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.local_date, (counts.get(row.local_date) ?? 0) + 1);
  for (const seed of [1, 7, 42, 2026]) {
    const drawn = drawDay(counts, seed, "2026-07-01")!;
    const day = rows
      .filter((row) => row.local_date === drawn.day)
      .sort((a, b) =>
        a.written_at === b.written_at
          ? a.id < b.id
            ? 1
            : -1
          : a.written_at < b.written_at
            ? 1
            : -1,
      );
    const answer = await get(`/explore/riffle?seed=${seed}&date=2026-07-01`);
    expect(answer.thought.id).toBe(day[drawn.index]!.id);
  }

  const when = index.when(parseQuery(""));
  expect(await get("/explore/clock")).toEqual(json({ ...when, months: [...when.months] }));
  const nights = index.when(parseQuery("hour:22-4"));
  expect(await get("/explore/clock?q=hour%3A22-4")).toEqual(
    json({ ...nights, months: [...nights.months] }),
  );
  expect(await get("/explore/index")).toEqual(json(index.contents()));

  // Threads: each chain from its first thought on, the longest first.
  const threads = (await get("/explore/threads")).threads as {
    id: string;
    reply_to: string | null;
  }[][];
  const replies = rows.filter((row) => row.reply_to);
  expect(threads.flat().length).toBeGreaterThan(0);
  expect(
    new Set(
      threads
        .flat()
        .filter((t) => t.reply_to)
        .map((t) => t.id),
    ),
  ).toEqual(new Set(replies.map((row) => row.id)));
  for (const chain of threads) expect(chain[0]!.reply_to).toBeNull();
  expect(threads.map((chain) => chain.length)).toEqual(
    [...threads.map((chain) => chain.length)].sort((a, b) => b - a),
  );
});

test("the almanac and a year's book are the figures the device works out", async () => {
  const byYear = new Map<number, ThoughtRow[]>();
  for (const row of rows) {
    const year = Number(row.local_date.slice(0, 4));
    byYear.set(year, [...(byYear.get(year) ?? []), row]);
  }
  const years = [...byYear].map(([year, of]) =>
    yearStats(
      year,
      of.map((row) => statRow(row, places)),
    ),
  );
  expect(await get("/almanac")).toEqual(json(lifeStats(years)));
  const year = years.sort((a, b) => b.thoughts - a.thoughts)[0]!;
  expect(await get(`/almanac/${year.year}`)).toEqual(
    json({
      year,
      defining: definingWords(
        year,
        years.filter((each) => each !== year),
      ),
      new_places: newPlaces(year, years),
    }),
  );
  expect((await client.get("/api/v1/almanac/1950", { headers })).status()).toBe(404);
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
  expect(await get("/explore/index")).toEqual(json(index.contents()));
});
