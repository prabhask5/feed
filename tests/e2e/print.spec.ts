// The printable year (spec 15): a year laid out as a book of A5 pages. No thought is split
// between two pages, every page says its number, and the index at the back sends the reader
// to the pages its words are on.
import pg from "pg";
import { encodeSketch } from "@feed/ink";
import { ensureSetup, signIn, stack } from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
const OWNER = "(select id from auth.users where email = 'owner@feed.local')";
const empty = () =>
  db.query("truncate fd_thoughts, fd_sketches, fd_places, fd_tombstones, fd_applied_ops cascade");
const id = (n: number) => `018f0000-0000-7000-8000-${String(n).padStart(12, "0")}`;
/** A hundred and forty thoughts of 2025, short and long, and some of the years beside it. */
const TAGS = ["sea", "work", "garden"];
test.beforeAll(async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext({ baseURL });
  await ensureSetup(request);
  await request.dispose();
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
  await empty();
  await db.query(
    `insert into fd_places (id, user_id, name, lat, lng, source) values ($1, ${OWNER}, 'The harbour', 38.7, -9.1, 'owner'), ($2, ${OWNER}, 'Home', 38.72, -9.14, 'owner')`,
    [id(9001), id(9002)],
  );
  const drawn = encodeSketch({
    aspect: "landscape",
    strokes: [
      {
        tool: "pen",
        ink: 2,
        size: 4,
        points: [
          [100, 100, 0.5, 0],
          [400, 300, 0.6, 60],
        ],
      },
    ],
  });
  await db.query(
    `insert into fd_sketches (id, user_id, data, aspect) values ($1, ${OWNER}, $2, 'landscape')`,
    [id(8001), drawn],
  );
  const rows: unknown[][] = [];
  for (let n = 0; n < 140; n++) {
    const day = 1 + Math.floor((n * 364) / 140);
    const at = new Date(Date.UTC(2025, 0, day, 8 + (n % 12), (n * 7) % 60)).toISOString();
    const long = n % 9 === 0;
    const words = long
      ? Array.from(
          { length: 6 + (n % 5) },
          (_, k) =>
            `Paragraph ${k + 1} of thought ${n}, which runs on for a while about the weather, the ferry, and what was said at supper.`,
        ).join("\n\n")
      : `Thought ${n}, a short one.`;
    const tag = n % 4 === 0 ? ` #${TAGS[(n / 4) % 3]}` : "";
    rows.push([
      id(n + 1),
      `${words}${tag}`,
      at,
      n % 10 === 0 ? id(9001) : n % 10 === 5 ? id(9002) : null,
      n === 33 ? id(8001) : null,
    ]);
  }
  rows.push([id(5001), "The year before. #sea", "2024-12-31T12:00:00Z", id(9001), null]);
  rows.push([id(5002), "The year after. #work", "2026-01-01T12:00:00Z", null, null]);
  for (const row of rows) {
    await db.query(
      `insert into fd_thoughts (id, user_id, body, written_at, tz, place_id, sketch_id) values ($1, ${OWNER}, $2, $3, 'UTC', $4, $5)`,
      row,
    );
  }
});
test.afterAll(async () => {
  await empty();
  await db.end();
});

test("a year is a book of A5 pages: no thought split, every page numbered, the index right", async ({
  page,
  browserName,
}) => {
  test.slow();
  await page.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
  await signIn(page);
  // The journal is opened first, so that the device has it.
  await page.goto("/");
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
  const fresh = await page.context().newPage();
  await fresh.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
  await fresh.goto("/almanac/2025/print");
  const book = fresh.locator(".print-book");
  await expect(book).toHaveAttribute("data-state", "ready", { timeout: 60_000 });
  await expect(fresh.getByRole("heading", { level: 1 })).toHaveText("2025");
  await expect(fresh.getByRole("button", { name: "print, or save as a PDF" })).toBeVisible();

  await fresh.emulateMedia({ media: "print" });
  const read = await fresh.evaluate(() => {
    const mm = (n: number) => (n * 96) / 25.4;
    const pages = [...document.querySelectorAll<HTMLElement>(".print-page:not(.print-measure)")];
    return {
      size: [mm(148), mm(210)],
      pages: pages.map((sheet) => {
        const box = sheet.getBoundingClientRect();
        const inner = (sheet.querySelector(".print-body") as HTMLElement).getBoundingClientRect();
        const blocks = [...sheet.querySelectorAll<HTMLElement>(".print-body > *")];
        return {
          width: box.width,
          height: box.height,
          number: sheet.querySelector(".print-number")?.textContent ?? "",
          // How far the lowest thing on the page reaches below the room it has.
          over: Math.max(
            0,
            ...blocks.map((block) => block.getBoundingClientRect().bottom - inner.bottom),
          ),
          thoughts: [...sheet.querySelectorAll<HTMLElement>("[data-thought]")].map((t) => ({
            id: t.dataset.thought as string,
            text: t.querySelector(".print-words")?.textContent ?? "",
            place: t.dataset.place ?? "",
            sketch: t.querySelector("svg path") !== null,
          })),
          index: [...sheet.querySelectorAll<HTMLElement>("[data-index]")].map(
            (entry) =>
              [
                entry.dataset.index as string,
                entry.querySelector(".print-pages")?.textContent ?? "",
              ] as [string, string],
          ),
        };
      }),
      buttons: [...document.querySelectorAll<HTMLElement>(".print-bar")].filter(
        (bar) => getComputedStyle(bar).display !== "none",
      ).length,
    };
  });
  // Every page is A5, says its number, and holds all of what is on it.
  expect(read.pages.length).toBeGreaterThan(8);
  read.pages.forEach((sheet, n) => {
    expect(Math.abs(sheet.width - read.size[0]!), `page ${n + 1} width`).toBeLessThan(1);
    expect(Math.abs(sheet.height - read.size[1]!), `page ${n + 1} height`).toBeLessThan(1);
    expect(sheet.over, `page ${n + 1} overflows`).toBeLessThanOrEqual(0.5);
    expect(sheet.number).toBe(n === 0 ? "" : String(n + 1));
  });
  expect(read.buttons).toBe(0);
  // Every thought of the year once, whole, in the order of time; none of another year.
  const thoughts = read.pages.flatMap((sheet, n) =>
    sheet.thoughts.map((t) => ({ ...t, page: n + 1 })),
  );
  expect(thoughts.map((t) => t.id)).toEqual(Array.from({ length: 140 }, (_, n) => id(n + 1)));
  expect(thoughts[9]!.text).toContain("Paragraph 1 of thought 9,");
  expect(thoughts[9]!.text).toContain("Paragraph 10 of thought 9,");
  expect(thoughts.find((t) => t.id === id(34))!.sketch).toBe(true);
  // The index: each tag and each place, with the pages its thoughts are on.
  const index = new Map(read.pages.flatMap((sheet) => sheet.index));
  const pagesOf = (keep: (t: (typeof thoughts)[number]) => boolean) =>
    [...new Set(thoughts.filter(keep).map((t) => t.page))].join(", ");
  expect([...index.keys()]).toEqual(["#garden", "#sea", "#work", "Home", "The harbour"]);
  for (const tag of TAGS)
    expect(index.get(`#${tag}`), tag).toBe(pagesOf((t) => t.text.includes(`#${tag}`)));
  expect(index.get("The harbour")).toBe(pagesOf((t) => t.place === "The harbour"));
  expect(index.get("Home")).toBe(pagesOf((t) => t.place === "Home"));
  expect(index.get("#sea")!.split(", ").length).toBeGreaterThan(3);
  // The index comes after the last thought.
  const firstIndex = read.pages.findIndex((sheet) => sheet.index.length > 0);
  expect(firstIndex).toBeGreaterThan(
    read.pages.findLastIndex((sheet) => sheet.thoughts.length > 0),
  );

  // And the PDF has a page for each (only Chromium makes PDFs).
  if (browserName === "chromium" && !test.info().project.name.includes("iphone")) {
    const pdf = await fresh.pdf({ preferCSSPageSize: true, printBackground: true });
    const made = pdf.toString("latin1").match(/\/Type\s*\/Page\b(?!s)/g)?.length ?? 0;
    expect(made).toBe(read.pages.length);
    // A5, in points (148 × 210 mm is 419.5 × 595.3; Chromium writes 420 × 594.96).
    expect(pdf.toString("latin1")).toMatch(
      /\/MediaBox\s*\[\s*0 0 4(19|20)(\.\d+)? 59[4-6](\.\d+)?\s*\]/,
    );
  }
  await fresh.close();
});

test("a year with nothing in it says so, and the year book links to its print", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
  await signIn(page);
  await page.goto("/");
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
  await page.goto("/almanac?year=2025", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("link", { name: "print this year" })).toHaveAttribute(
    "href",
    "/almanac/2025/print",
  );
  const other = await page.context().newPage();
  await other.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
  await other.goto("/almanac/1999/print");
  await expect(other.locator(".print-book")).toHaveAttribute("data-state", "empty", {
    timeout: 30_000,
  });
  await expect(other.getByText("Nothing was written in 1999.")).toBeVisible();
  await other.close();
});
