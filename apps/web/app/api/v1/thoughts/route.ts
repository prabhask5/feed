import { createThoughtRequestSchema, listThoughtsQuerySchema } from "@feed/shared/api";
import { authenticate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { createThought, listThoughts } from "@/lib/server/thoughts";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const caller = await authenticate(req);
  const query = listThoughtsQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams));
  return json(await listThoughts(caller, query));
});

export const POST = api(async (req) => {
  const caller = await authenticate(req);
  const { thought, created } = await createThought(
    caller,
    await body(req, createThoughtRequestSchema),
  );
  return json(thought, { status: created ? 201 : 200 });
});
