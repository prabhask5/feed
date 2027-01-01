import { ApiError } from "./http";

/**
 * The rows that the database answered with, or null where it was not the database that answered: a gateway
 * that is starting says 200 with nothing, or with something of its own, and supabase-js passes that on as
 * "no rows". What is taken for a missing row ends in "stopped" or "not there", so only a list counts.
 */
export function rowsOf<T extends { id: string }>(answer: {
  data: T[] | null;
  error: unknown;
  status: number;
}): T[] | null {
  const { data, error, status } = answer;
  return !error &&
    status === 200 &&
    Array.isArray(data) &&
    data.every((row) => typeof row?.id === "string")
    ? data
    : null;
}

/** Not a 401: that tells an app that its token is dead, and only the database can say so. */
export const away = () =>
  new ApiError("upstream_error", "Could not reach Supabase. Try again in a moment.");

/** The same rows, where nothing may go on without the database's own word for them. */
export function rowsFrom<T extends { id: string }>(answer: Parameters<typeof rowsOf<T>>[0]): T[] {
  const rows = rowsOf(answer);
  if (!rows) throw away();
  return rows;
}

/**
 * What a function answered about the changes that were sent: one word for each. Anything else has saved
 * nothing that we know of, and whoever sent them must send them again.
 */
export function wordsFor<T extends { status: string }>(data: unknown, sent: number): T[] {
  const isTheirs =
    Array.isArray(data) &&
    data.length === sent &&
    data.every((word: { status?: unknown } | null) =>
      ["applied", "replayed", "refused"].includes(String(word?.status)),
    );
  if (!isTheirs) throw away();
  return data as T[];
}

/** One page of what changed. Anything else would be taken for a page with nothing on it. */
export function pageOf<T extends { more: boolean }>(data: unknown): T {
  if (typeof (data as { more?: unknown } | null)?.more !== "boolean") throw away();
  return data as T;
}
