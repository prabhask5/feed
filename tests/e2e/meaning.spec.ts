// Meaning (spec 14) with the real model, as the full image has it: off, nothing is read and
// no model is in memory; on, the server reads every thought, and thoughts are found by what
// they are about. Needs the model (`pnpm model`); without it the server is as the lite image
// is, and that is what is checked.
import { existsSync } from "node:fs";
import pg from "pg";
import type { Page } from "@playwright/test";
import { ensureSetup, signIn, stack } from "../support/journal.ts";
import { fromRoot } from "../support/paths.ts";
import { expect, test } from "./support/fixtures.ts";

const MODEL = existsSync(fromRoot("apps/web/model/model_quantized.onnx"));
let db: pg.Client;
const OWNER = "(select id from auth.users where email = 'owner@feed.local')";
const empty = () =>
  db.query(
    "truncate fd_thoughts, fd_sketches, fd_places, fd_settings, fd_tombstones, fd_applied_ops cascade",
  );
const id = (n: number) => `018f0000-0000-7000-8000-${String(n).padStart(12, "0")}`;
/** Three things a life is about, each said in words the others do not use. */
const THOUGHTS: [string, string][] = [
  ["sea", "The harbour was grey and very still this morning."],
  ["sea", "Watched the ferry come in late; nobody on the quay minded."],
  ["sea", "Salt on my lips after the swim, cold enough to make me shout."],
  ["sea", "The fishing boats went out before it was light."],
  ["sleep", "Awake at four again, mind going in circles."],
  ["sleep", "Slept nine hours and woke up feeling like a different person."],
  ["sleep", "Insomnia makes the next day feel like wading."],
  ["cooking", "The bread finally rose properly: third attempt."],
  ["cooking", "The kitchen smelled of garlic and butter all evening."],
  ["cooking", "A pot of beans on the stove for four hours."],
];
test.beforeAll(async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext({ baseURL });
  await ensureSetup(request);
  await request.dispose();
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
});
test.beforeEach(async () => {
  await empty();
  for (const [n, [, body]] of THOUGHTS.entries())
    await db.query(
      `insert into fd_thoughts (id, user_id, body, written_at, tz) values ($1, ${OWNER}, $2, $3, 'UTC')`,
      [id(n + 1), body, new Date(Date.UTC(2026, 0, 1 + n, 12)).toISOString()],
    );
});
test.afterAll(async () => {
  await empty();
  await db.end();
});

const themeOf = (thought: string) => THOUGHTS[Number(thought.slice(-2)) - 1]![0];
async function open(page: Page) {
  await page.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
  const session = await signIn(page);
  await page.goto("/");
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "settings" }).click();
  const headers = { Authorization: `Bearer ${session.access_token}` };
  return {
    status: async () => (await page.request.get("/api/v1/meaning", { headers })).json(),
    related: (thought: string) =>
      page.request.get(`/api/v1/thoughts/${thought}/related?k=3`, { headers }),
    search: (q: string) =>
      page.request.post("/api/v1/search/meaning", { headers, data: { q, k: 3 } }),
    read: () => page.request.post("/api/v1/meaning/read", { headers }),
  };
}
const settings = (page: Page) => page.getByRole("dialog", { name: "Settings" });

test("off, nothing is read and no model is in memory; on, every thought is read and found by what it is about", async ({
  page,
}) => {
  test.skip(
    !MODEL,
    "reason: the model has not been fetched (`pnpm model`); the lite server is tested below",
  );
  test.slow();
  const api = await open(page);
  const button = settings(page).getByRole("button", { name: "find thoughts by meaning" });
  await expect(button).toHaveAttribute("aria-pressed", "false");
  // Off: the server can, and has not: nothing read, no model loaded, and the questions refused.
  expect(await api.status()).toMatchObject({
    on: false,
    available: true,
    model: "all-MiniLM-L6-v2-q8",
    thoughts: 10,
    embedded: 0,
    loaded: false,
  });
  for (const refused of [await api.related(id(1)), await api.search("the sea")]) {
    expect(refused.status()).toBe(409);
    expect((await refused.json()).error.message).toBe("Meaning is switched off.");
  }
  expect((await api.status()).loaded).toBe(false);
  expect((await db.query("select count(*)::int as n from fd_embeddings")).rows[0].n).toBe(0);

  // On: the reading begins without waiting for the minute, and Settings says how far it has come.
  await button.click();
  await expect(settings(page).locator(".meaning-said")).toHaveText(
    "All 10 thoughts have been read.",
    { timeout: 60_000 },
  );
  expect(await api.status()).toMatchObject({ on: true, embedded: 10, loaded: true });

  // Echoes: the nearest thoughts are about the same thing, and never of the same day.
  const near = (await (await api.related(id(1))).json()).near as { id: string; distance: number }[];
  expect(near).toHaveLength(3);
  // (The model is a small one: the nearest is of its kind, and most of the three; spec 14
  // records how often it is right on the labelled fixture.)
  expect(themeOf(near[0]!.id)).toBe("sea");
  expect(near.filter((each) => themeOf(each.id) === "sea").length).toBeGreaterThanOrEqual(2);
  expect(near.map((each) => each.id)).not.toContain(id(1));
  expect(near[0]!.distance).toBeLessThanOrEqual(near[2]!.distance);
  // By idea: words that are in none of the thoughts find the thoughts about them.
  for (const [q, theme] of [
    ["boats and the ocean", "sea"],
    ["I could not get any rest last night", "sleep"],
    ["making dinner", "cooking"],
  ] as const) {
    const found = (await (await api.search(q)).json()).near as { id: string }[];
    expect(themeOf(found[0]!.id), q).toBe(theme);
    expect(found.filter((each) => themeOf(each.id) === theme).length, q).toBeGreaterThanOrEqual(2);
  }
  expect((await api.search(" ")).status()).toBe(400);

  // On the screens. A thought's sheet has its echoes below everything else, each a way to that thought.
  await settings(page).getByRole("button", { name: "close" }).click();
  await page.goto(`/t/${id(1)}`, { waitUntil: "domcontentloaded" });
  const echoes = page
    .getByRole("dialog", { name: "A thought" })
    .getByRole("list", { name: "Echoes" });
  await expect(echoes.getByRole("listitem")).toHaveCount(5, { timeout: 20_000 });
  await expect(echoes.getByRole("listitem").first()).toContainText("an echo:");
  expect(await echoes.getByRole("link").first().getAttribute("href")).toBe(`/t/${near[0]!.id}`);
  // Search has "ideas" beside "words": words that are in no thought find the thoughts about them.
  await page.goto("/search", { waitUntil: "domcontentloaded" });
  const by = page.getByRole("group", { name: "Search by" });
  await expect(by.getByRole("button", { name: "words" })).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Search your thoughts").fill("boats and the ocean");
  await expect(page.getByRole("status").filter({ hasText: "found" })).toHaveText(
    "0 thoughts found",
  );
  await by.getByRole("button", { name: "ideas" }).click();
  await expect(page.getByRole("status").filter({ hasText: "nearest" })).toHaveText(
    "the 10 nearest",
    { timeout: 20_000 },
  );
  const first = page
    .getByRole("region", { name: "Nearest in meaning" })
    .locator(".thought .body")
    .first();
  const nearest = await first.textContent();
  expect(THOUGHTS.find(([, body]) => body === nearest)?.[0]).toBe("sea");
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "settings" }).click();

  // The constellation: the server has laid the thoughts out, and the device fetches the sheet and keeps it.
  await page.goto("/explore", { waitUntil: "domcontentloaded" });
  await page.getByRole("link", { name: "Constellation" }).click();
  const sky = page.locator(".constellation");
  await expect(sky).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  await expect(sky).toHaveAttribute("data-from", "server");
  await expect(page.locator(".constellation-said")).toContainText("10 thoughts, in ");
  await expect(page.locator(".constellation-sheet")).toHaveAttribute("data-drawn", "10");
  // The slider takes thoughts away from the newest back: at its first day only the first is drawn.
  const slider = page.getByLabel("Thoughts up to");
  await slider.fill((await slider.getAttribute("min")) as string);
  await expect(page.locator(".constellation-sheet")).toHaveAttribute("data-drawn", "1");
  await expect(page.locator(".constellation-time")).toContainText("up to 1 January 2026");
  // Its gatherings are named by words of the thoughts in them.
  const names = (
    await page.getByRole("list", { name: "Gatherings" }).getByRole("button").allTextContents()
  ).join(" ");
  expect(
    THOUGHTS.some(([, body]) =>
      names.split(/[ ·]+/).some((word) => word.length > 2 && body.toLowerCase().includes(word)),
    ),
  ).toBe(true);
  // With no network it is there all the same, from what the device kept.
  await expect
    .poll(
      () =>
        page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
      { timeout: 20_000 },
    )
    .toBe("activated");
  await page.context().setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(sky).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  await expect(sky).toHaveAttribute("data-from", "kept");
  await expect(page.locator(".constellation-sheet")).toHaveAttribute("data-drawn", "10");
  await page.context().setOffline(false);
  // And the almanac has the themes over time.
  await page.goto("/almanac", { waitUntil: "domcontentloaded" });
  const themes = page.getByRole("region", { name: "Themes over time" });
  await expect(themes).toBeVisible({ timeout: 20_000 });
  await expect(themes.getByRole("img")).toHaveAttribute("aria-label", /from 2026 to 2026$/);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "settings" }).click();

  // An edit is read again; a thought thrown away is no longer found.
  await db.query(
    "update fd_thoughts set body = 'Roasted a chicken with lemon.', revision = revision + 1 where id = $1",
    [id(4)],
  );
  await db.query("update fd_thoughts set deleted_at = now() where id = $1", [id(3)]);
  await expect
    .poll(
      async () => {
        await api.read();
        return (await db.query("select revision from fd_embeddings where thought_id = $1", [id(4)]))
          .rows[0]?.revision;
      },
      { timeout: 30_000 },
    )
    .toBe(2);
  const dinner = (await (await api.search("making dinner")).json()).near as { id: string }[];
  expect(dinner.map((each) => each.id)).toContain(id(4));
  const sea = (await (await api.search("boats and the ocean")).json()).near as { id: string }[];
  expect(sea.map((each) => each.id)).not.toContain(id(3));

  // Off again: the questions are refused, and what was read is kept for when it is on again.
  await settings(page).getByRole("button", { name: "finding by meaning is on" }).click();
  await expect.poll(async () => (await api.status()).on).toBe(false);
  expect((await api.search("the sea")).status()).toBe(409);
  // And nothing of it is on the screens: no echoes, and no "ideas" in search.
  await page.goto("/search", { waitUntil: "domcontentloaded" });
  await expect(page.getByLabel("Search your thoughts")).toBeVisible();
  await expect(page.getByRole("group", { name: "Search by" })).toHaveCount(0);
  await page.goto(`/t/${id(1)}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("dialog", { name: "A thought" })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.getByRole("list", { name: "Echoes" })).toHaveCount(0);
  await page.goto("/explore", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("link", { name: "Riffle" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Constellation" })).toHaveCount(0);
});

test("a server with no model says that meaning is not available, and offers nothing", async ({
  page,
}) => {
  test.skip(
    MODEL,
    "reason: this server has the model; the lite image is checked by tests/image/smoke.sh",
  );
  const api = await open(page);
  expect(await api.status()).toMatchObject({ available: false, reason: "no-model", loaded: false });
  await expect(settings(page).locator(".meaning-said")).toHaveText(
    "Not available on this server: it has no embedding model (the lite image).",
  );
  await expect(
    settings(page).getByRole("button", { name: "find thoughts by meaning" }),
  ).toBeDisabled();
  expect((await api.search("the sea")).status()).toBe(409);
});
