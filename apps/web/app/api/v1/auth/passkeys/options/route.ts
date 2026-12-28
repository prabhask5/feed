import { authenticateOwner } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { askForNew } from "@/lib/server/passkeys";

export const POST = api(async (req) => {
  await authenticateOwner(req);
  return json(await askForNew(req));
});
