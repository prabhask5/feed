import { promptId } from "@feed/shared/api";
import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { retirePrompt } from "@/lib/server/thoughts";

export const dynamic = "force-dynamic";

export const PUT = api<{ id: string }>(async (req, { id }) =>
  json(await retirePrompt(await authenticate(req), promptId.parse(id), true)),
);

export const DELETE = api<{ id: string }>(async (req, { id }) =>
  json(await retirePrompt(await authenticate(req), promptId.parse(id), false)),
);
