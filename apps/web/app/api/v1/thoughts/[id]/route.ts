import { z } from "zod";
import { authenticate } from "@/lib/server/auth";
import { api, ApiError, json } from "@/lib/server/http";
import { readThought } from "@/lib/server/thoughts";

export const dynamic = "force-dynamic";

export const GET = api<{ id: string }>(async (req, { id }) => {
  const caller = await authenticate(req);
  const thought = await readThought(caller, z.uuid().parse(id));
  if (!thought) throw new ApiError("not_found", "There is no such thought.");
  return json(thought);
});
