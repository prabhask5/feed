import { z } from "zod";
import { authenticateOwner, revokeDevice } from "@/lib/server/auth";
import { api, ApiError, json } from "@/lib/server/http";
import { askAgain } from "@/lib/server/live";

export const DELETE = api<{ id: string }>(async (req, { id }) => {
  await authenticateOwner(req);
  if (!(await revokeDevice(req, z.uuid().parse(id)))) {
    throw new ApiError("not_found", "There is no such device.");
  }
  askAgain();
  return json({ ok: true as const });
});
