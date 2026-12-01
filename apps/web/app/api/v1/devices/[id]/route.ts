import { z } from "zod";
import { authenticate, revokeDevice } from "@/lib/server/auth";
import { api, ApiError, json } from "@/lib/server/http";

export const DELETE = api<{ id: string }>(async (req, { id }) => {
  await authenticate(req);
  if (!(await revokeDevice(req, z.uuid().parse(id)))) {
    throw new ApiError("not_found", "There is no such device.");
  }
  return json({ ok: true as const });
});
