// Migrations (spec 04): they create everything, and running them again changes nothing.
import { readdirSync, readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fullMigrationSql, LATEST_SCHEMA_VERSION, MIGRATIONS, runMigrations } from "@feed/db";
import { renderBundle } from "@feed/db/bundle-render";
import { fromRoot } from "../support/paths.ts";
import { available, DATABASE_URL, open } from "./support/helpers.ts";

const TABLES = [
  "fd_api_tokens",
  "fd_applied_ops",
  "fd_auth_events",
  "fd_devices",
  // (With pgvector, which the local stack has: meaning, spec 14.)
  "fd_embeddings",
  "fd_map_atlas",
  "fd_places",
  "fd_prompts",
  "fd_push_subscriptions",
  "fd_schema_version",
  "fd_settings",
  "fd_sketches",
  "fd_thought_revisions",
  "fd_thoughts",
  "fd_tombstones",
];

/** Everything the migrations make, as text: tables, columns, indexes, triggers, policies, functions, grants. */
async function snapshot(db: pg.Client): Promise<string> {
  const parts = await Promise.all(
    [
      `select table_name, column_name, data_type, is_nullable, column_default, generation_expression
         from information_schema.columns where table_schema = 'public' and table_name like 'fd\\_%' order by 1, 2`,
      `select indexname, indexdef from pg_indexes where schemaname = 'public' and tablename like 'fd\\_%' order by 1`,
      `select event_object_table, trigger_name, action_timing, event_manipulation, action_orientation, action_statement
         from information_schema.triggers where trigger_schema = 'public' order by 1, 2, 4`,
      `select tablename, policyname, cmd, roles::text, qual, with_check from pg_policies where schemaname = 'public' order by 1, 2`,
      `select proname, pg_get_functiondef(oid) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'fd\\_%' order by 1`,
      `select table_name, grantee, privilege_type from information_schema.role_table_grants
         where table_schema = 'public' and table_name like 'fd\\_%' order by 1, 2, 3`,
      `select conrelid::regclass::text, conname, pg_get_constraintdef(oid) from pg_constraint
         where connamespace = 'public'::regnamespace order by 1, 2`,
    ].map(async (sql) => JSON.stringify((await db.query(sql)).rows)),
  );
  return parts.join("\n");
}

describe.skipIf(!available)("migrations", () => {
  let db: pg.Client;
  beforeAll(async () => {
    db = await open();
  });
  afterAll(() => db.end());

  it("the embedded bundle is the migrations directory", () => {
    const dir = fromRoot("packages/db/migrations");
    const files = readdirSync(dir)
      .filter((file) => /^\d{4}_.+\.sql$/.test(file))
      .sort();
    const rendered = renderBundle(
      files.map((file) => ({ file, sql: readFileSync(`${dir}/${file}`, "utf8") })),
    );
    expect(
      readFileSync(fromRoot("packages/db/src/bundle.generated.ts"), "utf8"),
      "run `pnpm db:bundle`",
    ).toBe(rendered);
    expect(MIGRATIONS.map((m) => m.version)).toEqual(files.map((file) => Number(file.slice(0, 4))));
  });

  it("creates every table, each with row level security", async () => {
    const found = await db.query<{ relname: string; relrowsecurity: boolean }>(
      "select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname like 'fd\\_%' order by 1",
    );
    expect(found.rows.map((row) => row.relname)).toEqual(TABLES);
    for (const row of found.rows) expect(row.relrowsecurity, row.relname).toBe(true);
  });

  it("gives nothing to a visitor who has not signed in", async () => {
    const grants = await db.query(
      "select table_name from information_schema.role_table_grants where table_schema = 'public' and table_name like 'fd\\_%' and grantee = 'anon'",
    );
    expect(grants.rows).toEqual([]);
  });

  it("running them again changes nothing", async () => {
    const before = await snapshot(db);
    const again = await runMigrations(DATABASE_URL);
    expect(again).toMatchObject({ ok: true, applied: [], schemaVersion: LATEST_SCHEMA_VERSION });
    // And the whole script, as it would be pasted into a SQL editor, twice over.
    await db.query(fullMigrationSql());
    await db.query(fullMigrationSql());
    expect(await snapshot(db)).toBe(before);
  });
});
