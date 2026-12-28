import { openApiDocument } from "@feed/shared/api";
import { NextResponse } from "next/server";
import { VERSION } from "@/lib/version";

export const dynamic = "force-static";

export function GET() {
  return NextResponse.json(openApiDocument(VERSION));
}
