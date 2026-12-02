import { importRequestSchema } from "@feed/shared/api";
import { importText } from "@/lib/server/archive";
import { authenticate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/** A file's text is larger than other requests: twenty megabytes of it. */
const MAX_IMPORT_BYTES = 20_000_000;

export const POST = api(async (req) => {
  const caller = await authenticate(req);
  return json(await importText(caller, await body(req, importRequestSchema, MAX_IMPORT_BYTES)));
});
