import { pullQuerySchema } from "@feed/shared/api";
import { authenticate } from "@/lib/server/auth";
import { api, ApiError, json } from "@/lib/server/http";
import { pageOf } from "@/lib/server/rows";

export const dynamic = "force-dynamic";

type Page = { more: boolean; thoughts?: { id: string; written_at: string }[] } & Record<
  string,
  unknown
>;

/** What changed after a seq; or the first sync, from the newest thought back (spec 06, 22). */
export const GET = api(async (req) => {
  const caller = await authenticate(req);
  const query = pullQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams));
  const asked =
    query.since !== undefined
      ? caller.supabase.rpc("fd_pull", { since_seq: query.since, lim: query.limit })
      : caller.supabase.rpc("fd_pull_initial", {
          before_written_at: query.before_written_at ?? null,
          before_id: query.before_id ?? null,
          lim: query.limit,
        });
  const { data, error } = await asked;
  if (error) throw new ApiError("upstream_error", `Could not pull: ${error.message}`);
  const page = pageOf<Page>(data);
  // The first sync's next page begins after the last thought of this one.
  const last = query.since === undefined && page.more ? page.thoughts?.at(-1) : undefined;
  return json(
    last ? { ...page, next: { before_written_at: last.written_at, before_id: last.id } } : page,
  );
});
