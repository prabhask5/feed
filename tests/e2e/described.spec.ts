// Every route of the API, asked once with an API token wherever one may, as an iPhone app would: what
// comes back is what `/openapi.json` says, with nothing left out and nothing it does not tell of. A
// route that is new, and not asked here, fails.
import { randomUUID } from "node:crypto";
import pg from "pg";
import type { APIRequestContext } from "@playwright/test";
import { errorSchema, ROUTES } from "@feed/shared/api";
import { empty } from "../support/app.ts";
import { clearLockout, ensureSetup, PASSCODE, stack } from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

/** Asked where they can be: before there is a journal, and with a passkey of a browser's. */
const ELSEWHERE = {
  "POST /setup/connect": "setup.spec.ts",
  "POST /setup/passcode": "setup.spec.ts",
  "POST /auth/passkey": "passkeys.spec.ts",
  "POST /auth/passkeys": "passkeys.spec.ts",
  "DELETE /auth/passkeys/{id}": "passkeys.spec.ts",
  "GET /live": "live.spec.ts",
};

let db: pg.Client;
let client: APIRequestContext;
test.beforeAll(async ({ playwright, baseURL }) => {
  client = await playwright.request.newContext({ baseURL });
  await ensureSetup(client);
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
  clearLockout();
  await empty(db);
});
test.afterAll(async () => {
  await db.query("delete from fd_api_tokens where name = 'Described'");
  await db.end();
  await client.dispose();
});

test("every route answers as it is described", async ({ playwright, baseURL }) => {
  test.slow();
  const signedIn = await client.post("/api/v1/auth/passcode", {
    data: { passcode: PASSCODE, device: { name: "A client", kind: "client" } },
  });
  const session = (await signedIn.json()) as { access_token: string; refresh_token: string };
  const person = { Authorization: `Bearer ${session.access_token}` };
  let token = person;

  const asked = new Set<string>();
  type Answer = Record<string, never> & { id: string; token: string };
  /** `of`: the route as it is described. `at`: where it is, with its parameters. */
  const ask = async (of: string, at?: string, data?: unknown, by = client): Promise<Answer> => {
    const [method, path] = of.split(" ") as [string, string];
    const route = ROUTES.find((each) => each.method === method && each.path === path);
    expect(route, of).toBeDefined();
    asked.add(of);
    const headers = by === client ? (route?.auth === "owner" ? token : person) : {};
    const answer = await by.fetch(`/api/v1${at ?? path}`, { method, headers, data });
    expect(answer.status(), `${of}: ${await answer.text().catch(() => "")}`.slice(0, 300)).toBe(
      route?.status ?? 200,
    );
    if (!route?.response) return {} as Answer;
    const body = (await answer.json()) as Answer;
    // (What a schema does not know of is not in what it gives back.)
    expect(route.response.parse(body), of).toEqual(body);
    return body;
  };

  const made = await ask("POST /tokens", undefined, { name: "Described" });
  token = { Authorization: `Bearer ${made.token}` };
  for (const path of ["/health", "/openapi.json", "/instance", "/setup/state", "/setup/sql"])
    await ask(`GET ${path}`);
  await ask("POST /setup/check", undefined, { field: "supabase_url", supabase_url: stack().url });
  await ask("POST /setup/migrate");
  await ask("GET /connection");
  await ask("POST /connection/test");
  await ask("GET /tokens");
  await ask("POST /auth/passkey/options");
  await ask("GET /auth/passkeys");
  await ask("POST /auth/passkeys/read");
  await ask("POST /auth/passkeys/options");

  // A place, thoughts there and elsewhere, a drawing, and what is done with them.
  const place = await ask("POST /places", undefined, { name: "The harbour", lat: 38.7, lng: -9.1 });
  const sketch = randomUUID();
  await ask("POST /sync/push", undefined, {
    ops: [
      {
        op_id: randomUUID(),
        kind: "sketch.create",
        sketch: { id: sketch, data: "AAAA", aspect: "square" },
      },
    ],
  });
  const written = { tz: "Europe/Lisbon", written_at: "2026-05-02T07:00:00.000Z" };
  const one = await ask("POST /thoughts", undefined, {
    body: "At the harbour, early.",
    ...written,
  });
  const two = await ask("POST /thoughts", undefined, { body: "Another, to go.", ...written });
  const id = `/thoughts/${one.id}`;
  await ask("GET /thoughts", "/thoughts?limit=1");
  await ask("GET /thoughts", "/thoughts?updated_since=2026-01-01T00:00:00Z");
  await ask("GET /thoughts/{id}", id);
  await ask("PATCH /thoughts/{id}", id, { body: "At the harbour, earlier.", pinned: true });
  await ask("GET /thoughts/{id}/revisions", `${id}/revisions`);
  await ask("PUT /thoughts/{id}/location", `${id}/location`, { place_id: place.id });
  await ask("DELETE /thoughts/{id}/location", `${id}/location`);
  await ask("DELETE /thoughts/{id}", `/thoughts/${two.id}`);
  await ask("POST /thoughts/{id}/restore", `/thoughts/${two.id}/restore`);
  await ask("GET /places");
  await ask("PATCH /places/{id}", `/places/${place.id}`, { name: "Home" });
  await ask("DELETE /places/{id}/location", `/places/${place.id}/location`);
  await ask("GET /sketches/{id}", `/sketches/${sketch}`);
  await ask("GET /settings");
  await ask("PATCH /settings", undefined, { weather: false });
  await ask("GET /search", "/search?q=harbour");
  await ask("GET /search", "/search?q=nothing-has-this");
  await ask("GET /papers/{day}", "/papers/2026-05-02");
  await ask("GET /papers/{day}", "/papers/2020-01-01");
  await ask("GET /back-page/{year}", "/back-page/2026?today=2026-12-30");
  await ask("GET /sync/pull", "/sync/pull?limit=1");
  await ask("GET /sync/pull", "/sync/pull?since=0");
  await ask("GET /export");
  await ask("POST /import", undefined, { format: "notes", text: "From a file.", tz: "UTC" });

  // What is a person's alone: a browser's session, the passcode, devices and tokens.
  const browser = await playwright.request.newContext({ baseURL });
  await ask(
    "POST /auth/passcode",
    undefined,
    { passcode: PASSCODE, device: { name: "A browser", kind: "web" } },
    browser,
  );
  await ask("GET /auth/session", undefined, undefined, browser);
  const { devices } = (await ask("GET /devices")) as unknown as {
    devices: { id: string; name: string }[];
  };
  const other = devices.find((each) => each.name === "A browser") as { id: string };
  await ask("DELETE /devices/{id}", `/devices/${other.id}`);
  await ask("POST /auth/signout", undefined, undefined, browser);
  await browser.dispose();
  await ask("DELETE /tokens/{id}", `/tokens/${made.id}`);
  token = person;
  await ask("POST /auth/refresh", undefined, { refresh_token: session.refresh_token });
  await ask("POST /auth/passcode/change", undefined, {
    current: PASSCODE,
    passcode: PASSCODE,
    confirm: PASSCODE,
  });
  await ask("POST /auth/signout-everywhere");

  const all = ROUTES.map(({ method, path }) => `${method} ${path}`);
  expect(all.filter((each) => !asked.has(each) && !(each in ELSEWHERE))).toEqual([]);
  expect(Object.keys(ELSEWHERE).filter((each) => !all.includes(each))).toEqual([]);
});

test("every route that has an owner says no in the same words, and so does what is not there", async ({
  playwright,
  baseURL,
}) => {
  test.slow();
  const nobody = await playwright.request.newContext({ baseURL });
  const nowhere = randomUUID();
  for (const { method, path, auth } of ROUTES) {
    // (Signing out is done, whoever asks.)
    if (auth === "none" || path === "/auth/signout") continue;
    const at = path.replace(/\{[^}]+\}/g, (name) =>
      name === "{day}" ? "2026-05-02" : name === "{year}" ? "2026" : nowhere,
    );
    const say = () =>
      nobody.fetch(`/api/v1${at}`, {
        method,
        headers: { Authorization: "Bearer fd_not_a_token" },
        data: {},
      });
    let answer = await say();
    let body = errorSchema.parse(await answer.json());
    // (Whoever knocks this often is told to wait, and for how long.)
    if (answer.status() === 429) {
      const seconds = Number(answer.headers()["retry-after"]);
      expect(seconds).toBe(body.error.retry_after_seconds);
      await new Promise((done) => setTimeout(done, seconds * 1000));
      answer = await say();
      body = errorSchema.parse(await answer.json());
    }
    expect(answer.status(), `${method} ${path}`).toBe(401);
    expect(body.error.code, `${method} ${path}`).toBe("unauthorized");
  }
  const lost = await nobody.get("/api/v1/no-such-thing");
  expect(lost.status()).toBe(404);
  expect(errorSchema.parse(await lost.json())).toMatchObject({ error: { code: "not_found" } });
  await nobody.dispose();
});
