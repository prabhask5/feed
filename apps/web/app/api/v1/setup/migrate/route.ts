import { LATEST_SCHEMA_VERSION } from "@feed/db";
import { guardSetup } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { migrate, setupState } from "@/lib/server/setup";

export const POST = api(async (req) => {
  await guardSetup(req, { tokens: true });
  const result = await migrate();
  return json({
    ok: result.ok,
    method: result.method,
    applied: result.applied,
    schema_version: result.schemaVersion,
    latest_version: LATEST_SCHEMA_VERSION,
    message: result.message,
    state: setupState(),
  });
});
