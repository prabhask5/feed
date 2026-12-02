import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { meaningTick } from "@/lib/server/jobs";

export const dynamic = "force-dynamic";

/** Starts a run of the meaning job now. It goes on beside the answer; the status says how far it has come. */
export const POST = api(async (req) => {
  await authenticate(req);
  void meaningTick().then(
    (done) => done && console.info(`[jobs] ${done}`),
    (err: unknown) =>
      console.warn("[jobs] meaning did not run:", err instanceof Error ? err.message : err),
  );
  return json({ ok: true as const });
});
