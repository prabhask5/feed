import { passcodeRequestSchema } from "@feed/shared/api";
import { signIn, welcome } from "@/lib/server/auth";
import { api, body } from "@/lib/server/http";

export const POST = api(async (req) => {
  const asked = await body(req, passcodeRequestSchema);
  return welcome(req, asked.device.kind, await signIn(req, asked));
});
