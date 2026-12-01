import { connectRequestSchema } from "@feed/shared/api";
import { guardSetup } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { saveConnection, setupState } from "@/lib/server/setup";

export const POST = api(async (req) => {
  await guardSetup(req);
  const result = await saveConnection(await body(req, connectRequestSchema));
  return json({ ...result, state: setupState() });
});
