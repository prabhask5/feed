import { type AuthError, isAuthSessionMissingError } from "@supabase/supabase-js";
import { away, rowsFrom } from "./rows";
import { requireSupabase } from "./setup";
import { adminClient } from "./supabase";

/**
 * The steps of signing a device out. Each throws until Supabase itself says that it is done, and they go in
 * an order in which the same request, sent again, does the rest: the device leaves the list, and last ends
 * its session, which whoever asks may be using.
 */

const left = () => ({ revoked_at: new Date().toISOString(), auth_session_id: null });

/** The device of this session goes off the list. */
export async function deviceLeaves(sessionId: string): Promise<void> {
  const admin = adminClient(requireSupabase());
  rowsFrom(
    await admin.from("fd_devices").update(left()).eq("auth_session_id", sessionId).select("id"),
  );
}

/** Every device does. */
export async function everyDeviceLeaves(ownerUserId: string): Promise<void> {
  const admin = adminClient(requireSupabase());
  rowsFrom(
    await admin
      .from("fd_devices")
      .update(left())
      .eq("user_id", ownerUserId)
      .is("revoked_at", null)
      .select("id"),
  );
}

/** The auth server's own word that there is no such session any more. A gateway's refusal says nothing of it. */
const isOver = (error: AuthError) =>
  isAuthSessionMissingError(error) ||
  (error.code
    ? ["session_not_found", "session_expired", "user_not_found", "bad_jwt"].includes(error.code)
    : [401, 403].includes(error.status ?? 0) && /session|jwt|does not exist/i.test(error.message));

/** Ends the session of this access token, or all there are of its owner. One that is over already is what was asked for. */
export async function endSession(token: string, scope: "local" | "global"): Promise<void> {
  const { error } = await adminClient(requireSupabase()).auth.admin.signOut(token, scope);
  if (error && !isOver(error)) throw away();
}
