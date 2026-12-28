import { createTokenRequestSchema } from "@feed/shared/api";
import { authenticate, authenticateOwner, createToken, listTokens } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  await authenticate(req);
  return json({ tokens: await listTokens() });
});

export const POST = api(async (req) => {
  await authenticateOwner(req);
  const { name } = await body(req, createTokenRequestSchema);
  return json(await createToken(req, name), { status: 201 });
});
