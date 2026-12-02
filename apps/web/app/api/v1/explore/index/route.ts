import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { contents } from "@/lib/server/reading";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => json(await contents(await authenticate(req))));
