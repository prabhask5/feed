import { createPromptRequestSchema } from "@feed/shared/api";
import { authenticate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { createPrompt, listPrompts } from "@/lib/server/thoughts";

export const dynamic = "force-dynamic";

export const GET = api(async (req) =>
  json({ prompts: await listPrompts(await authenticate(req)) }),
);

export const POST = api(async (req) => {
  const caller = await authenticate(req);
  return json(await createPrompt(caller, await body(req, createPromptRequestSchema)), {
    status: 201,
  });
});
