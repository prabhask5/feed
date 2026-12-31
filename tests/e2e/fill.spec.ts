// The invented thoughts for the local stack (`pnpm dev:seed --into`, dev/README.md): they are in the
// journal, the same each time, and filled in twice they are there once.
import type pg from "pg";
import { archive, generateArchive } from "@feed/shared/seed";
import { emptyJournal } from "../support/app.ts";
import { fill } from "../support/fill.ts";
import { clearLockout } from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  db = await emptyJournal(playwright, baseURL);
});
test.afterAll(() => db.end());

test("one command fills a journal with invented thoughts, and twice is once", async ({
  baseURL,
}) => {
  const thoughts = generateArchive(archive("small", "2026-12-30")).slice(-250);
  const inIt = async () =>
    (
      await db.query(
        `select t.id, t.body, t.written_at, t.lat is not null as "isSomewhere", p.name as place
         from fd_thoughts t left join fd_places p on p.id = t.place_id order by t.id`,
      )
    ).rows;
  clearLockout();
  await fill(baseURL as string, thoughts, () => {});
  const once = await inIt();
  expect(once).toHaveLength(250);
  const known = new Map(thoughts.map((each) => [each.id, each]));
  for (const row of once) {
    const each = known.get(row.id);
    expect(row.written_at.getTime()).toBe(each?.writtenAt);
    expect(row.place).toBe(each?.place ?? null);
    expect(row.isSomewhere).toBe(Boolean(each?.place));
  }
  await fill(baseURL as string, thoughts, () => {});
  expect(await inIt()).toEqual(once);
});
