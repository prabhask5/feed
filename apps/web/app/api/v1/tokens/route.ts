import { createTokenRequestSchema } from "@feed/shared/api";
import { authenticate, createToken, listTokens } from "@/lib/server/auth";
import { api, ApiError, body, json } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  await authenticate(req);
  return json({ tokens: await listTokens() });
});

export const POST = api(async (req) => {
  const caller = await authenticate(req);
  // A token is made by the owner in person, not by another token.
  if (caller.via !== "session") throw new ApiError("forbidden", "Sign in to make an API token.");
  const { name } = await body(req, createTokenRequestSchema);
  return json(await createToken(req, name), { status: 201 });
});
