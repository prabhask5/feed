import { z } from "zod";
import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { restoreThought } from "@/lib/server/thoughts";

export const dynamic = "force-dynamic";

export const POST = api<{ id: string }>(async (req, { id }) =>
  json(await restoreThought(await authenticate(req), z.uuid().parse(id))),
);
