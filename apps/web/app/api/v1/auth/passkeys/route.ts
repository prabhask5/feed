import { addPasskeyRequestSchema } from "@feed/shared/api";
import { addPasskeyOf, authenticateOwner } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { listPasskeys } from "@/lib/server/passkeys";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  await authenticateOwner(req);
  return json({ passkeys: listPasskeys() });
});

export const POST = api(async (req) => {
  await authenticateOwner(req);
  return json(await addPasskeyOf(req, await body(req, addPasskeyRequestSchema)), { status: 201 });
});
