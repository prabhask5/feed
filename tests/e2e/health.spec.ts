import { expect, test } from "./support/fixtures.ts";

test("the health endpoint reports ok, uncached", async ({ request }) => {
  const response = await request.get("/api/v1/health");
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toBe("no-store");
  expect(await response.json()).toEqual({
    status: "ok",
    mode: "journal",
    checks: { config: "ok" },
  });
});
