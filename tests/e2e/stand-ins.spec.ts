// A Supabase that fails, in every way one can (dev/stand-ins): what setting up says of it, and that what is
// written meanwhile is kept, and reaches it once (specs 06, 18). The stack behind it is the real one.
import type pg from "pg";
import {
  empty,
  emptyJournal,
  inStep,
  marker,
  onServer,
  open,
  print,
  slip,
} from "../support/app.ts";
import { ensureSetup, PASSCODE, post, resetInstance, stack } from "../support/journal.ts";
import { type StandIns, startStandIns, type Way, WAYS } from "../../dev/stand-ins/stand-ins.ts";
import { expect, test } from "./support/fixtures.ts";

let outside: StandIns;
test.beforeAll(async () => {
  outside = await startStandIns({ stack: stack().url });
});
test.afterAll(async () => {
  await outside.stop();
  // (The next spec sets it up again, with the stack's own address.)
  resetInstance();
});
test.beforeEach(() => outside.well());

const UNWELL = "Something answers there, and it is not well just now. Try again in a minute.";
const NOTHING = "Nothing answers there. Is it written right, and can this server reach it?";
/** (One that is denied is told so, and is a matter of its keys: the tests of signing in have that.) */
const FAILING = WAYS.filter((way) => way !== "denied");
const SAID: Record<Exclude<Way, "denied">, string> = {
  slow: NOTHING,
  refused: NOTHING,
  half: UNWELL,
  busy: UNWELL,
  down: UNWELL,
  wrong: "Something answers there, and it is not a Supabase.",
};

test("setting up says what is the matter with a Supabase that is there and unwell, and blames no key for it", async ({
  request,
}) => {
  resetInstance();
  const { anonKey, serviceRoleKey } = stack();
  const keys = {
    supabase_url: outside.supabase,
    anon_key: anonKey,
    service_role_key: serviceRoleKey,
  };
  const field = async (name: string) =>
    (await post(request, "/setup/check", { ...keys, field: name })).json();
  for (const way of FAILING) {
    // (Longer than the eight seconds that setting up waits.)
    outside.fail("supabase", way, { ms: 9_000, times: 1 });
    expect(await field("supabase_url"), way).toEqual({ ok: false, message: SAID[way] });
  }
  for (const way of ["refused", "half", "busy", "down"] as const) {
    outside.fail("supabase", way);
    for (const key of ["anon_key", "service_role_key"])
      expect(await field(key), `${key}, ${way}`).toEqual({ ok: null, message: "" });
    // All of it at once saves nothing, and says the same.
    const all = await (await post(request, "/setup/connect", keys)).json();
    expect(all.checks, way).toEqual([
      { id: "url", label: "Supabase URL", ok: false, message: SAID[way] },
    ]);
    expect(all.state.stage).toBe("connect");
  }
  // One that is well until the secret key is tried is not said to have refused it.
  outside.fail("supabase", "busy", { under: "/auth/v1/admin" });
  const late = await (await post(request, "/setup/connect", keys)).json();
  expect(late.checks.find((each: { id: string }) => each.id === "service")).toMatchObject({
    ok: false,
    message: UNWELL,
  });
  outside.well();
  expect(await field("anon_key")).toEqual({ ok: true, message: "" });
});

test.describe("a journal on it", () => {
  let db: pg.Client;
  test.beforeAll(async ({ playwright, baseURL }) => {
    outside.well();
    resetInstance();
    const request = await playwright.request.newContext({ baseURL });
    await ensureSetup(request, PASSCODE, outside.supabase);
    await request.dispose();
    db = await emptyJournal(playwright, baseURL);
  });
  test.afterAll(() => db.end());
  test.beforeEach(() => empty(db));

  for (const way of FAILING)
    test(`a thought that is printed while it is ${way} is kept, and reaches it once`, async ({
      page,
      invariants,
    }) => {
      test.slow();
      invariants.fails(outside.supabase);
      const mark = marker();
      await open(page);
      await inStep(page);
      outside.fail("supabase", way, { ms: 5_000, under: "/rest/v1/" });
      await print(page, `While it was ${way}. ${mark}`);
      if (way !== "slow") {
        await expect(slip(page)).toContainText("Your server isn’t answering.", { timeout: 20_000 });
        await expect(slip(page)).toContainText("Nothing is lost. It keeps trying.");
      }
      outside.well();
      if (way !== "slow") await slip(page).getByRole("button", { name: "Try now" }).click();
      await inStep(page);
      // (What was answered half way had been written: sent again, it is not written again.)
      expect(await onServer(db, mark)).toHaveLength(1);
      await expect(slip(page)).toBeEmpty({ timeout: 15_000 });
    });
});
