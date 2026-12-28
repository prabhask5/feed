// Where a thought was written (spec 10): asked for only when the owner has switched it on from a
// button on this device, named on the device, shared by thoughts written in the same spot, renamed
// and forgotten at the owner's word.
import type pg from "pg";
import type { Page } from "@playwright/test";
import {
  asked as question,
  empty,
  emptyJournal,
  inStep,
  insert,
  onServer,
  open,
  OWNER,
  paper,
  print,
  settings,
  settingsPage,
  still,
  toPaper,
  toSettings,
} from "../support/app.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  db = await emptyJournal(playwright, baseURL);
});
test.beforeEach(() => empty(db));
test.afterAll(() => db.end());

const BUSHWICK = { latitude: 40.6782, longitude: -73.9442 };
const line = (page: Page) => page.locator(".quiet-line");
const item = (page: Page, words: string) =>
  paper(page).locator("[data-story]").filter({ hasText: words });
const places = async () =>
  (await db.query("select id, name, lat, lng, source from fd_places order by created_at")).rows;
/** Counts how often the page asks the device where it is. */
const counting = (page: Page) =>
  page.addInitScript(() => {
    const asked = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
    (window as unknown as { __asked: number }).__asked = 0;
    navigator.geolocation.getCurrentPosition = (...args) => {
      (window as unknown as { __asked: number }).__asked++;
      asked(...args);
    };
  });
const asked = (page: Page) =>
  page.evaluate(() => (window as unknown as { __asked: number }).__asked);

test("until it is switched on here, the device is never asked where it is", async ({ page }) => {
  await counting(page);
  await open(page);
  await print(page, "Written somewhere.");
  await inStep(page);
  expect(await asked(page)).toBe(0);
  // On in the owner's settings, from another device: this one still has not been allowed to ask.
  await db.query(`insert into fd_settings (user_id, place) values (${OWNER}, true)`);
  await page.reload();
  await inStep(page);
  await print(page, "Still not asked.");
  await inStep(page);
  expect(await asked(page)).toBe(0);
  await toSettings(page);
  await expect(settings(page)).toContainText("On, on your other devices.");
  await expect(settings(page).getByRole("switch", { name: "Say where I am" })).not.toBeChecked();
});

test("switched on, a thought says the nearest town, and thoughts in one spot share the place", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(BUSHWICK);
  await open(page);
  await toSettings(page);
  await settings(page).getByRole("switch", { name: "Say where I am" }).click();
  await expect(settings(page).getByRole("switch", { name: "Say where I am" })).toBeChecked();
  await inStep(page);
  await page.goto("/");
  await inStep(page);
  await expect(line(page)).toContainText("Bushwick");
  await print(page, "Coffee on the corner.");
  await inStep(page);
  expect(await onServer(db, "Coffee on the corner.")).toMatchObject([
    { lat: 40.6782, lng: -73.9442, revision: 1 },
  ]);
  expect(await places()).toMatchObject([{ name: "Bushwick, New York", source: "device" }]);
  await toPaper(page);
  await expect(item(page, "Coffee on the corner.").locator(".byline")).toContainText("Bushwick");

  // Opened again a hundred metres away: the same place.
  await context.setGeolocation({
    latitude: BUSHWICK.latitude + 0.0009,
    longitude: BUSHWICK.longitude,
  });
  await page.goto("/");
  await inStep(page);
  await expect(line(page)).toContainText("Bushwick");
  await print(page, "Same corner, later.");
  await inStep(page);
  expect(await places()).toHaveLength(1);
  expect((await onServer(db, "Same corner, later."))[0].place_id).toBe((await places())[0].id);

  // What the server may ask of others is off until switched on, each by itself.
  const outside = async () =>
    (await db.query("select place_refine, weather from fd_settings")).rows;
  expect(await outside()).toEqual([{ place_refine: false, weather: false }]);
  await toSettings(page);
  await settings(page).getByRole("switch", { name: "Note the weather" }).click();
  await expect.poll(outside).toEqual([{ place_refine: false, weather: true }]);
  await settings(page)
    .getByRole("button", { name: /^Places/ })
    .click();
  await still(page);
  await settingsPage(page).getByRole("switch", { name: "Closer names" }).click();
  await expect.poll(outside).toEqual([{ place_refine: true, weather: true }]);
});

test("a place is given the owner’s name for it, everywhere; and where it is can be forgotten", async ({
  page,
  browser,
}) => {
  const id = "0195f000-0000-7000-8000-00000000b001";
  await db.query(
    `insert into fd_places (id, user_id, name, lat, lng, source) values ($1, ${OWNER}, 'Bushwick, New York', $2, $3, 'device')`,
    [id, BUSHWICK.latitude, BUSHWICK.longitude],
  );
  for (const words of ["First at home.", "Second at home."])
    await insert(db, words, new Date(), { place_id: id, lat: 40.6782, lng: -73.9442 });
  await open(page);
  await toSettings(page, "Places");
  const list = settingsPage(page).getByRole("list", { name: "Places" });
  await expect(list).toContainText("Two thoughts");
  await list.getByRole("button", { name: "Rename: Bushwick, New York" }).click();
  await list.getByLabel("A name for Bushwick, New York").fill("Home");
  await list.getByRole("button", { name: "Keep" }).click();
  await expect(list).toContainText("Home");
  await expect.poll(places).toMatchObject([{ name: "Home", source: "owner" }]);
  await page.goto("/paper");
  await expect(item(page, "First at home.").locator(".byline")).toContainText("at home");

  const elsewhere = await browser.newContext();
  const other = await elsewhere.newPage();
  await open(other, "/paper", "Another device");
  await expect(item(other, "Second at home.").locator(".byline")).toContainText("at home");
  await elsewhere.close();

  // The name stays when where it is has been forgotten.
  await toSettings(page, "Places");
  await list.getByRole("button", { name: "Rename: Home" }).click();
  await list.getByRole("button", { name: "Forget where it is" }).click();
  await expect(question(page)).toContainText("Forget where Home is?");
  await question(page).getByRole("button", { name: "Forget it" }).click();
  await expect.poll(places).toMatchObject([{ name: "Home", lat: null, lng: null }]);
  expect((await onServer(db, "at home.")).map((row) => row.lat)).toEqual([null, null]);
});

test("a fix that comes just after a thought was printed completes it, and is no correction", async ({
  page,
}) => {
  // The device answers where it is only when the test lets it.
  await page.addInitScript(() => {
    const waiting: PositionCallback[] = [];
    (window as unknown as { __fix: () => void }).__fix = () => {
      for (const answer of waiting.splice(0))
        answer({
          coords: { latitude: 51.5074, longitude: -0.1278, accuracy: 25 },
          timestamp: Date.now(),
        } as GeolocationPosition);
    };
    navigator.geolocation.getCurrentPosition = (answer) => void waiting.push(answer);
    localStorage.setItem("fd-place-here", "1");
  });
  await db.query(`insert into fd_settings (user_id, place) values (${OWNER}, true)`);
  await open(page);
  await print(page, "Printed before the fix.");
  await inStep(page);
  expect(await onServer(db, "before the fix.")).toMatchObject([{ lat: null, place_id: null }]);
  await page.evaluate(() => (window as unknown as { __fix: () => void }).__fix());
  await expect
    .poll(() => onServer(db, "before the fix."))
    .toMatchObject([{ lat: 51.5074, lng: -0.1278, revision: 1 }]);
  await expect(line(page)).toContainText("London");
  await toPaper(page);
  await expect(item(page, "before the fix.").locator(".byline")).toContainText("London");
});
