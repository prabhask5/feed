import { changePasscodeRequestSchema, newPasscodeRequestSchema } from "@feed/shared/api";
import { changePasscode, checkPasscode, proven } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";

export const POST = api(async (req) => {
  // A session says the passcode there is; a token has said it as its proof.
  const { hash, stands, body } = await proven(req);
  if (hash) {
    const { passcode, confirm } = await body(newPasscodeRequestSchema);
    await changePasscode(req, { hash, stands }, passcode, confirm);
  } else {
    const { current, passcode, confirm } = await body(changePasscodeRequestSchema);
    await changePasscode(req, { hash: await checkPasscode(req, current) }, passcode, confirm);
  }
  return json({ ok: true as const });
});
