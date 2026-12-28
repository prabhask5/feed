import { z } from "zod";
import { authenticateOwner, revokeToken } from "@/lib/server/auth";
import { api, ApiError, json } from "@/lib/server/http";
import { askAgain } from "@/lib/server/live";

export const DELETE = api<{ id: string }>(async (req, { id }) => {
  await authenticateOwner(req);
  if (!(await revokeToken(req, z.uuid().parse(id)))) {
    throw new ApiError("not_found", "There is no such token.");
  }
  askAgain();
  return json({ ok: true as const });
});
