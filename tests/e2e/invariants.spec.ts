// The meta-test of spec 19: a deliberately bad page fails each invariant, and only that one.
import { type Page } from "@playwright/test";
import { expect, test } from "./support/fixtures.ts";
import { type Watch } from "./support/invariants.ts";

test.use({ checkInvariants: false });

const page = (body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>A bad page</title></head>
   <body><main><h1>A page</h1>${body}</main></body></html>`;

const BAD: Record<string, string> = {
  console: page(`<script>console.error("something broke")</script>`),
  thrown: page(`<script>setTimeout(() => { throw new Error("nobody caught this") })</script>`),
  "third-party": page(`<script>fetch("https://tracker.example.com/collect")</script>`),
  axe: page(`<button></button>`),
  "long-task": page(
    `<script>addEventListener("load", () => setTimeout(() => {
       const until = performance.now() + 150; while (performance.now() < until);
     }, 100))</script>`,
  ),
  "layout-shift": page(
    `<p id="moved">This paragraph is pushed down.</p>
     <script>
       // After the paragraph has been painted, so that moving it is a shift.
       const shift = () => {
         const late = document.createElement("div"); late.style.height = "200px";
         document.getElementById("moved").before(late);
       };
       addEventListener("load", () =>
         requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(shift, 200))));
     </script>`,
  ),
  gliding: page(
    `<p id="moved">This paragraph makes room.</p>
     <script>
       const glide = () => {
         const late = document.createElement("div"); late.style.height = "200px";
         const moved = document.getElementById("moved");
         moved.before(late);
         moved.animate([{ transform: "translateY(-200px)" }, { transform: "none" }], 300);
       };
       addEventListener("load", () =>
         requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(glide, 200))));
     </script>`,
  ),
  clean: page(`<p>Nothing wrong here.</p>`),
  // WebKit's words for a request to the app's own API cut off as the page moved on: never a
  // refusal on the page's own origin. On another origin the same words are a refusal.
  "cut-off": page(
    `<script>console.error("Fetch API cannot load " + location.origin + "/api/v1/auth/session due to access control checks.")</script>`,
  ),
  unwell: page(`<img src="http://127.0.0.1:9001/unwell.png" alt="A picture">`),
  "refused-elsewhere": page(
    `<script>console.error("Fetch API cannot load http://127.0.0.1:1/api/v1/auth/session due to access control checks.")</script>`,
  ),
};

test.beforeEach(async ({ page }) => {
  await page.route("**/bad/*", (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop() ?? "";
    return route.fulfill({ contentType: "text/html", body: BAD[name] ?? "" });
  });
  await page.route("**/unwell.png", (route) => route.fulfill({ status: 503, body: "" }));
  await page.route("https://tracker.example.com/**", (route) => route.fulfill({ body: "ok" }));
});

async function problemsOn(page: Page, invariants: Watch, name: string): Promise<string[]> {
  await page.goto(`/bad/${name}`);
  await page.waitForTimeout(800);
  return invariants.problems();
}

test("a clean page passes", async ({ page, invariants }) => {
  expect(await problemsOn(page, invariants, "clean")).toEqual([]);
});

test("an error in the console fails", async ({ page, invariants }) => {
  expect(await problemsOn(page, invariants, "console")).toEqual(["console: something broke"]);
});

test("a request to the app's own API cut off by a move is not an error; elsewhere it is", async ({
  page,
  invariants,
}) => {
  expect(await problemsOn(page, invariants, "cut-off")).toEqual([]);
  expect(await problemsOn(page, invariants, "refused-elsewhere")).toEqual([
    "console: Fetch API cannot load http://127.0.0.1:1/api/v1/auth/session due to access control checks.",
  ]);
});

test("a failure is a problem, unless the test makes that very server fail", async ({
  page,
  invariants,
  browserName,
}) => {
  // (Firefox writes nothing in the console about a file that is answered with an error.)
  const failed =
    browserName === "firefox"
      ? []
      : [expect.stringContaining("console: Failed to load resource: ")];
  invariants.fails("http://127.0.0.1:9002");
  expect(await problemsOn(page, invariants, "unwell")).toEqual(failed);
  invariants.fails("http://127.0.0.1:9001");
  // (The one that is there is from before.)
  expect(await problemsOn(page, invariants, "unwell")).toEqual(failed);
  // Something that the page itself says is one all the same.
  expect(await problemsOn(page, invariants, "console")).toEqual([
    ...failed,
    "console: something broke",
  ]);
});

test("an uncaught exception fails", async ({ page, invariants }) => {
  const problems = await problemsOn(page, invariants, "thrown");
  expect(problems).toHaveLength(1);
  expect(problems[0]).toMatch(/^console: uncaught .*nobody caught this/);
});

test("a request to a third party fails", async ({ page, invariants }) => {
  expect(await problemsOn(page, invariants, "third-party")).toEqual([
    "third-party: https://tracker.example.com",
  ]);
});

test("an accessibility violation fails", async ({ page, invariants }) => {
  expect(await problemsOn(page, invariants, "axe")).toEqual(["axe: button-name (1)"]);
});

test("a long task fails", async ({ page, invariants, browserName }) => {
  test.skip(browserName !== "chromium", "reason: only Chromium has the Long Tasks API");
  const problems = await problemsOn(page, invariants, "long-task");
  expect(problems).toHaveLength(1);
  // With what the frame was made of, for whoever has to find out why.
  expect(problems[0]).toMatch(
    /^long-task: 1\d\d ms, \d+ ms after load \(.+ \d+ms; style and layout \d+ms\)$/,
  );
});

test("a layout shift fails", async ({ page, invariants, browserName }) => {
  test.skip(browserName !== "chromium", "reason: only Chromium has the Layout Instability API");
  const problems = await problemsOn(page, invariants, "layout-shift");
  expect(problems).toHaveLength(1);
  // What moved, how far, and when: enough to find out why from a log.
  expect(problems[0]).toMatch(
    /^layout-shift: 0\.\d+ \(\S.* -?\d+px \(height \d+ to \d+\) -?\d+ ms after load, at scroll \d+\)$/,
  );
});

test("what glides to its new place has not shifted", async ({ page, invariants, browserName }) => {
  test.skip(browserName !== "chromium", "reason: only Chromium has the Layout Instability API");
  expect(await problemsOn(page, invariants, "gliding")).toEqual([]);
});
