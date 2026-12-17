import { summarizeHealth, type CheckResult } from "@feed/shared/health";
import { getConfig } from "@/lib/server/config";
import { json } from "@/lib/server/http";
import { demoOnly } from "@/lib/server/mode";

export const dynamic = "force-dynamic";

/** Liveness for Docker's health check and an uptime monitor watching for the word `ok`. */
export function GET() {
  if (demoOnly()) return json(summarizeHealth("demo", {}));
  // An instance that has not been set up is well. One whose saved configuration cannot be
  // read is not: it needs the `APP_SECRET` it was saved with.
  let config: CheckResult = "ok";
  try {
    getConfig();
  } catch {
    config = "failing";
  }
  return json(summarizeHealth("journal", { config }));
}
