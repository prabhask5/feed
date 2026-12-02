import { z } from "zod";
import { renamePlaceRequestSchema } from "@feed/shared/api";
import { authenticate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { renamePlace } from "@/lib/server/thoughts";

export const dynamic = "force-dynamic";

export const PATCH = api<{ id: string }>(async (req, { id }) => {
  const caller = await authenticate(req);
  const { name } = await body(req, renamePlaceRequestSchema);
  return json(await renamePlace(caller, z.uuid().parse(id), name));
});
