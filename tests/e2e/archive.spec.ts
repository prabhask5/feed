// The journal out as files and back (spec 15): an export is one zip that reads without Feed,
// bringing it into an empty journal gives the same journal, and each other kind of file is
// read, shown before anything is written, and brought in once however often it is asked.
import { readFileSync } from "node:fs";
import pg from "pg";
import type { Browser, Page } from "@playwright/test";
import { encodeSketch } from "@feed/ink";
import { unzip } from "@feed/shared/archive/zip";
import { fromRoot } from "../support/paths.ts";
import { ensureSetup, signIn, stack } from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext({ baseURL });
  await ensureSetup(request);
  await request.dispose();
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
});
const empty = async () => {
  await db.query(
    "truncate fd_thoughts, fd_sketches, fd_places, fd_settings, fd_tombstones, fd_applied_ops cascade",
  );
  await db.query("delete from fd_prompts where not is_builtin");
};
test.beforeEach(empty);
test.afterAll(async () => {
  await empty();
  await db.end();
});

const OWNER = "(select id from auth.users where email = 'owner@feed.local')";
const id = (n: number) => `018f0000-0000-7000-8000-${String(n).padStart(12, "0")}`;
const fixture = (name: string) => fromRoot(`tests/fixtures/import/${name}`);
const settings = (page: Page) => page.getByRole("dialog", { name: "Settings" });
const said = (page: Page) => settings(page).locator(".archive-said");
const preview = (page: Page) =>
  settings(page).getByRole("group", { name: "What would be brought in" });

async function open(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
  await signIn(page);
  await page.goto("/");
  await expect(page.getByLabel("what’s on your mind")).toBeFocused();
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "settings" }).click();
  await expect(settings(page).getByRole("button", { name: "export everything" })).toBeVisible();
}
/** A fresh device: nothing of the journal on it. */
async function another(browser: Browser, page: Page): Promise<Page> {
  const context = await browser.newContext({
    viewport: page.viewportSize(),
    baseURL: new URL(page.url()).origin,
  });
  return context.newPage();
}
/** The journal as the server has it, by what an export must carry. */
const journal = async () =>
  (
    await db.query(
      `select t.id, t.body, t.written_at, t.tz, t.local_date::text, t.lat, t.lng, pl.name as place,
              t.reply_to, pr.text as prompt, pr.is_builtin, s.data as sketch, s.aspect, t.pinned, t.source, t.tags
         from fd_thoughts t
         left join fd_places pl on pl.id = t.place_id
         left join fd_prompts pr on pr.id = t.prompt_id
         left join fd_sketches s on s.id = t.sketch_id
        where t.deleted_at is null
        order by t.id`,
    )
  ).rows;
async function bringIn(page: Page, files: string | string[]): Promise<void> {
  await settings(page).getByLabel("A file to bring in").setInputFiles(files);
  await expect(preview(page)).toBeVisible();
}

test("an export is one zip of plain files; brought into an empty journal it is the same journal, and a second time adds nothing", async ({
  page,
  browser,
}) => {
  test.slow();
  const drawn = encodeSketch({
    aspect: "landscape",
    strokes: [
      {
        tool: "pen",
        ink: 2,
        size: 4,
        points: [
          [100, 100, 0.5, 0],
          [300, 180, 0.7, 40],
          [520, 140, 0.4, 90],
        ],
      },
    ],
  });
  await db.query(
    `insert into fd_places (id, user_id, name, lat, lng, source) values ($1, ${OWNER}, 'The harbour', 38.70712, -9.13633, 'owner')`,
    [id(900)],
  );
  await db.query(
    `insert into fd_sketches (id, user_id, data, aspect) values ($1, ${OWNER}, $2, 'landscape')`,
    [id(800), drawn],
  );
  await db.query(
    `insert into fd_prompts (id, user_id, text, is_builtin) values ($1, ${OWNER}, 'What did the harbour look like this morning?', false)`,
    [id(700)],
  );
  const builtin = (
    await db.query("select id, text from fd_prompts where is_builtin order by id limit 1")
  ).rows[0];
  const rows: [number, string, string, string, Record<string, unknown>][] = [
    [
      1,
      "Grey, and very still. #harbour",
      "2024-03-14T08:41:00Z",
      "Europe/Lisbon",
      { place_id: id(900), lat: 38.70712, lng: -9.13633, prompt_id: id(700), pinned: true },
    ],
    [2, "It cleared by ten.", "2024-03-14T10:02:00Z", "Europe/Lisbon", { reply_to: id(1) }],
    [3, "", "2024-03-14T23:30:00Z", "Asia/Tokyo", { sketch_id: id(800) }],
    [
      4,
      'Café, déjà vu — 東京, and a "quote".\nOn two lines.',
      "2025-01-01T00:00:00Z",
      "Asia/Tokyo",
      { prompt_id: builtin.id, source: "shortcut" },
    ],
    [
      5,
      "In the trash: not exported.",
      "2025-01-02T00:00:00Z",
      "UTC",
      { deleted_at: "2025-01-03T00:00:00Z" },
    ],
  ];
  for (const [n, body, at, tz, more] of rows) {
    const columns = Object.keys(more);
    await db.query(
      `insert into fd_thoughts (id, user_id, body, written_at, tz${columns.map((c) => `, ${c}`).join("")})
       values ($1, ${OWNER}, $2, $3, $4${columns.map((_, i) => `, $${i + 5}`).join("")})`,
      [id(n), body, at, tz, ...Object.values(more)],
    );
  }
  // One of them was edited: its earlier words are kept.
  await db.query(
    `insert into fd_thought_revisions (thought_id, revision, user_id, body, written_at) values ($1, 1, ${OWNER}, 'It cleared by nine.', '2024-03-14T10:02:00Z')`,
    [id(2)],
  );
  const before = await journal();
  expect(before).toHaveLength(4);

  await open(page);
  await settings(page).getByRole("button", { name: "export everything" }).click();
  await expect(said(page)).toContainText("4 thoughts and 1 sketch are in the file.", {
    timeout: 30_000,
  });
  const link = said(page).getByRole("link");
  await expect(link).toHaveAttribute("download", /^feed-\d{4}-\d{2}-\d{2}\.zip$/);
  // Saved as a browser saves it.
  const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
  expect(download.suggestedFilename()).toMatch(/^feed-\d{4}-\d{2}-\d{2}\.zip$/);
  const bytes = readFileSync(await download.path());
  const files = new Map(
    unzip(new Uint8Array(bytes)).map((entry) => [entry.name, new TextDecoder().decode(entry.data)]),
  );
  expect([...files.keys()]).toEqual([
    "README.txt",
    "thoughts.jsonl",
    "revisions.jsonl",
    "sketches.jsonl",
    `sketches/${id(800)}.svg`,
    "thoughts/2024/2024-03-14.md",
    "thoughts/2024/2024-03-15.md",
    "thoughts/2025/2025-01-01.md",
  ]);
  expect(files.get("README.txt")).toContain("Format 1. 4 thoughts, 1 sketches.");
  const lines = (files.get("thoughts.jsonl") as string)
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(lines.map((line) => line.id)).toEqual([id(1), id(2), id(3), id(4)]);
  expect(lines[0]).toMatchObject({
    format: 1,
    body: "Grey, and very still. #harbour",
    written_at: "2024-03-14T08:41:00.000Z",
    tz: "Europe/Lisbon",
    local_date: "2024-03-14",
    lat: 38.70712,
    lng: -9.13633,
    place: "The harbour",
    prompt: "What did the harbour look like this morning?",
    prompt_builtin: false,
    pinned: true,
    tags: ["harbour"],
    source: "app",
  });
  expect(lines[3]).toMatchObject({
    prompt: builtin.text,
    prompt_builtin: true,
    source: "shortcut",
  });
  expect(files.get("thoughts/2024/2024-03-14.md")).toBe(
    "# 14 March 2024\n\n## 08:41 · The harbour\n\n> What did the harbour look like this morning?\n\nGrey, and very still. #harbour\n\n## 10:02\n\nIt cleared by ten.\n",
  );
  expect(files.get("thoughts/2024/2024-03-15.md")).toBe(
    `# 15 March 2024\n\n## 08:30\n\n![a sketch](../../sketches/${id(800)}.svg)\n`,
  );
  expect(files.get(`sketches/${id(800)}.svg`)).toMatch(
    /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+".*<path d="M[^"]+" fill="#2f5f93"\/><\/svg>\n$/,
  );
  expect(JSON.parse(files.get("sketches.jsonl") as string)).toEqual({
    id: id(800),
    aspect: "landscape",
    data: drawn,
  });
  expect(JSON.parse(files.get("revisions.jsonl") as string)).toMatchObject({
    thought_id: id(2),
    revision: 1,
    body: "It cleared by nine.",
  });

  // An empty journal, and a device that has never seen the old one.
  await empty();
  const fresh = await another(browser, page);
  await open(fresh);
  await bringIn(fresh, {
    name: "feed-export.zip",
    mimeType: "application/zip",
    buffer: bytes,
  } as never);
  await expect(preview(fresh)).toContainText(
    "4 thoughts, from 2024-03-14 to 2025-01-01, read as an export of Feed.",
  );
  // Nothing is written before the owner says so.
  expect((await db.query("select count(*)::int as n from fd_thoughts")).rows[0].n).toBe(0);
  await preview(fresh).getByRole("button", { name: "bring them in" }).click();
  await expect(said(fresh)).toHaveText("4 thoughts brought in; 0 were here already.", {
    timeout: 30_000,
  });
  await expect.poll(journal, { timeout: 30_000 }).toEqual(before);

  // The same file again: nothing.
  await bringIn(fresh, {
    name: "feed-export.zip",
    mimeType: "application/zip",
    buffer: bytes,
  } as never);
  await preview(fresh).getByRole("button", { name: "bring them in" }).click();
  await expect(said(fresh)).toHaveText("0 thoughts brought in; 4 were here already.");
  await fresh.waitForTimeout(1500);
  expect(await journal()).toEqual(before);
  expect((await db.query("select count(*)::int as n from fd_places")).rows[0].n).toBe(1);
  await fresh.context().close();
});

test("each kind of file is shown before it is brought in, brought in once, and never twice", async ({
  page,
}) => {
  test.slow();
  await open(page);
  const bodies = async (source: string) =>
    (
      await db.query(
        "select t.body, t.written_at, t.tz, pl.name as place, t.lat from fd_thoughts t left join fd_places pl on pl.id = t.place_id where t.source = $1 order by t.written_at",
        [source],
      )
    ).rows.map((row) => [
      row.body,
      (row.written_at as Date).toISOString(),
      row.tz,
      row.place,
      row.lat,
    ]);
  const tz = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const twice = async (
    files: string | string[],
    first: string,
    again: string,
    before?: () => Promise<void>,
  ) => {
    await bringIn(page, files);
    await before?.();
    await preview(page).getByRole("button", { name: "bring them in" }).click();
    await expect(said(page)).toHaveText(first);
    await bringIn(page, files);
    await before?.();
    await preview(page).getByRole("button", { name: "bring them in" }).click();
    await expect(said(page)).toHaveText(again);
  };

  // Markdown: date and time headings.
  await bringIn(page, fixture("journal.md"));
  await expect(preview(page)).toContainText(
    "3 thoughts, from 2019-03-14 to 2019-03-15, read as Markdown or plain text.",
  );
  await expect(preview(page).locator("li").first()).toHaveText(
    "The ferry was late, and nobody minded.",
  );
  // "leave it" brings nothing.
  await preview(page).getByRole("button", { name: "leave it" }).click();
  await expect(preview(page)).toHaveCount(0);
  await twice(
    fixture("journal.md"),
    "3 thoughts brought in; 0 were here already.",
    "0 thoughts brought in; 3 were here already.",
  );
  await expect
    .poll(async () => (await bodies("import:markdown")).map((row) => row[0]))
    .toEqual([
      "The ferry was late, and nobody minded.",
      "A minute later, still nobody minded.",
      "No time on this one: it gets noon.",
    ]);
  expect((await bodies("import:markdown")).every((row) => row[2] === tz)).toBe(true);

  // CSV: the columns are guessed, shown, and can be changed; a row that cannot be read is said.
  await bringIn(page, fixture("rows.csv"));
  await expect(preview(page)).toContainText(
    "2 thoughts, from 2020-05-01 to 2020-05-02, read as CSV.",
  );
  await expect(preview(page).getByLabel("the text")).toHaveValue("1");
  await expect(preview(page).locator("summary")).toHaveText("1 thing could not be read");
  // Mapped wrongly, nothing can be read; mapped back, it can.
  await preview(page).getByLabel("the date").selectOption("2");
  await expect(preview(page)).toContainText("Nothing in it can be brought in.");
  await expect(preview(page).getByRole("button", { name: "bring them in" })).toBeDisabled();
  await preview(page).getByLabel("the date").selectOption("0");
  await expect(preview(page)).toContainText("2 thoughts,");
  await preview(page).getByRole("button", { name: "leave it" }).click();
  await twice(
    fixture("rows.csv"),
    "2 thoughts brought in; 0 were here already.",
    "0 thoughts brought in; 2 were here already.",
  );
  await expect
    .poll(() => bodies("import:csv"))
    .toEqual([
      ["Coffee, then rain.", expect.any(String), tz, "Porto", 41.15],
      ["A row with a zone.", "2020-05-02T12:00:00.000Z", tz, null, null],
    ]);

  // Day One.
  await bringIn(page, fixture("dayone.json"));
  await expect(preview(page)).toContainText(
    "2 thoughts, from 2021-08-09 to 2021-08-10, read as Day One.",
  );
  await preview(page).getByRole("button", { name: "leave it" }).click();
  await twice(
    fixture("dayone.json"),
    "2 thoughts brought in; 0 were here already.",
    "0 thoughts brought in; 2 were here already.",
  );
  await expect
    .poll(() => bodies("import:dayone"))
    .toEqual([
      [
        "A walk. Then tea!",
        "2021-08-09T17:20:00.000Z",
        "America/New_York",
        "Prospect Park, Brooklyn",
        40.66,
      ],
      ["An entry with no place.", "2021-08-10T09:00:00.000Z", tz, null, null],
    ]);

  // A note exported as text: one note, one thought, on the date in its name.
  const note = fixture("2022-02-02 shopping.txt");
  expect(readFileSync(note, "utf8")).toContain("milk");
  const asNotes = async () => {
    const box = preview(page).getByLabel("each file is one thought (notes)");
    if (!(await box.isChecked())) await box.check();
    await expect(preview(page)).toContainText(
      "1 thought, on 2022-02-02, read as notes, one thought each.",
    );
  };
  await twice(
    note,
    "1 thought brought in; 0 were here already.",
    "0 thoughts brought in; 1 were here already.",
    asNotes,
  );
  await expect
    .poll(async () => (await bodies("import:notes")).map((row) => row[0]))
    .toEqual(["Shopping\n\nmilk, and the good bread"]);

  // And they are in the journal, on their days.
  await settings(page).getByRole("button", { name: "close" }).click();
  expect((await db.query("select count(*)::int as n from fd_thoughts")).rows[0].n).toBe(8);
  expect((await db.query("select count(*)::int as n from fd_places")).rows[0].n).toBe(2);
});
