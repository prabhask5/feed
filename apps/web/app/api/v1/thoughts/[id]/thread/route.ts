import { z } from "zod";
import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { readThread } from "@/lib/server/thoughts";

export const dynamic = "force-dynamic";

export const GET = api<{ id: string }>(async (req, { id }) =>
  json({ thoughts: await readThread(await authenticate(req), z.uuid().parse(id)) }),
);
