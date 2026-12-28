import { checkFieldRequestSchema } from "@feed/shared/api";
import { guardSetup } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { checkField } from "@/lib/server/setup";

export const POST = api(async (req) => {
  await guardSetup(req);
  return json(await checkField(await body(req, checkFieldRequestSchema)));
});
