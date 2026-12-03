// Place on the journal's page (spec 10): asked for only when the owner has switched it on
// from a button on this device, named on the device, shared by thoughts written in the same
// spot, renamed and forgotten at the owner's word.
import pg from "pg";
import type { Page } from "@playwright/test";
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
test.beforeEach(() =>
  db.query("truncate fd_thoughts, fd_places, fd_settings, fd_tombstones, fd_applied_ops cascade"),
);
test.afterAll(() => db.end());

const BUSHWICK = { latitude: 40.6782, longitude: -73.9442 };
const field = (page: Page) => page.getByLabel("what’s on your mind");
const days = (page: Page) => page.locator(".days");
const thought = (page: Page, words: string) => days(page).locator(".thought", { hasText: words });
const sheet = (page: Page) => page.getByRole("dialog", { name: "A thought" });
async function open(page: Page): Promise<void> {
  await signIn(page);
  await page.goto("/");
  await expect(field(page)).toBeFocused();
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
}
async function stamp(page: Page, body: string): Promise<void> {
  await field(page).fill(body);
  await field(page).press("ControlOrMeta+Enter");
  await expect(thought(page, body)).toBeVisible();
}
/** Counts every question put to the browser about where the device is. */
const spy = (page: Page) =>
  page.addInitScript(() => {
    const asked = { count: 0 };
    (window as unknown as { __asked: typeof asked }).__asked = asked;
    const geo = navigator.geolocation;
    const [get, watch] = [geo.getCurrentPosition.bind(geo), geo.watchPosition.bind(geo)];
    geo.getCurrentPosition = (...args) => (asked.count++, get(...args));
    geo.watchPosition = (...args) => (asked.count++, watch(...args));
  });
const asked = (page: Page) =>
  page.evaluate(() => (window as unknown as { __asked: { count: number } }).__asked.count);
const switchOn = async (page: Page) => {
  await page.getByRole("button", { name: "settings" }).click();
  const place = page.getByRole("switch", { name: "Stamp where I am" });
  await expect(place).toHaveAttribute("aria-checked", "false");
  await place.click();
  await expect(place).toHaveAttribute("aria-checked", "true");
  await page
    .getByRole("dialog", { name: "Settings" })
    .getByRole("button", { name: "close" })
    .click();
};
const places = async () =>
  (await db.query("select id, name, lat, lng, source from fd_places order by created_at")).rows;
const rowOf = async (words: string) =>
  (await db.query("select lat, lng, place_id, revision from fd_thoughts where body = $1", [words]))
    .rows[0];

test("with place off, the device is never asked where it is", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(BUSHWICK);
  await spy(page);
  await open(page);
  await stamp(page, "Written with place off.");
  await expect
    .poll(() => rowOf("Written with place off."))
    .toMatchObject({ lat: null, place_id: null });
  await expect(page.locator(".place-chip")).toHaveCount(0);
  expect(await asked(page)).toBe(0);

  // On in the owner's settings, from another device: this one has not been allowed to ask,
  // and does not, until the owner says so here.
  await db.query(
    "insert into fd_settings (user_id, place) select id, true from auth.users where email = 'owner@feed.local'",
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
  await stamp(page, "Still not asked.");
  await page.waitForTimeout(500);
  expect(await asked(page)).toBe(0);
  await page.getByRole("button", { name: "settings" }).click();
  await expect(page.getByRole("dialog", { name: "Settings" })).toContainText(
    "On, on your other devices.",
  );
  await expect(page.getByRole("switch", { name: "Stamp where I am" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
});

test("switched on, a thought is stamped with the nearest town; thoughts in the same spot share the place", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(BUSHWICK);
  await open(page);
  await switchOn(page);
  // The place that will be stamped is on the scrap.
  await expect(page.locator(".place-chip")).toHaveText("Bushwick, New York");
  await stamp(page, "Coffee on the corner.");
  await expect(thought(page, "Coffee on the corner.").locator(".stamp")).toContainText(
    "BUSHWICK, NEW YORK",
  );
  await expect
    .poll(() => rowOf("Coffee on the corner."))
    .toMatchObject({ lat: 40.6782, lng: -73.9442, revision: 1 });
  expect(await places()).toMatchObject([
    { name: "Bushwick, New York", lat: 40.6782, lng: -73.9442, source: "device" },
  ]);
  await expect
    .poll(async () => (await db.query("select place from fd_settings")).rows)
    .toEqual([{ place: true }]);

  // Opened again a hundred metres away: the same place.
  await context.setGeolocation({
    latitude: BUSHWICK.latitude + 0.0009,
    longitude: BUSHWICK.longitude,
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator(".place-chip")).toHaveText("Bushwick, New York");
  await stamp(page, "Same corner, later.");
  await expect
    .poll(async () => (await rowOf("Same corner, later."))?.place_id)
    .toBe((await places())[0].id);
  expect(await places()).toHaveLength(1);

  // What the server may ask of others is off until switched on, each by itself.
  expect((await db.query("select place_refine, weather from fd_settings")).rows).toEqual([
    { place_refine: false, weather: false },
  ]);
  await page.getByRole("button", { name: "settings" }).click();
  const weather = page.getByRole("switch", { name: "Weather" });
  await expect(weather).toHaveAttribute("aria-checked", "false");
  await weather.click();
  await expect(weather).toHaveAttribute("aria-checked", "true");
  await expect
    .poll(async () => (await db.query("select place_refine, weather from fd_settings")).rows)
    .toEqual([{ place_refine: false, weather: true }]);
  await page
    .getByRole("dialog", { name: "Settings" })
    .getByRole("button", { name: "close" })
    .click();

  // One thought can go without: the chip takes the place off it.
  await page.locator(".place-chip").click();
  await expect(page.locator(".place-chip")).toHaveText("no place");
  await stamp(page, "Not saying where.");
  await expect.poll(() => rowOf("Not saying where.")).toMatchObject({ lat: null, place_id: null });
  await expect(thought(page, "Not saying where.").locator(".stamp")).not.toContainText("BUSHWICK");
  await expect(page.locator(".place-chip")).toHaveText("Bushwick, New York");
});

test("a place is renamed on every thought there, on every device; and where can be forgotten", async ({
  page,
  context,
  browser,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(BUSHWICK);
  await open(page);
  await switchOn(page);
  await expect(page.locator(".place-chip")).toHaveText("Bushwick, New York");
  await stamp(page, "First at home.");
  await stamp(page, "Second at home.");
  await expect.poll(async () => (await rowOf("Second at home."))?.place_id).toBeTruthy();

  await thought(page, "First at home.").getByRole("link", { name: "Open this thought" }).click();
  await sheet(page).getByRole("button", { name: "rename this place" }).click();
  await sheet(page).getByLabel("The name of this place").fill("Home");
  await sheet(page).getByRole("button", { name: "name it" }).click();
  await expect(sheet(page).locator(".stamp")).toContainText("HOME");
  await sheet(page).getByRole("button", { name: "close" }).click();
  for (const words of ["First at home.", "Second at home."]) {
    await expect(thought(page, words).locator(".stamp")).toContainText("HOME");
  }
  await expect.poll(places).toMatchObject([{ name: "Home", source: "owner" }]);
  // The next thought there is at Home.
  await expect(page.locator(".place-chip")).toHaveText("Bushwick, New York");
  await stamp(page, "Third at home.");
  await expect(thought(page, "Third at home.").locator(".stamp")).toContainText("HOME");

  // Another device: the owner's word is on its stamps too.
  const elsewhere = await browser.newContext();
  const other = await elsewhere.newPage();
  await open(other);
  await expect(thought(other, "Second at home.").locator(".stamp")).toContainText("HOME");
  await elsewhere.close();

  // Forgotten for one thought, then for the place: the name stays on the stamps.
  await thought(page, "First at home.").getByRole("link", { name: "Open this thought" }).click();
  await sheet(page).getByRole("button", { name: "forget where this was" }).click();
  await expect(sheet(page).getByRole("button", { name: "forget where this was" })).toHaveCount(0);
  await expect
    .poll(() => rowOf("First at home."))
    .toMatchObject({ lat: null, lng: null, revision: 1 });
  expect((await rowOf("Second at home.")).lat).toBe(40.6782);
  await sheet(page).getByRole("button", { name: "close" }).click();
  await thought(page, "Second at home.").getByRole("link", { name: "Open this thought" }).click();
  await sheet(page).getByRole("button", { name: "forget where this place is" }).click();
  await expect
    .poll(async () => [(await rowOf("Second at home.")).lat, (await rowOf("Third at home.")).lat])
    .toEqual([null, null]);
  await expect.poll(places).toMatchObject([{ name: "Home", lat: null, lng: null }]);
  await expect(sheet(page).locator(".stamp")).toContainText("HOME");
});

test("a fix that comes just after the stamp completes it; a thought written after dark has a star", async ({
  page,
}) => {
  // The device answers where it is only when the test lets it.
  await page.addInitScript(() => {
    const waiting: PositionCallback[] = [];
    (window as unknown as { __fix: () => void }).__fix = () => {
      for (const answer of waiting.splice(0)) {
        answer({
          coords: { latitude: 51.5074, longitude: -0.1278, accuracy: 25 },
          timestamp: Date.now(),
        } as GeolocationPosition);
      }
    };
    navigator.geolocation.getCurrentPosition = (answer) => void waiting.push(answer);
    localStorage.setItem("fd-place-here", "1");
  });
  await db.query(
    "insert into fd_settings (user_id, place) select id, true from auth.users where email = 'owner@feed.local'",
  );
  // A thought from a winter night in London, and one from that noon.
  await db.query(
    `insert into fd_thoughts (id, user_id, body, written_at, tz, lat, lng, weather)
     select gen_random_uuid(), id, w.body, w.at, 'Europe/London', 51.5074, -0.1278,
            case when w.body = 'By lamplight.' then '{"kind": "snow", "temp_c": -2}'::jsonb end from auth.users,
       (values ('By lamplight.', timestamptz '2026-01-10 22:30+00'), ('At noon.', timestamptz '2026-01-10 12:00+00')) as w(body, at)
     where email = 'owner@feed.local'`,
  );
  await open(page);
  await expect(
    thought(page, "By lamplight.").getByRole("img", { name: "written after dark" }),
  ).toBeVisible();
  await expect(thought(page, "At noon.")).toBeVisible();
  await expect(
    thought(page, "At noon.").getByRole("img", { name: "written after dark" }),
  ).toHaveCount(0);
  // The weather the server filled in is drawn beside the stamp, with the temperature.
  await expect(
    thought(page, "By lamplight.").getByRole("img", { name: /^snow, -?\d+°$/ }),
  ).toBeVisible();
  await expect(thought(page, "At noon.").locator(".weather-mark")).toHaveCount(0);

  // No fix yet: the thought is stamped without a place, at once.
  await expect(page.locator(".place-chip")).toHaveCount(0);
  await stamp(page, "Stamped before the fix.");
  await expect(thought(page, "Stamped before the fix.").locator(".stamp")).not.toContainText(
    "LONDON",
  );
  await expect
    .poll(() => rowOf("Stamped before the fix."))
    .toMatchObject({ lat: null, place_id: null });
  // The fix arrives: the stamp is completed, and it was not an edit.
  await page.evaluate(() => (window as unknown as { __fix: () => void }).__fix());
  await expect(thought(page, "Stamped before the fix.").locator(".stamp")).toContainText(
    "LONDON, ENGLAND",
  );
  await expect
    .poll(() => rowOf("Stamped before the fix."))
    .toMatchObject({ lat: 51.5074, lng: -0.1278, revision: 1 });
  await expect(thought(page, "Stamped before the fix.").locator(".ed")).toHaveCount(0);
  await expect(page.locator(".place-chip")).toHaveText("London, England");
});

test("the chip offers the owner's other places nearby, and a thought is moved to another place by hand", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(BUSHWICK);
  await open(page);
  await switchOn(page);
  await expect(page.locator(".place-chip")).toHaveText("Bushwick, New York");
  await stamp(page, "At the café.");
  // Four hundred metres north: another place, which the owner names.
  await context.setGeolocation({
    latitude: BUSHWICK.latitude + 0.0036,
    longitude: BUSHWICK.longitude,
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator(".place-chip")).toHaveText("Bushwick, New York");
  await stamp(page, "In the park.");
  await thought(page, "In the park.").getByRole("link", { name: "Open this thought" }).click();
  await sheet(page).getByRole("button", { name: "rename this place" }).click();
  await sheet(page).getByLabel("The name of this place").fill("The park");
  await sheet(page).getByRole("button", { name: "name it" }).click();
  await expect(sheet(page).locator(".stamp")).toContainText("THE PARK");
  await sheet(page).getByRole("button", { name: "close" }).click();
  await expect
    .poll(async () => (await places()).map((place) => place.name))
    .toEqual(["Bushwick, New York", "The park"]);
  const [cafe, park] = await places();

  // Back at the café. The chip is where the device is; pressed, the park; pressed again, no
  // place; and again, back where it began.
  await context.setGeolocation(BUSHWICK);
  await page.reload({ waitUntil: "domcontentloaded" });
  const chip = page.locator(".place-chip");
  await expect(chip).toHaveText("Bushwick, New York");
  await expect(chip).toHaveAccessibleName("At Bushwick, New York. Stamp it at The park instead");
  await chip.click();
  await expect(chip).toHaveText("The park");
  await expect(chip).toHaveAccessibleName("At The park. Leave the place off this thought");
  await chip.click();
  await expect(chip).toHaveText("no place");
  await chip.click();
  await expect(chip).toHaveText("Bushwick, New York");
  await chip.click();
  await stamp(page, "By the café, thinking of the park.");
  await expect(thought(page, "By the café, thinking of the park.").locator(".stamp")).toContainText(
    "THE PARK",
  );
  // It is at the park, and says where the device really was. The next thought is here again.
  await expect
    .poll(() => rowOf("By the café, thinking of the park."))
    .toMatchObject({ place_id: park.id, lat: 40.6782, revision: 1 });
  await expect(chip).toHaveText("Bushwick, New York");
  expect(await places()).toHaveLength(2);

  // By hand, afterwards: the first thought was at the park after all.
  await thought(page, "At the café.").getByRole("link", { name: "Open this thought" }).click();
  await sheet(page).getByRole("button", { name: "it was somewhere else" }).click();
  await sheet(page).getByLabel("Which place").fill("par");
  await sheet(page).getByRole("button", { name: "The park" }).click();
  await expect(sheet(page).locator(".stamp")).toContainText("THE PARK");
  // An edit: the version before is kept, and it takes the park's own position.
  await expect
    .poll(() => rowOf("At the café."))
    .toMatchObject({ place_id: park.id, lat: park.lat, lng: park.lng, revision: 2 });
  await sheet(page).getByRole("button", { name: "close" }).click();
  await expect(thought(page, "At the café.").locator(".stamp")).toContainText("THE PARK");
  expect(cafe.id).not.toBe(park.id);

  // A thought with no place is told where it was.
  await chip.click();
  await chip.click();
  await expect(chip).toHaveText("no place");
  await stamp(page, "Written with no place.");
  await thought(page, "Written with no place.")
    .getByRole("link", { name: "Open this thought" })
    .click();
  await sheet(page).getByRole("button", { name: "say where this was" }).click();
  await sheet(page).getByRole("button", { name: "Bushwick, New York" }).click();
  await expect(sheet(page).locator(".stamp")).toContainText("BUSHWICK, NEW YORK");
  await expect
    .poll(() => rowOf("Written with no place."))
    .toMatchObject({ place_id: cafe.id, revision: 1 });
});
