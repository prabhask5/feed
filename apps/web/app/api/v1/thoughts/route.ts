import { createThoughtRequestSchema } from "@feed/shared/api";
import { authenticate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { createThought } from "@/lib/server/thoughts";

export const POST = api(async (req) => {
  const caller = await authenticate(req);
  const { thought, created } = await createThought(
    caller,
    await body(req, createThoughtRequestSchema),
  );
  return json(thought, { status: created ? 201 : 200 });
});
