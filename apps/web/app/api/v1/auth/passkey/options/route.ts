import { api, json } from "@/lib/server/http";
import { askForOne } from "@/lib/server/passkeys";

export const POST = api(async (req) => json(await askForOne(req)));
