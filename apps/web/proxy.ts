import { type NextRequest, NextResponse } from "next/server";
import { getConfig } from "@/lib/server/config";
import { AUTH_COOKIE, DEMO_COOKIE } from "@/lib/server/cookies";
import { demoOnly } from "@/lib/server/mode";

/**
 * Which page a visitor may open, and the Content-Security-Policy of every page and API
 * answer (the other headers are in next.config.ts, on every file too).
 *
 *  - The demo and the pressroom are always open: they hold nothing of the owner's.
 *  - In demo-only mode every other page leads to the demo, and no API answers but health.
 *  - Before setup is finished every page leads to /setup.
 *  - After it, a browser without a session cookie is led to /signin.
 *
 * Only the presence of the cookie is looked at, so that a page never waits on the network;
 * the pages hold no data, and the data is guarded by its own checks.
 */
export function proxy(req: NextRequest) {
  // The API may be called from any origin by a client that sends its own token (spec 22).
  // `*` and no credentials: a browser on another origin can never make it send a cookie.
  if (req.nextUrl.pathname.startsWith("/api/v1/")) {
    const res = req.method === "OPTIONS" ? new NextResponse(null, { status: 204 }) : route(req);
    res.headers.set("Access-Control-Allow-Origin", "*");
    res.headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.headers.set("Access-Control-Expose-Headers", "Retry-After");
    res.headers.set("Access-Control-Max-Age", "600");
    return withPolicy(res);
  }
  return withPolicy(route(req));
}

function route(req: NextRequest): NextResponse {
  const { pathname } = req.nextUrl;
  const demo = /^\/(demo|design)(\/|$)/.test(pathname);
  const to = (path: string, next?: string) => {
    const url = req.nextUrl.clone();
    url.pathname = path;
    url.search = next ? `?next=${encodeURIComponent(next)}` : "";
    return NextResponse.redirect(url);
  };

  if (demoOnly()) {
    if (pathname === "/api/v1/health") return NextResponse.next();
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: { code: "demo_only", message: "This instance serves only the demo." } },
        { status: 404 },
      );
    }
    if (!demo) return to(pathname === "/" ? "/demo" : `/demo${pathname}`);
    const res = NextResponse.next();
    res.cookies.set(DEMO_COOKIE, "only", { sameSite: "lax", maxAge: 31_536_000 });
    return res;
  }
  if (demo || pathname.startsWith("/api/")) return NextResponse.next();

  if (!configured()) return pathname === "/setup" ? NextResponse.next() : to("/setup");
  const signedIn = req.cookies.has(AUTH_COOKIE);
  if (pathname === "/setup") return to(signedIn ? "/" : "/signin");
  // (One that signed out with no signal has a cookie still, and comes to say so.)
  const hasLeft = req.nextUrl.searchParams.has("left");
  if (pathname === "/signin") return signedIn && !hasLeft ? to("/") : NextResponse.next();
  if (!signedIn) {
    const asked = pathname + req.nextUrl.search;
    return to("/signin", asked === "/" ? undefined : asked);
  }
  return NextResponse.next();
}

function configured(): boolean {
  try {
    return getConfig().configured;
  } catch {
    // A configuration that cannot be read is explained by the setup page.
    return false;
  }
}

/**
 * Nothing loads from anywhere but this server, and the page talks to nothing but this server
 * and the owner's Supabase. Scripts and styles in the page itself are allowed: Next starts a
 * page with inline scripts, and naming each one would mean no page could be kept for offline.
 */
function withPolicy(res: NextResponse): NextResponse {
  let supabase = "";
  try {
    const url = demoOnly() ? null : getConfig().supabaseUrl;
    if (url) supabase = ` ${new URL(url).origin} ${new URL(url).origin.replace(/^http/, "ws")}`;
  } catch {
    // No Supabase to name.
  }
  const dev = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
  res.headers.set(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${dev}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      `connect-src 'self'${supabase}`,
      "worker-src 'self' blob:",
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  );
  return res;
}

export const config = {
  // Pages and API routes; not Next's own files or anything with a file extension.
  matcher: ["/((?!_next/|.*\\..*).*)"],
};
