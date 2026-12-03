import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { threads } from "@/lib/server/reading";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => json({ threads: await threads(await authenticate(req)) }));
