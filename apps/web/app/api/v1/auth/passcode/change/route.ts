import { changePasscodeRequestSchema } from "@feed/shared/api";
import { authenticate, changePasscode } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";

export const POST = api(async (req) => {
  await authenticate(req);
  const { current, passcode, confirm } = await body(req, changePasscodeRequestSchema);
  await changePasscode(req, current, passcode, confirm);
  return json({ ok: true as const });
});
