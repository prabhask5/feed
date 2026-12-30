// A day's paper and a story on it (spec 23): how a day is laid out, getting into a story and out
// again, and what can be done with it.
import type pg from "pg";
import type { Locator, Page } from "@playwright/test";
import {
  empty,
  emptyJournal,
  field,
  inStep,
  insert,
  isWide,
  laidOut,
  marker,
  onServer,
  open,
  paper,
  papers,
  press,
  scrolls,
  sheet,
  slip,
  story,
  still,
  toPaper,
} from "../support/app.ts";
import { stack } from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  db = await emptyJournal(playwright, baseURL);
});
test.beforeEach(() => empty(db));
test.afterAll(() => db.end());

const path = (page: Page) => new URL(page.url()).pathname;
const item = (page: Page, words: string) =>
  paper(page).locator("[data-story]").filter({ hasText: words });
async function openStory(page: Page, words: string): Promise<void> {
  await item(page, words).click();
  await expect(story(page)).toBeVisible();
  await still(page);
}
/** A day some years ago with so many thoughts on it, an hour apart. */
async function day(date: string, count: number): Promise<void> {
  for (let i = 0; i < count; i++)
    await insert(db, `Thought ${i}.`, `${date}T${String(8 + i).padStart(2, "0")}:00:00Z`);
}

for (const [count, columns, brief] of [
  [1, [], []],
  [5, [2, 2], []],
  [12, [3, 3], [4, 3, 2, 1, 0]],
] as const)
  test(`a day with ${count} on it`, async ({ page }) => {
    await day("2024-05-06", count);
    await open(page, "/paper/2024-05-06");
    const shown = await laidOut(page);
    expect(shown.lead).toEqual([`Thought ${count - 1}.`]);
    if (isWide(page)) {
      // Three columns, the first two under the lead, each story where there is most room.
      expect(shown.columns).toHaveLength(count > 1 ? 3 : 0);
      expect(shown.columns.flat().length + shown.brief.length).toBe(count - 1);
      if (count < 6) expect(shown.brief).toEqual([]);
      expect(await scrolls(page)).toBe(false);
    } else {
      expect(shown.columns.map((column) => column.length)).toEqual(columns);
      expect(shown.brief).toEqual(brief.map((i) => `Thought ${i}.`));
    }
    await expect(paper(page).locator(".dateline")).toContainText("Monday, 6 May 2024");
    await expect(paper(page).locator(".picture")).toBeVisible();
    // One alone is set larger.
    expect(
      await paper(page)
        .locator(".lead .headline")
        .evaluate((headline) => parseFloat(getComputedStyle(headline).fontSize)),
    ).toBe(count === 1 ? 56 : 52);
  });

test("a day fills its page before it scrolls, on a computer", async ({ page }) => {
  test.skip(!isWide(page), "reason: a phone scrolls, as a phone does");
  await page.setViewportSize({ width: 1375, height: 814 });
  const said = [
    "The kettle and the radiator are having a conversation.",
    "Overheard: “I’m not lost, I’m early for somewhere else.”",
    "Somebody has put a scarf on the lion outside the library.",
    "The bus driver waved at the other bus driver. They always do. I think it is the best part of the route.",
    "Salt is just very small ice that never melts.",
  ];
  for (let i = 0; i < 40; i++)
    await insert(db, `${said[i % 5]} ${i}`, new Date(Date.UTC(2024, 4, i < 14 ? 6 : 7, 6, i * 11)));
  await open(page, "/paper/2024-05-06");
  const fits = await laidOut(page);
  // Fourteen are on one page: the older ones as a line each, under the ones that have all their words.
  expect(await scrolls(page)).toBe(false);
  expect(fits.brief.length + fits.columns.flat().length).toBe(13);
  const all = [...fits.lead, ...fits.columns.flat(), ...fits.brief].map((words) => words.slice(-2));
  expect(new Set(all).size).toBe(14);
  // No column is left empty beside a full one.
  const [low, high] = await paper(page).evaluate((at) => {
    const feet = [...at.querySelectorAll(".column")].map(
      (column) => column.lastElementChild!.getBoundingClientRect().bottom,
    );
    return [Math.min(...feet), Math.max(...feet)];
  });
  expect(high! - low!).toBeLessThan(110);
  // Twenty-six are not, and scroll.
  await page.goto("/paper/2024-05-07");
  await still(page);
  expect(await scrolls(page)).toBe(true);
  // A higher window has room for more words.
  await page.goto("/paper/2024-05-05");
  await page.setViewportSize({ width: 1375, height: 990 });
  await page.goto("/paper/2024-05-06");
  await expect
    .poll(async () => (await laidOut(page)).columns.flat().length)
    .toBeGreaterThan(fits.columns.flat().length);
});

test("a day with nothing on it says so, and shows the paper before it", async ({ page }) => {
  await insert(db, "Written some time ago.", "2024-05-06T08:00:00Z");
  await open(page, "/paper");
  await expect(
    paper(page).getByRole("heading", { name: "Nothing happened today. Yet." }),
  ).toBeVisible();
  await expect(paper(page).locator(".dateline")).toContainText("No thoughts");
  await paper(page).getByRole("button", { name: "6 May 2024 One thought" }).click();
  await still(page);
  expect(path(page)).toBe("/paper/2024-05-06");
  await expect.poll(async () => (await laidOut(page)).lead).toEqual(["Written some time ago."]);
  await page.goBack();
  await expect(
    paper(page).getByRole("heading", { name: "Nothing happened today. Yet." }),
  ).toBeVisible();
});

test("a story opens out of the page and closes into it; its address opens it again", async ({
  page,
}) => {
  await insert(db, "The first of them.", "2024-05-06T08:00:00Z");
  const long = `The train slowed so gently that nobody looked up. ${"It was raining. ".repeat(20)}`;
  const id = await insert(db, long.trim(), "2024-05-06T09:00:00Z", { weather: { kind: "rain" } });
  await open(page, "/paper/2024-05-06");
  await openStory(page, "The train slowed");
  expect(path(page)).toBe(`/t/${id}`);
  await expect(story(page).getByRole("heading")).toHaveText(
    "The train slowed so gently that nobody looked up.",
  );
  await expect(story(page).locator(".facts")).toContainText("Monday, 6 May 2024");
  await expect(story(page).locator(".facts")).toContainText("rain");
  await expect(story(page).locator(".facts")).toContainText("69 words");
  await story(page).getByRole("button", { name: "The paper" }).click();
  await expect(paper(page)).toBeVisible();
  await expect(story(page)).toBeHidden();
  await still(page);
  expect(path(page)).toBe("/paper/2024-05-06");

  await page.goto(`/t/${id}`);
  await expect(story(page).getByRole("heading")).toBeVisible();
  // Opened by its address, the way out of it is its own day.
  await story(page).locator(".top button").click();
  await expect(paper(page)).toBeVisible();
  expect(path(page)).toBe("/paper/2024-05-06");
  // One that is not here is not a dead end.
  await page.goto("/t/0190a0c0-0000-7000-8000-000000000000");
  await expect(paper(page)).toBeVisible();
});

test("a correction is printed over the words, and the first version is kept", async ({ page }) => {
  const mark = marker();
  await insert(db, `The bakery smels of six in the morning. ${mark}`, new Date());
  await open(page);
  await toPaper(page);
  await openStory(page, mark);
  await story(page).getByRole("button", { name: "Edit" }).click();
  const words = story(page).getByRole("textbox", { name: "The words" });
  await expect(words).toBeFocused();
  // Left alone, it is as it was.
  await words.fill("Never mind.");
  await story(page).getByRole("button", { name: "Leave it as it was" }).click();
  await expect(story(page).getByRole("heading")).toContainText("smels");

  await story(page).getByRole("button", { name: "Edit" }).click();
  await words.fill(`The bakery smells of six in the morning. ${mark}`);
  await story(page).getByRole("button", { name: "Print the correction" }).click();
  await expect(story(page).getByRole("heading")).toContainText("smells");
  await expect(story(page).getByText("Corrected")).toBeVisible();
  await inStep(page);
  expect(await onServer(db, mark)).toMatchObject([{ revision: 2 }]);
  await story(page).getByRole("button", { name: "See the first version" }).click();
  await expect(story(page).getByRole("list", { name: "Earlier versions" })).toContainText("smels");
  // Whatever is around the words goes with them when the story closes: none of it stays behind.
  const left = await story(page)
    .locator("[data-body] > *")
    .evaluateAll((all) =>
      all
        .filter((each) => !each.matches("[data-headline],[data-beside]"))
        .filter((each) => !each.querySelector("[data-beside]"))
        .map((each) => each.className),
    );
  expect(left).toEqual([]);
  await story(page).getByRole("button", { name: "Hide the first version" }).click();
  await expect(story(page).getByRole("list", { name: "Earlier versions" })).toHaveCount(0);
  await still(page);
  await story(page).locator(".top button").click();
  await expect(item(page, "smells")).toBeVisible();
});

test("the owner chooses what leads a day, and one thing leads it", async ({ page }) => {
  await day("2024-05-06", 3);
  await open(page, "/paper/2024-05-06");
  for (const words of ["Thought 0.", "Thought 1."]) {
    await openStory(page, words);
    await story(page).getByRole("button", { name: "Make it the lead" }).click();
    // It leads, and there is nothing more to ask for.
    await expect(story(page).getByRole("button", { name: "Make it the lead" })).toHaveCount(0);
    await story(page).locator(".top button").click();
    await still(page);
    await expect.poll(async () => (await laidOut(page)).lead).toEqual([words]);
  }
  await inStep(page);
  expect((await db.query("select body from fd_thoughts where pinned order by body")).rows).toEqual([
    { body: "Thought 1." },
  ]);
});

test("each side of the paper is there for its own half of the turn", async ({ page }) => {
  await day("2024-05-06", 3);
  await open(page, "/paper");
  // Firefox shows what lies on the back of a face in spite of `backface-visibility`.
  const seen = await page.evaluate(async () => {
    const frames: [number, number][] = [];
    const key = [...document.querySelectorAll<HTMLElement>('[data-view="paper"] .bar button')];
    key.find((each) => each.textContent === "Back page")?.click();
    const until = performance.now() + 5000;
    for (let begun = false; performance.now() < until;) {
      const faces = [...document.querySelectorAll(".turning .face")];
      if (faces.length === 2) {
        begun = true;
        frames.push(faces.map((face) => Number(getComputedStyle(face).opacity)) as never);
      } else if (begun) break;
      await new Promise((done) => requestAnimationFrame(done));
    }
    return frames;
  });
  expect(seen.length).toBeGreaterThan(1);
  for (const [front, behind] of seen) expect(front + behind).toBe(1);
});

test("where one is already is not somewhere to go", async ({ page }) => {
  await open(page, "/paper");
  const been = () => page.evaluate(() => history.length);
  const before = await been();
  await page.locator("body").press("t");
  expect(await been()).toBe(before);
  // Beside the paper, how many thoughts it has is not a way to it.
  const count = sheet(page, "write").getByRole("button", { name: /^Paper/ });
  if (isWide(page)) await expect(count).toBeDisabled();
});

test("thrown away it is gone from the page, and can be had back for a while", async ({ page }) => {
  await day("2024-05-06", 3);
  await open(page, "/paper/2024-05-06");
  await openStory(page, "Thought 1.");
  await story(page).getByRole("button", { name: "Throw away" }).click();
  await expect(paper(page)).toBeVisible();
  await expect(slip(page)).toContainText("Thrown away.");
  // It lies over no key: beside them where there is room for it, and above them where there is not.
  await still(page);
  const [lies, keys] = await Promise.all(
    [slip(page).locator(".slip"), paper(page).locator(".bar .key:visible").first()].map((each) =>
      each.boundingBox(),
    ),
  );
  const isBeside = page.viewportSize()!.width >= 1360;
  if (isBeside) expect(lies!.x + lies!.width).toBeLessThan(keys!.x);
  else expect(lies!.y + lies!.height).toBeLessThan(keys!.y);
  await expect(item(page, "Thought 1.")).toHaveCount(0);
  await expect(paper(page).locator(".dateline")).toContainText("Two thoughts");
  await still(page);
  await slip(page).getByRole("button", { name: "Undo" }).click();
  await expect(item(page, "Thought 1.")).toBeVisible();
  await expect(paper(page).locator(".dateline")).toContainText("Three thoughts");
  await inStep(page);
  expect((await onServer(db, "Thought 1.")).map((row) => row.deleted_at)).toEqual([null]);

  // Left alone the slip goes, and the thought is where what is thrown away is kept.
  await openStory(page, "Thought 1.");
  await story(page).getByRole("button", { name: "Throw away" }).click();
  await expect(slip(page)).toContainText("Thrown away.");
  await still(page);
  // It fades, and is not back for a frame before it is gone.
  const seen = page.evaluate(
    () =>
      new Promise<number[]>((done) => {
        const shown: number[] = [];
        const look = () => {
          const at = document.querySelector(".slip");
          if (!at) return done(shown);
          const { opacity, visibility } = getComputedStyle(at);
          shown.push(visibility === "hidden" ? 0 : Number(opacity));
          requestAnimationFrame(look);
        };
        look();
      }),
  );
  await expect(slip(page)).toBeEmpty({ timeout: 10_000 });
  const shown = await seen;
  expect(shown.filter((opacity, i) => i > 0 && opacity > shown[i - 1]!)).toEqual([]);
  await inStep(page);
  expect((await onServer(db, "Thought 1."))[0].deleted_at).not.toBeNull();
});

test("what comes from another device waits behind a slip, and is laid out when asked for", async ({
  page,
}) => {
  const mark = marker();
  await insert(db, `Here already. ${mark}`, new Date(Date.now() - 60_000));
  await open(page);
  await toPaper(page);
  await insert(db, `From the desk. ${mark}`, new Date());
  await insert(db, `And one more. ${mark}`, new Date(Date.now() + 1000));
  await expect(slip(page)).toContainText(/(One|Two) more from another device/, { timeout: 40_000 });
  await expect(slip(page)).toContainText("Two more from another device.", { timeout: 40_000 });
  await expect(item(page, "From the desk.")).toHaveCount(0);
  await slip(page).getByRole("button", { name: "Show" }).click();
  await expect(item(page, "From the desk.")).toBeVisible();
  await expect(slip(page)).toBeEmpty();
  await expect.poll(async () => (await laidOut(page)).lead).toEqual([`And one more. ${mark}`]);
});

test("edited on two devices at once, both versions are kept and it says so", async ({ page }) => {
  const mark = marker();
  const id = await insert(db, `As first written. ${mark}`, new Date());
  await open(page);
  const session = await (await page.request.get("/api/v1/auth/session")).json();
  for (const body of [`The desk’s words. ${mark}`, `The tablet’s words. ${mark}`]) {
    const answer = await page.request.post(`${stack().url}/rest/v1/rpc/fd_apply_ops`, {
      headers: { apikey: stack().anonKey, Authorization: `Bearer ${session.access_token}` },
      data: {
        ops: [
          {
            op_id: crypto.randomUUID(),
            kind: "thought.edit",
            id,
            base_revision: 1,
            changes: { body },
          },
        ],
      },
    });
    expect((await answer.json())[0].status).toBe("applied");
  }
  await toPaper(page);
  await expect(item(page, "The tablet’s words.")).toBeVisible({ timeout: 40_000 });
  // It is said, and leads there; once it has been looked at it is not said again.
  await expect(slip(page)).toContainText("Changed on two devices.Both are kept.");
  await slip(page).getByRole("button", { name: "Look" }).click();
  await expect(story(page)).toBeVisible();
  await still(page);
  await page.reload();
  await inStep(page);
  await expect(slip(page)).toBeEmpty();
  await expect(
    story(page).getByText("Edited on two devices. Both versions are kept."),
  ).toBeVisible();
  await story(page).getByRole("button", { name: "See the first version" }).click();
  await expect(story(page).getByRole("listitem")).toHaveText([
    /As first written/,
    /The desk’s words/,
  ]);
});

test("what the server will not take stays, with the reason, and can be changed and sent", async ({
  page,
}) => {
  const mark = marker();
  await open(page);
  // Longer than a thought may be: the device takes it, the server does not.
  await page
    .getByRole("textbox", { name: "Your thought" })
    .fill(`${mark} was long. ${"long ".repeat(4100)}`);
  await page.getByRole("button", { name: "Print it" }).click();
  await expect(slip(page)).toContainText("A thought was not taken.It is kept here.");
  await slip(page).getByRole("button", { name: "Look" }).click();
  await expect(story(page).getByRole("group", { name: "Not sent" })).toContainText(
    "Your server would not take this:",
  );
  await still(page);
  await story(page).getByRole("button", { name: "Edit" }).click();
  await story(page).getByRole("textbox", { name: "The words" }).fill(`Shorter. ${mark}`);
  await story(page).getByRole("button", { name: "Print the correction" }).click();
  // (The field is there until it is printed.)
  await expect(story(page).getByRole("heading")).toContainText("Shorter.");
  await expect(story(page).getByRole("group", { name: "Not sent" })).toHaveCount(0);
  await inStep(page);
  expect(await onServer(db, mark)).toMatchObject([{ body: `Shorter. ${mark}`, revision: 1 }]);
});

test("the days are turned with the arrows, or with a finger, and end where the papers do", async ({
  page,
  browserName,
}, testInfo) => {
  for (const date of ["2024-05-06", "2024-05-09", "2024-06-01"])
    await insert(db, `On ${date}.`, `${date}T12:00:00Z`);
  await open(page, "/paper/2024-05-09");
  const lead = async () => (await laidOut(page)).lead[0];
  const turned = async (by: () => Promise<unknown>, to: string) => {
    await by();
    await expect.poll(lead).toBe(`On ${to}.`);
    await still(page);
    expect(path(page)).toBe(`/paper/${to}`);
  };
  await turned(() => page.keyboard.press("ArrowLeft"), "2024-05-06");
  await turned(() => page.keyboard.press("ArrowLeft"), "2024-05-06");
  await turned(() => page.keyboard.press("ArrowRight"), "2024-05-09");
  if (browserName !== "chromium" || !testInfo.project.use.hasTouch) return;
  // A finger that pushes the paper aside; Chromium alone can be given one.
  const cdp = await page.context().newCDPSession(page);
  const drag = async (dx: number, dy: number, held?: () => Promise<void>) => {
    const [x, y] = [200, 300];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 8; i++)
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x + (dx * i) / 8, y: y + (dy * i) / 8 }],
      });
    await held?.();
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  // Held, it is where the finger is, and the sheet of the next day, a Saturday, lies against it.
  const next = page.locator(".next-sheet");
  const left = (of: Locator) => of.evaluate((each) => Math.round(each.getBoundingClientRect().x));
  await turned(
    () =>
      drag(-150, 5, async () => {
        await expect(next).toHaveClass(/paper-6/);
        const width = page.viewportSize()?.width ?? 0;
        expect(await left(next)).toBe(width + 30 - 150);
        expect(await left(sheet(page, "paper"))).toBe(-150);
      }),
    "2024-06-01",
  );
  await expect(next).toHaveCount(0);
  // There is no paper after the last: it gives a little, and comes back.
  await turned(() => drag(-150, 5), "2024-06-01");
  await turned(() => drag(150, 5), "2024-05-09");
  // Pulled down, a fresh sheet.
  await drag(0, 180);
  await expect(page.getByRole("textbox", { name: "Your thought" })).toBeFocused();
  await still(page);
  expect(path(page)).toBe("/");
});

test("the keys of a computer lead everywhere, and letters typed on the page stay letters", async ({
  page,
}) => {
  test.skip(!isWide(page), "reason: a phone has no keys");
  await day("2024-05-06", 2);
  await open(page);
  await page.getByRole("textbox", { name: "Your thought" }).fill("not a npb");
  await page.keyboard.type("p");
  await expect(paper(page)).toBeVisible();
  await expect(papers(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("p");
  await expect(papers(page)).toBeVisible();
  await still(page);
  await page.keyboard.press("b");
  await expect(page.getByRole("heading", { name: "The back page" })).toBeVisible();
  await still(page);
  await page.keyboard.press("t");
  await expect(paper(page)).toBeVisible();
  await still(page);
  await page.keyboard.press("/");
  await expect(page.getByRole("searchbox", { name: "Find a story" })).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("n");
  await expect(page.getByRole("textbox", { name: "Your thought" })).toBeFocused();
  await expect(page.getByRole("textbox", { name: "Your thought" })).toHaveValue("not a npbp");
});

test("a drawing from an earlier Feed is the picture of its story", async ({ page }) => {
  const { encodeSketch } = await import("@feed/ink");
  const data = encodeSketch({
    aspect: "landscape",
    strokes: [
      {
        tool: "pen",
        ink: 1,
        size: 6,
        points: [
          [100, 100, 0.5, 0],
          [600, 400, 0.7, 40],
          [900, 200, 0.4, 90],
        ],
      },
    ],
  });
  const { rows } = await db.query(
    "insert into fd_sketches (id, user_id, data, aspect) values (gen_random_uuid(), (select id from auth.users where email = 'owner@feed.local'), $1, 'landscape') returning id",
    [data],
  );
  await insert(db, "The hill, badly.", "2024-05-06T08:00:00Z", { sketch_id: rows[0].id });
  await open(page, "/paper/2024-05-06");
  await expect(paper(page).getByRole("img", { name: "A drawing" })).toBeVisible();
  await press(page, "paper", "Papers", "papers");
  await page.goBack();
  await openStory(page, "The hill, badly.");
  await expect(story(page).getByRole("img", { name: "A drawing" })).toBeVisible();
});

test("on the narrowest phone nothing on a line runs into what is beside it", async ({ page }) => {
  test.skip(isWide(page), "A phone's");
  await page.setViewportSize({ width: 320, height: 693 });
  await insert(db, "The kettle sounds like rain.", new Date());
  await insert(db, "It snowed. Nobody told the magnolia.", new Date(Date.now() - 86_400_000));
  await open(page);
  for (const view of ["/", "/paper", "/papers", "/back"]) {
    await page.goto(view);
    await inStep(page);
    await still(page);
    const wrong = await page.evaluate(() => {
      const found: string[] = [];
      // (No date is longer.)
      const today = document.querySelector("[data-today]");
      if (today) today.textContent = "Wednesday, 30 September";
      const words = (element: Element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getBoundingClientRect();
      };
      const LINES = ".top, .back-top, .dateline, .bar, .beneath, .month";
      for (const line of document.querySelectorAll(`.stage > .view:not([hidden]) :is(${LINES})`)) {
        const parts = [...line.children].filter((each) => each.checkVisibility()).map(words);
        parts.forEach((each, i) => {
          const next = parts[i + 1];
          if (next && each.right + 3 > next.left && each.bottom > next.top + 4)
            found.push(`${line.className}: ${line.textContent}`);
        });
        for (const key of line.querySelectorAll(".key"))
          if (words(key).right > key.getBoundingClientRect().right - 4)
            found.push(`out of its key: ${key.textContent}`);
      }
      return found;
    });
    expect(wrong, view).toEqual([]);
  }
});

test("on the narrowest phone no words are outside a page’s margins, in the demo’s whole Feed", async ({
  page,
}) => {
  test.skip(isWide(page), "A phone's");
  test.slow();
  await page.setViewportSize({ width: 320, height: 693 });
  await page.addInitScript(() => {
    sessionStorage.setItem("fd-demo", "bare");
    sessionStorage.setItem("fd-install-hint", "1");
  });
  const pages = ["devices", "passcode", "new-passcode", "api-tokens", "connection", "places"];
  const more = ["bring-in-and-take-out", "write-from-anywhere", "thrown-away", "about"];
  for (const at of ["", "/paper", "/papers", "/back", "/settings"].concat(
    [...pages, ...more].map((each) => `/settings/${each}`),
  )) {
    await page.goto(`/demo${at}`);
    await inStep(page);
    await still(page);
    const outside = await page.evaluate(() => {
      const found = new Set<string>();
      const texts = document.createTreeWalker(
        document.querySelector(".stage > .view:not([hidden])")!,
        NodeFilter.SHOW_TEXT,
      );
      const range = document.createRange();
      while (texts.nextNode()) {
        const parent = texts.currentNode.parentElement!;
        if (!texts.currentNode.textContent?.trim() || parent.closest(".only-read, .air")) continue;
        if (!parent.checkVisibility({ visibilityProperty: true })) continue;
        range.selectNodeContents(texts.currentNode);
        const box = range.getBoundingClientRect();
        if (box.width > 0 && (box.left < 11 || box.right > innerWidth - 11))
          found.add(texts.currentNode.textContent.trim().slice(0, 40));
      }
      for (const each of document.querySelectorAll(".stage > .view:not([hidden]) .slots i")) {
        const box = each.getBoundingClientRect();
        if (box.width > 0 && (box.left < 11 || box.right > innerWidth - 11)) found.add("a square");
      }
      return [...found];
    });
    expect(outside, at).toEqual([]);
  }
});

test("what is written from the right is set from the right, and ends at the left", async ({
  page,
}) => {
  const words = "כשירד הגשם הבוקר, החתול ישב בחלון וחיכה.";
  await insert(db, words, new Date());
  await open(page);
  /** Whether its full stop is at the left of its last letter, and how far its first is from the right. */
  const stop = (at: Locator) =>
    at.evaluate((element) => {
      const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode() as Text;
      const place = (from: number) => {
        const range = document.createRange();
        range.setStart(text, from);
        range.setEnd(text, from + 1);
        return range.getBoundingClientRect();
      };
      const box = element.getBoundingClientRect();
      const [letter, end] = [place(text.length - 2), place(text.length - 1)];
      return { ends: end.left < letter.left, gap: box.right - place(0).right };
    });
  await page.goto("/paper");
  await still(page);
  const headline = paper(page).locator("[data-headline]").first();
  await expect(headline).toBeVisible();
  const lead = await stop(headline);
  expect(lead.ends).toBe(true);
  expect(lead.gap).toBeLessThan(4);
  await page.goto("/");
  await inStep(page);
  await field(page).fill(words);
  await expect(field(page)).toHaveCSS("unicode-bidi", "plaintext");
});
