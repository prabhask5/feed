import { z } from "zod";
import { locateRequestSchema } from "@feed/shared/api";
import { authenticate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { locateThought, unlocateThought } from "@/lib/server/thoughts";

export const dynamic = "force-dynamic";

export const PUT = api<{ id: string }>(async (req, { id }) => {
  const caller = await authenticate(req);
  return json(
    await locateThought(caller, z.uuid().parse(id), await body(req, locateRequestSchema)),
  );
});

export const DELETE = api<{ id: string }>(async (req, { id }) =>
  json(await unlocateThought(await authenticate(req), z.uuid().parse(id))),
);
