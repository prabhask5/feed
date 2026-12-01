import { runMigrations } from "@feed/db";
import { available, DATABASE_URL, open } from "./helpers.ts";

/** Brings the test database up to date before any suite runs. */
export default async function setup() {
  if (!available) return;
  const result = await runMigrations(DATABASE_URL);
  if (!result.ok) throw new Error(result.error);
  // Users left behind by an interrupted run.
  const db = await open();
  await db.query("delete from auth.users where email like 'test-%@example.com'");
  await db.end();
}
