// What `/api/v1/health` reports. The instance is `ok` when every check passes and `degraded`
// when any one fails; a monitor watches for the word.

export type CheckResult = "ok" | "failing";

export interface Health {
  status: "ok" | "degraded";
  /** `demo` when the instance serves only the demo archive. */
  mode: "journal" | "demo";
  checks: Record<string, CheckResult>;
}

export function summarizeHealth(mode: Health["mode"], checks: Record<string, CheckResult>): Health {
  const failing = Object.values(checks).some((result) => result === "failing");
  return { status: failing ? "degraded" : "ok", mode, checks };
}
