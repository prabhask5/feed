import { randomUUID } from "node:crypto";
import pg from "pg";

/**
 * SQL tests need a Postgres with the Supabase roles and the `auth` schema. `pnpm stack:up`
 * starts one; TEST_DATABASE_URL points at another. When none can be reached the suites are
 * skipped locally and fail in CI.
 */
export const DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:54422/postgres";

async function probe(): Promise<boolean> {
  const client = new pg.Client({ connectionString: DATABASE_URL, connectionTimeoutMillis: 2000 });
  client.on("error", () => {});
  try {
    await client.connect();
    const found = await client.query("select to_regclass('auth.users') as users");
    return found.rows[0]?.users !== null;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

export const available = await probe();
if (!available) {
  const message = "[db tests] No Supabase-compatible Postgres can be reached. Run `pnpm stack:up`.";
  // In CI a missing database must never pass as green.
  if (process.env.CI) throw new Error(message);
  console.warn(`${message} The SQL suites are skipped.`);
}

export async function open(): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  client.on("error", () => {});
  await client.connect();
  return client;
}

export async function createUser(admin: pg.Client): Promise<string> {
  const id = randomUUID();
  await admin.query(
    // GoTrue expects empty strings, not nulls, in its token columns.
    `insert into auth.users (id, instance_id, aud, role, email, confirmation_token, recovery_token, email_change_token_new, email_change)
     values ($1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $2, '', '', '', '')`,
    [id, `test-${id}@example.com`],
  );
  return id;
}

export async function dropUser(admin: pg.Client, id: string): Promise<void> {
  await admin.query("delete from auth.users where id = $1", [id]);
}

export type Q = <T extends pg.QueryResultRow = pg.QueryResultRow>(
  sql: string,
  params?: unknown[],
) => Promise<T[]>;

/** Becomes a user for the rest of the open transaction, exactly as PostgREST would. */
export async function become(client: pg.Client, userId: string | null): Promise<void> {
  if (userId) {
    await client.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId, role: "authenticated" }),
    ]);
    await client.query("set local role authenticated");
  } else {
    await client.query("set local role anon");
  }
}

/** Runs `fn` in one transaction as the given user. */
export async function asUser<R>(
  client: pg.Client,
  userId: string | null,
  fn: (q: Q) => Promise<R>,
): Promise<R> {
  await client.query("begin");
  try {
    await become(client, userId);
    const q: Q = async (sql, params) => (await client.query(sql, params as never[])).rows as never;
    const result = await fn(q);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

/** A thought's columns for an insert, with what a test does not care about filled in. */
function thought(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: randomUUID(),
    body: "A thought.",
    written_at: "2026-05-03T14:50:00Z",
    tz: "Asia/Tokyo",
    ...over,
  };
}

export async function insertThought(q: Q, over: Record<string, unknown> = {}): Promise<string> {
  const row = thought(over);
  const columns = Object.keys(row);
  await q(
    `insert into public.fd_thoughts (${columns.join(", ")}) values (${columns.map((_, i) => `$${i + 1}`).join(", ")})`,
    Object.values(row),
  );
  return row.id as string;
}
