// The SQL half of the parity between TypeScript and SQL (spec 04). tests/unit/parity.test.ts
// runs the same fixtures through TypeScript, so the two agree with the fixtures and with
// each other.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import tags from "../fixtures/tags.json" with { type: "json" };
import words from "../fixtures/tokens.json" with { type: "json" };
import zones from "../fixtures/time-zones.json" with { type: "json" };
import { available, open } from "./support/helpers.ts";

describe.skipIf(!available)("parity with TypeScript", () => {
  let db: pg.Client;
  beforeAll(async () => {
    db = await open();
  });
  afterAll(() => db.end());

  it.each(tags)("tags: $body", async ({ body, tags: expected }) => {
    const found = await db.query("select public.fd_tags($1) as tags", [body]);
    expect(found.rows[0].tags).toEqual(expected);
  });

  it.each(words)("words: $body", async ({ body, tokens: expected }) => {
    const found = await db.query("select public.fd_tokens($1) as tokens", [body]);
    expect(found.rows[0].tokens).toEqual(expected);
  });

  it.each(zones)("$note: $at in $tz", async ({ at, tz, date, hour }) => {
    const found = await db.query(
      "select (($1::timestamptz) at time zone $2)::date::text as date, public.fd_local_hour($1::timestamptz, $2) as hour",
      [at, tz],
    );
    expect(found.rows[0]).toEqual({ date, hour });
  });
});
