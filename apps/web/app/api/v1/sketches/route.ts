import { createSketchRequestSchema } from "@feed/shared/api";
import { authenticate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { createSketch } from "@/lib/server/thoughts";

export const dynamic = "force-dynamic";

/** Two megabytes of strokes, and room for the rest of the request. */
const MAX_SKETCH_BYTES = 2_500_000;

export const POST = api(async (req) => {
  const caller = await authenticate(req);
  const { sketch } = await createSketch(
    caller,
    await body(req, createSketchRequestSchema, MAX_SKETCH_BYTES),
  );
  return json(sketch, { status: 201 });
});
