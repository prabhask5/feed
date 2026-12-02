import { searchMeaningRequestSchema } from "@feed/shared/api";
import { authenticate } from "@/lib/server/auth";
import { api, body, json, limit } from "@/lib/server/http";
import { searchMeaning } from "@/lib/server/meaning";

export const dynamic = "force-dynamic";

/** Each question is read by the model: a person typing asks a few a second at most. */
const QUESTIONS_PER_MINUTE = 120;

export const POST = api(async (req) => {
  const caller = await authenticate(req);
  limit(req, "meaning", QUESTIONS_PER_MINUTE);
  const { q, k } = await body(req, searchMeaningRequestSchema);
  return json({ near: await searchMeaning(caller, q, k) });
});
