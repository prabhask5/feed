import { z } from "zod";
import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { readRevisions } from "@/lib/server/thoughts";

export const dynamic = "force-dynamic";

export const GET = api<{ id: string }>(async (req, { id }) => {
  const caller = await authenticate(req);
  return json({ revisions: await readRevisions(caller, z.uuid().parse(id)) });
});
