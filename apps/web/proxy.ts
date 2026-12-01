import { type NextRequest, NextResponse } from "next/server";
import { demoOnly } from "@/lib/server/mode";

/**
 * In demo-only mode every page is the demo or one of the design's screens, which run on the
 * same invented archive, and the only API that answers is the health check. Otherwise
 * requests pass through.
 */
export function proxy(req: NextRequest) {
  if (!demoOnly()) return NextResponse.next();
  const { pathname } = req.nextUrl;
  const demo = pathname === "/demo" || pathname === "/design" || pathname.startsWith("/design/");
  if (demo || pathname === "/api/v1/health") return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: { code: "demo_only", message: "This instance serves only the demo." } },
      { status: 404 },
    );
  }
  const to = req.nextUrl.clone();
  to.pathname = "/demo";
  to.search = "";
  return NextResponse.redirect(to);
}

export const config = {
  // Pages and API routes; not Next's own files or anything with a file extension.
  matcher: ["/((?!_next/|.*\\..*).*)"],
};
