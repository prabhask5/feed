// Real time through the API alone (spec 22): a program that was given an address and an API token,
// and nothing else, hears of every change as it happens. No Supabase client is used by it.
import { randomUUID } from "node:crypto";
import pg from "pg";
import type { APIRequestContext } from "@playwright/test";
import { empty } from "../support/app.ts";
import { clearLockout, ensureSetup, PASSCODE, stack } from "../support/journal.ts";
import { listenLive } from "../support/live.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
let client: APIRequestContext;
let owner: { Authorization: string };
let token: { Authorization: string };
let tokenId: string;
test.beforeAll(async ({ playwright, baseURL }) => {
  client = await playwright.request.newContext({ baseURL });
  await ensureSetup(client);
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
});
test.beforeEach(async () => {
  clearLockout();
  await empty(db);
  const signedIn = await client.post("/api/v1/auth/passcode", {
    data: { passcode: PASSCODE, device: { name: "A client", kind: "client" } },
  });
  owner = { Authorization: `Bearer ${(await signedIn.json()).access_token}` };
  const made = await client.post("/api/v1/tokens", { headers: owner, data: { name: "A phone" } });
  const answer = await made.json();
  tokenId = answer.id;
  token = { Authorization: `Bearer ${answer.token}` };
});
test.afterEach(() => db.query("delete from fd_api_tokens where name = 'A phone'"));
test.afterAll(async () => {
  await db.end();
  await client.dispose();
});

test("what one client writes, another hears of at once, and pulls", async ({ baseURL }) => {
  const phone = await listenLive(baseURL as string, token);
  try {
    expect(phone.status).toBe(200);
    expect(phone.headers.get("content-type")).toContain("text/event-stream");
    // Packed or kept back by something on the way, it would come late.
    expect(phone.headers.get("content-encoding")).toBeNull();
    expect(phone.headers.get("cache-control")).toContain("no-transform");
    await expect.poll(() => phone.heard.map((each) => each.name)).toEqual(["ready"]);
    // The channel to Supabase takes a moment to open. What comes before it does is found by looking.
    await client.post("/api/v1/thoughts", {
      headers: owner,
      data: { id: randomUUID(), body: "Before the channel is open.", tz: "UTC" },
    });
    await expect.poll(() => phone.heard.length, { timeout: 10_000 }).toBeGreaterThan(1);

    const quick: number[] = [];
    for (let i = 0; i < 5; i++) {
      await new Promise((done) => setTimeout(done, 1500));
      const [before, from] = [phone.heard.at(-1)?.seq as number, Date.now()];
      await client.post("/api/v1/sync/push", {
        headers: owner,
        data: {
          ops: [
            {
              op_id: randomUUID(),
              kind: "thought.create",
              thought: {
                id: randomUUID(),
                body: `The ${i}th from the computer.`,
                written_at: new Date().toISOString(),
                tz: "UTC",
              },
            },
          ],
        },
      });
      await expect.poll(() => phone.heard.at(-1)?.seq).toBeGreaterThan(before);
      quick.push((phone.heard.at(-1)?.at as number) - from);
      const pulled = await client.get(`/api/v1/sync/pull?since=${before}`, { headers: token });
      const page = await pulled.json();
      expect(page.thoughts.map((each: { body: string }) => each.body)).toEqual([
        `The ${i}th from the computer.`,
      ]);
      expect(page.seq).toBe(phone.heard.at(-1)?.seq);
    }
    // Heard, and not only found by looking every three seconds: then four of five are under 1.6 s in one run of
    // four. A busy machine takes 0.6 to 1.5 s for hearing it.
    expect(quick.toSorted((a, b) => a - b)[3], String(quick)).toBeLessThan(1600);

    // Settings and places are told of as they change too.
    const told: number[] = [];
    for (const theme of ["night", "day", "night", "day", "night"]) {
      await new Promise((done) => setTimeout(done, 1500));
      const [before, from] = [phone.heard.at(-1)?.seq as number, Date.now()];
      const changed = await client.patch("/api/v1/settings", { headers: owner, data: { theme } });
      expect(changed.status()).toBe(200);
      await expect.poll(() => phone.heard.at(-1)?.seq).toBeGreaterThan(before);
      told.push((phone.heard.at(-1)?.at as number) - from);
    }
    expect(told.toSorted((a, b) => a - b)[3], String(told)).toBeLessThan(1600);
  } finally {
    await phone.hangUp();
  }
});

test("without a token that is good, nobody listens", async ({ baseURL }) => {
  expect((await client.get("/api/v1/live")).status()).toBe(401);
  await client.delete(`/api/v1/tokens/${tokenId}`, { headers: owner });
  const phone = await listenLive(baseURL as string, token);
  expect(phone.status).toBe(401);
  await phone.hangUp();
});

test("a stream ends at once when its token is stopped, and so does one whose session has ended", async ({
  baseURL,
}) => {
  const phone = await listenLive(baseURL as string, token);
  await expect.poll(() => phone.heard.length).toBeGreaterThan(0);
  const signedIn = await listenLive(baseURL as string, owner);
  await expect.poll(() => signedIn.heard.length).toBeGreaterThan(0);
  await client.delete(`/api/v1/tokens/${tokenId}`, { headers: owner });
  await expect.poll(phone.isOver, { timeout: 3_000 }).toBe(true);
  expect(signedIn.isOver()).toBe(false);
  await client.post("/api/v1/auth/signout", { headers: owner });
  await expect.poll(signedIn.isOver, { timeout: 3_000 }).toBe(true);
  await phone.hangUp();
  await signedIn.hangUp();
});
