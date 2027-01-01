import { ERROR_STATUS, type ErrorCode } from "@feed/shared/api";
import { type NextRequest, NextResponse } from "next/server";
import { ZodError, type z } from "zod";
import { getConfig, NotConfiguredError } from "./config";
import { DecryptError } from "./crypto";
import { rateLimit } from "./rate-limit";
import { sentence, whatIsWrong } from "./sentence";

/** An error that becomes the envelope `{ error: { code, message } }`. */
export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly retryAfterSeconds?: number;
  /** With `wait`: whether this passcode was looked at and was wrong. */
  readonly wrong?: boolean;
  constructor(code: ErrorCode, message: string, retryAfterSeconds?: number, wrong?: boolean) {
    // (What stands in front of Supabase answers with a page of its own when that does not.)
    super(message.replace(/<(!doctype|html)[^]*/i, "Supabase did not answer."));
    this.name = "ApiError";
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
    this.wrong = wrong;
  }
}

/** When to ask again, for whoever is told to come back later and was not told when. */
const LATER_S: Partial<Record<ErrorCode, number>> = { rate_limited: 60, not_configured: 30 };

function errorResponse(
  code: ErrorCode,
  message: string,
  retryAfterSeconds = LATER_S[code],
  wrong?: boolean,
): NextResponse {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (retryAfterSeconds) headers["Retry-After"] = String(retryAfterSeconds);
  return NextResponse.json(
    {
      error: {
        code,
        message: sentence(message),
        ...(retryAfterSeconds ? { retry_after_seconds: retryAfterSeconds } : {}),
        ...(wrong === undefined ? {} : { wrong }),
      },
    },
    { status: ERROR_STATUS[code], headers },
  );
}

export function json<T>(data: T, init?: { status?: number }): NextResponse {
  return NextResponse.json(data, {
    status: init?.status ?? 200,
    headers: { "Cache-Control": "no-store" },
  });
}

function toErrorResponse(err: unknown): NextResponse {
  if (err instanceof ApiError)
    return errorResponse(err.code, err.message, err.retryAfterSeconds, err.wrong);
  if (err instanceof ZodError) return errorResponse("bad_request", whatIsWrong(err));
  if (err instanceof NotConfiguredError) return errorResponse("not_configured", err.message);
  if (err instanceof DecryptError) return errorResponse("internal_error", err.message);
  if (err instanceof SyntaxError)
    return errorResponse("bad_request", "The request body is not valid JSON.");
  console.error("[api] unexpected error", err);
  return errorResponse("internal_error", "Something went wrong on the server.");
}

function publicUrl(): string | null {
  try {
    return getConfig().publicAppUrl;
  } catch {
    return null;
  }
}

/** The app's origin as the browser sees it, through a reverse proxy or not. */
function requestOrigin(req: NextRequest): string {
  const configured = publicUrl();
  if (configured) return new URL(configured).origin;
  const proto =
    req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ??
    req.nextUrl.protocol.replace(":", "");
  const host =
    req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ??
    req.headers.get("host") ??
    req.nextUrl.host;
  return `${proto}://${host}`;
}

/**
 * The Origin's host is the host the request was addressed to. A fallback for proxies that do
 * not pass the original scheme on: a wrong guess about http or https must not make the app
 * refuse its own pages.
 */
function sameHost(req: NextRequest): boolean {
  try {
    const origin = new URL(req.headers.get("origin") ?? "").host;
    const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "")
      .split(",")[0]
      ?.trim();
    return origin !== "" && origin === host;
  } catch {
    return false;
  }
}

/** The name of the address the request was sent to, without a port. */
export function hostOf(req: NextRequest): string {
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").split(",")[0];
  return URL.canParse(`http://${host?.trim()}`) ? new URL(`http://${host?.trim()}`).hostname : "";
}

export function clientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || req.headers.get("x-real-ip") || "unknown";
}

/** Refuses the request when this caller has made more than `limit` of its kind in a minute. */
export function limit(req: NextRequest, kind: string, perMinute: number): void {
  const result = rateLimit(`${kind}:${clientIp(req)}`, perMinute, 60_000);
  if (!result.allowed) {
    throw new ApiError(
      "rate_limited",
      "Too many requests. Wait a moment and try again.",
      result.retryAfterSeconds,
    );
  }
}

type Ctx<P> = { params: Promise<P> };
type Handler<P> = (req: NextRequest, params: P) => Promise<NextResponse> | NextResponse;

/** How many requests a minute one address may make of all the API together. */
const EVERYTHING_PER_MINUTE = 600;

/** Wraps a route handler: the limit on everything, the check against other sites, the envelope. */
export function api<P = Record<string, never>>(handler: Handler<P>) {
  return async (req: NextRequest, ctx: Ctx<P>): Promise<NextResponse> => {
    try {
      limit(req, "api", EVERYTHING_PER_MINUTE);
      // A page on another site can make the browser send the session cookie along with a
      // POST. Browsers label such requests with their Origin, so a write that relies on the
      // cookie and comes from elsewhere is refused. A bearer token is never sent by itself.
      if (
        !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
        req.headers.has("origin") &&
        !req.headers.has("authorization") &&
        req.headers.get("origin") !== requestOrigin(req) &&
        !sameHost(req)
      ) {
        throw new ApiError("forbidden", "This request came from another site.");
      }
      return await handler(req, ctx?.params ? await ctx.params : ({} as P));
    } catch (err) {
      return toErrorResponse(err);
    }
  };
}

/** The largest JSON body a route accepts. */
export const MAX_BODY_BYTES = 1_000_000;

/**
 * The body as text, and no more of it than `largest` bytes, nor for longer than `ms`. What is still to come
 * then is not read: the caller has its answer, and nobody keeps taking in what it sends.
 */
async function textOf(req: NextRequest, largest: number, ms?: number): Promise<string> {
  // Refused before anything is read, where the length is said.
  if (Number(req.headers.get("content-length") ?? 0) > largest)
    throw new ApiError("bad_request", "The request is too large.");
  const reader = req.body?.getReader();
  if (!reader) return "";
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, refuse) => {
    if (ms)
      timer = setTimeout(
        () => refuse(new ApiError("bad_request", "The request was not sent whole.")),
        ms,
      );
  });
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), late]);
      if (done) return new TextDecoder().decode(Buffer.concat(parts));
      size += value.byteLength;
      if (size > largest) throw new ApiError("bad_request", "The request is too large.");
      parts.push(value);
    }
  } finally {
    clearTimeout(timer);
  }
}

/** The request's JSON body as it was sent. */
export async function unchecked(
  req: NextRequest,
  largest = MAX_BODY_BYTES,
  ms?: number,
): Promise<unknown> {
  const text = await textOf(req, largest, ms);
  return text ? JSON.parse(text) : {};
}

/** The request's JSON body, checked against a schema. */
export async function body<S extends z.ZodType>(
  req: NextRequest,
  schema: S,
  largest = MAX_BODY_BYTES,
): Promise<z.infer<S>> {
  return schema.parse(await unchecked(req, largest));
}

/** Cookies are `Secure` when the request came over HTTPS, directly or through a proxy. */
export function isSecure(req: NextRequest): boolean {
  return requestOrigin(req).startsWith("https://");
}
