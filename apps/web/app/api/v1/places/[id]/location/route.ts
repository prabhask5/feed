import { z } from "zod";
import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { clearPlace } from "@/lib/server/thoughts";

export const dynamic = "force-dynamic";

export const DELETE = api<{ id: string }>(async (req, { id }) =>
  json(await clearPlace(await authenticate(req), z.uuid().parse(id))),
);
