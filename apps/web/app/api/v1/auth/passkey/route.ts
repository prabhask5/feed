import { passkeyRequestSchema } from "@feed/shared/api";
import { signInWithPasskey, welcome } from "@/lib/server/auth";
import { api, body } from "@/lib/server/http";

export const POST = api(async (req) => {
  const asked = await body(req, passkeyRequestSchema);
  return welcome(req, asked.device.kind, await signInWithPasskey(req, asked));
});
