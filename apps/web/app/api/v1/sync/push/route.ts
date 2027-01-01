import { pushRequestSchema } from "@feed/shared/api";
import { authenticate } from "@/lib/server/auth";
import { wordsFor } from "@/lib/server/rows";
import { plainly } from "@/lib/server/thoughts";
import { api, ApiError, body, json } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/** Twenty megabytes: a batch may carry sketches. */
const MAX_PUSH_BYTES = 20_000_000;

/** The operations of spec 06, applied as the caller by the rules every device's writing goes by. */
export const POST = api(async (req) => {
  const caller = await authenticate(req);
  const { ops } = await body(req, pushRequestSchema, MAX_PUSH_BYTES);
  const { data, error } = await caller.supabase.rpc("fd_apply_ops", { ops });
  if (error) throw new ApiError("upstream_error", `Could not apply: ${error.message}`);
  const results = wordsFor<{ status: string; message?: string }>(data, ops.length).map((each) =>
    each.message ? { ...each, message: plainly(each.message) } : each,
  );
  return json({ results });
});
