import { authenticateOwner, removePasskeyOf } from "@/lib/server/auth";
import { api, ApiError, json } from "@/lib/server/http";

export const DELETE = api<{ id: string }>(async (req, { id }) => {
  await authenticateOwner(req);
  if (!(await removePasskeyOf(req, id)))
    throw new ApiError("not_found", "There is no such passkey.");
  return json({ ok: true as const });
});
