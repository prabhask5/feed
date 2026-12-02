import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { meaningStatus } from "@/lib/server/meaning";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => json(await meaningStatus(await authenticate(req))));
