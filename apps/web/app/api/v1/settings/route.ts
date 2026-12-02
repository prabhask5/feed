import { settingsPatchSchema } from "@feed/shared/api";
import { authenticate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { changeSettings, readSettings } from "@/lib/server/thoughts";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => json(await readSettings(await authenticate(req))));

export const PATCH = api(async (req) => {
  const caller = await authenticate(req);
  return json(await changeSettings(caller, await body(req, settingsPatchSchema)));
});
