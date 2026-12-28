import { NextResponse } from "next/server";
import { authenticate } from "@/lib/server/auth";
import { api, ApiError, limit } from "@/lib/server/http";
import { endWithServer, live, whenAsked } from "@/lib/server/live";

export const dynamic = "force-dynamic";

/** Something is said this often, as a proxy ends a connection that is silent (Cloudflare: 100 s). */
const BEAT_MS = 20_000;
/** Every so many beats it is asked again whether the caller may still listen, besides when somebody signs out. */
const ASK_AGAIN = 3;

/** Says when there is something to pull, for as long as the caller stays (spec 22). */
export const GET = api(async (req) => {
  await authenticate(req);
  limit(req, "live", 60);
  const words = new TextEncoder();
  let on: ReadableStreamDefaultController<Uint8Array> | undefined;
  let beat: ReturnType<typeof setInterval> | undefined;
  const say = (text: string) => on?.enqueue(words.encode(text));
  const event = (name: string, seq: number) =>
    say(`event: ${name}\ndata: ${JSON.stringify({ seq })}\n\n`);
  // (Before the answer begins: what goes wrong here is still said as a failure.)
  let newest = 0;
  const { seq, leave } = await live().join((now) => {
    newest = now;
    event("change", now);
  });

  const end = () => {
    clearInterval(beat);
    stay();
    unask();
    leave();
    const was = on;
    on = undefined;
    try {
      was?.close();
    } catch {
      // The caller has gone already.
    }
  };
  const stay = endWithServer(end);
  const ask = () =>
    void authenticate(req).catch((error: unknown) => {
      // Only the word that it may not: a database that is away for a moment ends nothing.
      if (error instanceof ApiError && error.code === "unauthorized") end();
    });
  const unask = whenAsked(ask);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      on = controller;
      event("ready", Math.max(seq, newest));
      let beats = 0;
      beat = setInterval(() => {
        say(": beat\n\n");
        if (++beats % ASK_AGAIN === 0) ask();
      }, BEAT_MS);
      if (req.signal.aborted) end();
      else req.signal.addEventListener("abort", end, { once: true });
    },
    cancel: end,
  });
  return new NextResponse(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      // `no-transform`: packed, it would be kept back until there is enough of it.
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
});
