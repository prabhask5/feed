import { proven } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { listPasskeys } from "@/lib/server/passkeys";

export const dynamic = "force-dynamic";

/** `GET /auth/passkeys` for an API token, whose proof has to be in a body. */
export const POST = api(async (req) => {
  await proven(req);
  return json({ passkeys: listPasskeys() });
});
