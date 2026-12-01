import { type NextRequest, NextResponse } from "next/server";
import { demoOnly } from "@/lib/server/mode";

/**
 * In demo-only mode every page is the demo, and the only API that answers is the health
 * check. Otherwise requests pass through.
 */
export function proxy(req: NextRequest) {
  if (!demoOnly()) return NextResponse.next();
  const { pathname } = req.nextUrl;
  if (pathname === "/demo" || pathname === "/api/v1/health") return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: { code: "demo_only", message: "This instance serves only the demo." } },
      { status: 404 },
    );
  }
  const demo = req.nextUrl.clone();
  demo.pathname = "/demo";
  demo.search = "";
  return NextResponse.redirect(demo);
}

export const config = {
  // Pages and API routes; not Next's own files or anything with a file extension.
  matcher: ["/((?!_next/|.*\\..*).*)"],
};
