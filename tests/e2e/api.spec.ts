// The rest of `/api/v1` (spec 15): a program with a token lists, changes and throws away
// thoughts by the same rules as the app, reads sketches and places, and takes the whole
// journal out and brings files in.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import type { APIRequestContext } from "@playwright/test";
import { encodeSketch } from "@feed/ink";
import { unzip } from "@feed/shared/archive/zip";
import { ensureSetup, signIn, stack } from "../support/journal.ts";
import { fromRoot } from "../support/paths.ts";
import { empty as emptied } from "../support/app.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
let program: APIRequestContext;
const OWNER = "(select id from auth.users where email = 'owner@feed.local')";
const empty = async () => {
  await emptied(db);
};
test.beforeAll(async ({ playwright, baseURL, browser }) => {
  const request = await playwright.request.newContext({ baseURL });
  await ensureSetup(request);
  await request.dispose();
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
  // A program with nothing but an API token, made by the signed-in owner.
  const page = await browser.newPage({ baseURL });
  const session = await signIn(page);
  const made = await page.request.post("/api/v1/tokens", {
    data: { name: "The API's tests" },
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  const { token } = await made.json();
  await page.close();
  program = await playwright.request.newContext({
    baseURL,
    extraHTTPHeaders: { Authorization: `Bearer ${token}` },
  });
});
test.beforeEach(empty);
test.afterAll(async () => {
  await empty();
  await db.query("delete from fd_api_tokens where name = 'The API''s tests'");
  await program.dispose();
  await db.end();
});

const write = async (data: Record<string, unknown>) =>
  (await (await program.post("/api/v1/thoughts", { data: { tz: "UTC", ...data } })).json()) as {
    id: string;
    updated_at: string;
  };
const refusal = async (response: { status(): number; json(): Promise<unknown> }) => [
  response.status(),
  ((await response.json()) as { error: { code: string } }).error.code,
];

test("thoughts are listed, newest first or as what changed since; changed, with every version kept; and thrown away", async () => {
  const a = await write({ body: "The first. #sea", written_at: "2026-05-01T08:00:00Z" });
  const b = await write({ body: "The second.", written_at: "2026-05-02T08:00:00Z" });
  const c = await write({
    body: "The third, in Tokyo. #sea",
    written_at: "2026-05-02T20:00:00Z",
    tz: "Asia/Tokyo",
  });

  const list = async (query: string) =>
    (await (await program.get(`/api/v1/thoughts${query}`)).json()) as {
      thoughts: { id: string; body: string; revision: number; pinned: boolean }[];
      deleted_ids: string[];
      more: boolean;
    };
  // Newest first, a page at a time.
  expect((await list("")).thoughts.map((t) => t.id)).toEqual([c.id, b.id, a.id]);
  const page = await list("?limit=2");
  expect([page.thoughts.map((t) => t.id), page.more]).toEqual([[c.id, b.id], true]);
  expect((await list("?limit=2&offset=2")).thoughts.map((t) => t.id)).toEqual([a.id]);
  expect((await list("?limit=2&offset=2")).more).toBe(false);
  // By tag, by words, by the days they are on (a thought's day is where it was written).
  expect((await list("?tag=sea")).thoughts.map((t) => t.id)).toEqual([c.id, a.id]);
  expect((await list("?q=second")).thoughts.map((t) => t.id)).toEqual([b.id]);
  expect((await list("?from=2026-05-03")).thoughts.map((t) => t.id)).toEqual([c.id]);
  expect((await list("?to=2026-05-01")).thoughts.map((t) => t.id)).toEqual([a.id]);
  expect(await refusal(await program.get("/api/v1/thoughts?limit=5000"))).toEqual([
    400,
    "bad_request",
  ]);
  expect(await refusal(await program.get("/api/v1/thoughts?from=yesterday"))).toEqual([
    400,
    "bad_request",
  ]);

  // A change keeps the version before it.
  const mark = (await (await program.get(`/api/v1/thoughts/${c.id}`)).json()).updated_at as string;
  await new Promise((resolve) => setTimeout(resolve, 20));
  const edited = await program.patch(`/api/v1/thoughts/${b.id}`, {
    data: { body: "The second, said better.", pinned: true },
  });
  expect(edited.status()).toBe(200);
  expect(await edited.json()).toMatchObject({
    body: "The second, said better.",
    revision: 2,
    pinned: true,
  });
  const revisions = await (await program.get(`/api/v1/thoughts/${b.id}/revisions`)).json();
  expect(revisions.revisions).toMatchObject([{ revision: 1, body: "The second." }]);
  // Moved to another moment and zone: it is on another day.
  expect(
    await (
      await program.patch(`/api/v1/thoughts/${a.id}`, {
        data: { written_at: "2026-04-30T23:30:00Z", tz: "Europe/Lisbon" },
      })
    ).json(),
  ).toMatchObject({ local_date: "2026-05-01", tz: "Europe/Lisbon", revision: 2 });
  expect(await refusal(await program.patch(`/api/v1/thoughts/${a.id}`, { data: {} }))).toEqual([
    400,
    "bad_request",
  ]);
  expect(
    await refusal(await program.patch(`/api/v1/thoughts/${a.id}`, { data: { body: "  " } })),
  ).toEqual([400, "bad_request"]);
  expect(
    await refusal(
      await program.patch(`/api/v1/thoughts/${a.id}`, { data: { tz: "Mars/Olympus" } }),
    ),
  ).toEqual([400, "bad_request"]);
  expect(
    await refusal(await program.patch(`/api/v1/thoughts/${randomUUID()}`, { data: { body: "x" } })),
  ).toEqual([404, "not_found"]);

  // Thrown away: in the trash, out of the list, and told to whoever asks what changed.
  const gone = await program.delete(`/api/v1/thoughts/${c.id}`);
  expect(await gone.json()).toEqual({ ok: true });
  expect(
    (
      await db.query("select deleted_at is not null as trashed from fd_thoughts where id = $1", [
        c.id,
      ])
    ).rows,
  ).toEqual([{ trashed: true }]);
  expect((await program.delete(`/api/v1/thoughts/${c.id}`)).status()).toBe(200);
  expect(await refusal(await program.delete(`/api/v1/thoughts/${randomUUID()}`))).toEqual([
    404,
    "not_found",
  ]);
  expect((await list("")).thoughts.map((t) => t.id)).toEqual([b.id, a.id]);
  const since = await list(`?updated_since=${encodeURIComponent(mark)}`);
  // What changed, oldest change first; what went.
  expect(since.thoughts.map((t) => t.id)).toEqual([b.id, a.id]);
  expect(since.deleted_ids).toEqual([c.id]);
  // Purged for good, it is still told.
  await db.query("delete from fd_thoughts where id = $1", [c.id]);
  expect((await list(`?updated_since=${encodeURIComponent(mark)}`)).deleted_ids).toEqual([c.id]);
  expect(
    await list(`?updated_since=${encodeURIComponent(new Date(Date.now() + 60_000).toISOString())}`),
  ).toMatchObject({ thoughts: [], deleted_ids: [] });
});

test("sketches and places are read; a place is given the owner's own name", async () => {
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
  const [sketch, place] = [randomUUID(), randomUUID()];
  await db.query(
    `insert into fd_sketches (id, user_id, data, aspect) values ($1, ${OWNER}, $2, 'square')`,
    [sketch, drawn],
  );
  await db.query(
    `insert into fd_places (id, user_id, name, lat, lng, source) values ($1, ${OWNER}, 'Alfama, Lisbon', 38.71, -9.13, 'device')`,
    [place],
  );
  await db.query(
    `insert into fd_thoughts (id, user_id, body, written_at, tz, place_id, sketch_id) values ($1, ${OWNER}, 'By the water.', now(), 'UTC', $2, $3)`,
    [randomUUID(), place, sketch],
  );

  expect(await (await program.get(`/api/v1/sketches/${sketch}`)).json()).toEqual({
    id: sketch,
    aspect: "square",
    data: drawn,
  });
  const svg = await program.get(`/api/v1/sketches/${sketch}?format=svg`);
  expect(svg.headers()["content-type"]).toContain("image/svg+xml");
  expect(await svg.text()).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg".*<path d="M/);
  expect(await refusal(await program.get(`/api/v1/sketches/${randomUUID()}`))).toEqual([
    404,
    "not_found",
  ]);

  expect((await (await program.get("/api/v1/places")).json()).places).toEqual([
    { id: place, name: "Alfama, Lisbon", lat: 38.71, lng: -9.13, source: "device", thoughts: 1 },
  ]);
  const renamed = await program.patch(`/api/v1/places/${place}`, { data: { name: "  Home  " } });
  expect(await renamed.json()).toMatchObject({ id: place, name: "Home", source: "owner" });
  expect(
    await refusal(await program.patch(`/api/v1/places/${place}`, { data: { name: " " } })),
  ).toEqual([400, "bad_request"]);
  expect(
    await refusal(
      await program.patch(`/api/v1/places/${randomUUID()}`, { data: { name: "Nowhere" } }),
    ),
  ).toEqual([404, "not_found"]);
});

test("the whole journal comes out as the zip, and files go in once", async () => {
  await write({
    body: "Out it goes. #export",
    written_at: "2026-05-01T08:00:00Z",
    tz: "Europe/Lisbon",
  });
  const out = await program.get("/api/v1/export");
  expect(out.headers()["content-type"]).toBe("application/zip");
  expect(out.headers()["content-disposition"]).toMatch(
    /^attachment; filename="feed-\d{4}-\d{2}-\d{2}\.zip"$/,
  );
  const files = new Map(
    unzip(new Uint8Array(await out.body())).map((entry) => [
      entry.name,
      new TextDecoder().decode(entry.data),
    ]),
  );
  expect([...files.keys()]).toEqual([
    "README.txt",
    "thoughts.jsonl",
    "revisions.jsonl",
    "sketches.jsonl",
    "thoughts/2026/2026-05-01.md",
  ]);
  expect(JSON.parse(files.get("thoughts.jsonl") as string)).toMatchObject({
    format: 1,
    body: "Out it goes. #export",
    tags: ["export"],
  });
  expect(files.get("thoughts/2026/2026-05-01.md")).toBe(
    "# 1 May 2026\n\n## 09:00\n\nOut it goes. #export\n",
  );

  // In: each format by its name, the same file twice, and Feed's own export back again.
  const send = async (data: Record<string, unknown>) =>
    (await program.post("/api/v1/import", { data })).json();
  const csv = readFileSync(fromRoot("tests/fixtures/import/rows.csv"), "utf8");
  expect(await send({ format: "csv", text: csv, tz: "Europe/Lisbon" })).toEqual({
    added: 2,
    already: 0,
    problems: ["Row 4 has no date that can be read."],
  });
  expect(await send({ format: "csv", text: csv, tz: "Europe/Lisbon" })).toMatchObject({
    added: 0,
    already: 2,
  });
  // A long one, too: what it holds is looked up a few at a time.
  const many = ["date,text", ...Array.from({ length: 300 }, (_, i) => `2021-03-04,Line ${i}.`)];
  const long = { format: "csv", text: many.join("\n"), tz: "Europe/Lisbon" };
  expect(await send(long)).toEqual({ added: 300, already: 0, problems: [] });
  expect(await send(long)).toEqual({ added: 0, already: 300, problems: [] });
  expect(
    await send({
      format: "markdown",
      text: readFileSync(fromRoot("tests/fixtures/import/journal.md"), "utf8"),
      tz: "UTC",
    }),
  ).toEqual({ added: 3, already: 0, problems: [] });
  expect(
    await send({
      format: "dayone",
      text: readFileSync(fromRoot("tests/fixtures/import/dayone.json"), "utf8"),
      tz: "UTC",
    }),
  ).toMatchObject({ added: 2 });
  expect(
    await send({ format: "notes", text: "One note.", tz: "UTC", date: "2022-02-02" }),
  ).toMatchObject({ added: 1 });
  expect(await send({ format: "feed", text: files.get("thoughts.jsonl"), tz: "UTC" })).toEqual({
    added: 0,
    already: 1,
    problems: [],
  });
  expect(
    (
      await db.query(
        "select source, count(*)::int as n from fd_thoughts group by source order by source",
      )
    ).rows,
  ).toEqual([
    { source: "api", n: 1 },
    { source: "import:csv", n: 302 },
    { source: "import:dayone", n: 2 },
    { source: "import:markdown", n: 3 },
    { source: "import:notes", n: 1 },
  ]);
  // A place named in a file is one place, however many rows name it.
  expect((await db.query("select name, lat from fd_places order by name")).rows).toEqual([
    { name: "Porto", lat: 41.15 },
    { name: "Prospect Park, Brooklyn", lat: 40.66 },
  ]);
  expect(
    await refusal(
      await program.post("/api/v1/import", { data: { format: "word", text: "x", tz: "UTC" } }),
    ),
  ).toEqual([400, "bad_request"]);
  expect(
    await refusal(
      await program.post("/api/v1/import", {
        data: { format: "csv", text: "a,b\n1,2", tz: "UTC" },
      }),
    ),
  ).toEqual([400, "bad_request"]);
  for (const [data, why] of [
    [{ format: "markdown", text: "Words.", tz: "Mars/One" }, "Unknown time zone: Mars/One."],
    [{ format: "markdown", text: "", tz: "UTC" }, "There is no thought in it."],
  ] as const) {
    const answer = await program.post("/api/v1/import", { data });
    expect([answer.status(), (await answer.json()).error.message]).toEqual([400, why]);
  }
  // Twelve megabytes arrive whole: a proxy cuts what is longer than it was told of.
  const heavy = `date,text\n2021-03-05,"${"x".repeat(12_000_000)}"`;
  expect(await send({ format: "csv", text: heavy, tz: "UTC" })).toMatchObject({
    added: 0,
    problems: [expect.stringContaining("longer than 20,000")],
  });
});

test("none of it without a token", async ({ playwright, baseURL }) => {
  const stranger = await playwright.request.newContext({ baseURL });
  for (const [method, path] of [
    ["get", "/thoughts"],
    ["patch", `/thoughts/${randomUUID()}`],
    ["delete", `/thoughts/${randomUUID()}`],
    ["get", `/thoughts/${randomUUID()}/revisions`],
    ["get", `/sketches/${randomUUID()}`],
    ["get", "/places"],
    ["patch", `/places/${randomUUID()}`],
    ["get", "/export"],
    ["post", "/import"],
  ] as const) {
    const answer = await stranger[method](`/api/v1${path}`, method === "get" ? {} : { data: {} });
    expect(await refusal(answer), `${method} ${path}`).toEqual([401, "unauthorized"]);
  }
  await stranger.dispose();
});
