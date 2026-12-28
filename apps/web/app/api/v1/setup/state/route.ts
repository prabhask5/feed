import { api, json } from "@/lib/server/http";
import { setupState } from "@/lib/server/setup";

export const dynamic = "force-dynamic";

export const GET = api((req) => json(setupState(req)));
