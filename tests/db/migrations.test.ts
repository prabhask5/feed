// Migrations (spec 04): they create everything, and running them again changes nothing.
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fullMigrationSql, LATEST_SCHEMA_VERSION, MIGRATIONS, runMigrations } from "@feed/db";
import { renderBundle } from "@feed/db/bundle-render";
import { fromRoot } from "../support/paths.ts";
import { available, createUser, DATABASE_URL, dropUser, open } from "./support/helpers.ts";

const TABLES = [
  "fd_api_tokens",
  "fd_applied_ops",
  "fd_auth_events",
  "fd_devices",
  "fd_places",
  "fd_prompts",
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

  it("Supabase tells of everything a device keeps up with", async () => {
    // (Its image makes the publication; a plain Postgres has none, and needs none.)
    const told = await db.query<{ tablename: string }>(
      "select tablename from pg_publication_tables where pubname = 'supabase_realtime' and tablename like 'fd\\_%' order by 1",
    );
    expect(told.rows.map((row) => row.tablename)).toEqual([
      "fd_places",
      "fd_settings",
      "fd_thoughts",
    ]);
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

  it("a journal that used what The Edition removed keeps everything that was written", async () => {
    const owner = await createUser(db);
    await db.query("begin");
    try {
      // As it was the release before: every migration but the last, on nothing, and all of it in use.
      await db.query(`do $$ declare t text; begin
        for t in select tablename from pg_tables where schemaname = 'public' and tablename like 'fd\\_%'
        loop execute format('drop table public.%I cascade', t); end loop; end $$`);
      for (const each of MIGRATIONS.filter((m) => m.version < 12)) await db.query(each.sql);
      const [asked, answer, card] = [randomUUID(), randomUUID(), randomUUID()];
      await db.query("insert into fd_prompts (id, user_id, text) values ($1, $2, 'A card.')", [
        card,
        owner,
      ]);
      await db.query(
        `insert into fd_thoughts (id, user_id, body, written_at, tz, reply_to, prompt_id, map_x, map_y, pinned)
         values ($1, $3, 'Asked.', now(), 'UTC', null, $4, 0.5, 0.5, true), ($2, $3, 'Answered.', now(), 'UTC', $1, null, null, null, false)`,
        [asked, answer, owner, card],
      );
      await db.query(
        "insert into fd_push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, 'https://push.example.com/a', 'k', 'a')",
        [owner],
      );
      await db.query(
        `insert into fd_settings (user_id, theme, lock_after_s, place, nudges, meaning)
         values ($1, 'night', 60, true, true, true)`,
        [owner],
      );
      const written = () =>
        db
          .query("select * from fd_thoughts where user_id = $1 order by body", [owner])
          .then((found) => found.rows);
      const before = await written();
      await db.query(MIGRATIONS.find((m) => m.version === 12)!.sql);
      expect(await written()).toEqual(before);
      expect(
        (await db.query("select * from fd_settings where user_id = $1", [owner])).rows,
      ).toMatchObject([{ theme: "night", lock_after_s: 60, place: true }]);
      expect(
        (
          await db.query(
            "select to_regclass('fd_push_subscriptions') as push, to_regclass('fd_embeddings') as vectors",
          )
        ).rows,
      ).toEqual([{ push: null, vectors: null }]);
    } finally {
      await db.query("rollback");
      await dropUser(db, owner);
    }
  });

  it("whoever had the lock without choosing it keeps it, and a new owner starts without", async () => {
    const [old, chose, fresh] = [await createUser(db), await createUser(db), await createUser(db)];
    await db.query("begin");
    try {
      await db.query("alter table fd_settings alter column lock_after_s set default 300");
      for (const owner of [old, chose])
        await db.query("insert into fd_devices (user_id, name, kind) values ($1, 'A', 'web')", [
          owner,
        ]);
      await db.query("insert into fd_settings (user_id, lock_after_s) values ($1, null)", [chose]);
      await db.query(MIGRATIONS.find((m) => m.version === 13)!.sql);
      await db.query("insert into fd_settings (user_id) values ($1)", [fresh]);
      const after = async (owner: string) =>
        (await db.query("select lock_after_s from fd_settings where user_id = $1", [owner])).rows;
      expect(await after(old)).toEqual([{ lock_after_s: 300 }]);
      expect(await after(chose)).toEqual([{ lock_after_s: null }]);
      expect(await after(fresh)).toEqual([{ lock_after_s: null }]);
    } finally {
      await db.query("rollback");
      for (const owner of [old, chose, fresh]) await dropUser(db, owner);
    }
  });
});
