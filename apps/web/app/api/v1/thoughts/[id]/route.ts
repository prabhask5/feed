import { z } from "zod";
import { editThoughtRequestSchema } from "@feed/shared/api";
import { authenticate } from "@/lib/server/auth";
import { api, ApiError, body, json } from "@/lib/server/http";
import { deleteThought, editThought, readThought } from "@/lib/server/thoughts";

export const dynamic = "force-dynamic";

export const GET = api<{ id: string }>(async (req, { id }) => {
  const caller = await authenticate(req);
  const thought = await readThought(caller, z.uuid().parse(id));
  if (!thought) throw new ApiError("not_found", "There is no such thought.");
  return json(thought);
});

export const PATCH = api<{ id: string }>(async (req, { id }) => {
  const caller = await authenticate(req);
  const changes = await body(req, editThoughtRequestSchema);
  return json(await editThought(caller, z.uuid().parse(id), changes));
});

export const DELETE = api<{ id: string }>(async (req, { id }) => {
  const caller = await authenticate(req);
  await deleteThought(
    caller,
    z.uuid().parse(id),
    req.nextUrl.searchParams.get("for_good") === "true",
  );
  return json({ ok: true as const });
});
