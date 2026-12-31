import { createTokenRequestSchema } from "@feed/shared/api";
import { authenticate, createToken, listTokens, proven } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const { tokenId } = await authenticate(req);
  return json({ tokens: await listTokens(tokenId) });
});

export const POST = api(async (req) => {
  const asked = await proven(req);
  const { name } = await asked.body(createTokenRequestSchema);
  return json(await createToken(req, name), { status: 201 });
});
