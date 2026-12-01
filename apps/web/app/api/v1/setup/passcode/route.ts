import { createPasscodeRequestSchema } from "@feed/shared/api";
import { clearSessionCookies } from "@/lib/server/auth";
import { api, body, json, limit } from "@/lib/server/http";
import { createPasscode } from "@/lib/server/setup";

export const POST = api(async (req) => {
  limit(req, "setup", 40);
  const { passcode, confirm } = await body(req, createPasscodeRequestSchema);
  await createPasscode(passcode, confirm);
  // A session from before a reset is over; its cookie would only lead the browser astray.
  return clearSessionCookies(json({ ok: true as const }));
});
