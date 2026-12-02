import { pushSubscriptionSchema, pushUnsubscribeSchema } from "@feed/shared/api";
import { authenticate } from "@/lib/server/auth";
import { api, ApiError, body, json, requestOrigin } from "@/lib/server/http";
import { keepPushContact } from "@/lib/server/push";
import { adminClient } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";

/** Keeps a browser's subscription. The same browser again replaces what was kept for it. */
export const POST = api(async (req) => {
  const caller = await authenticate(req);
  // A device asks for its own nudges, signed in; a token is not a device.
  if (caller.via !== "session")
    throw new ApiError("forbidden", "Sign in on the device that is to be nudged.");
  const { endpoint, keys } = await body(req, pushSubscriptionSchema);
  // Which device, so that signing it out stops its nudges.
  const { data: device } = await adminClient()
    .from("fd_devices")
    .select("id")
    .eq("auth_session_id", caller.sessionId ?? "")
    .maybeSingle();
  const { error } = await adminClient()
    .from("fd_push_subscriptions")
    .upsert(
      {
        user_id: caller.userId,
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        device_id: (device as { id: string } | null)?.id ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "endpoint" },
    );
  if (error)
    throw new ApiError("upstream_error", `Could not keep the subscription: ${error.message}`);
  keepPushContact(requestOrigin(req));
  return json({ ok: true as const });
});

export const DELETE = api(async (req) => {
  const caller = await authenticate(req);
  const { endpoint } = await body(req, pushUnsubscribeSchema);
  const { error } = await caller.supabase
    .from("fd_push_subscriptions")
    .delete()
    .eq("endpoint", endpoint);
  if (error)
    throw new ApiError("upstream_error", `Could not forget the subscription: ${error.message}`);
  return json({ ok: true as const });
});
