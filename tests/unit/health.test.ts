import { describe, expect, it } from "vitest";
import { summarizeHealth } from "@feed/shared/health";

describe("health", () => {
  it("is ok when there is nothing to check or every check passes", () => {
    expect(summarizeHealth("journal", {}).status).toBe("ok");
    expect(summarizeHealth("journal", { supabase: "ok", migrations: "ok" }).status).toBe("ok");
  });

  it("is degraded when any one check fails, and says which", () => {
    const health = summarizeHealth("journal", { supabase: "ok", jobs: "failing" });
    expect(health.status).toBe("degraded");
    expect(health.checks).toEqual({ supabase: "ok", jobs: "failing" });
  });

  it("reports the demo-only mode", () => {
    expect(summarizeHealth("demo", {})).toEqual({ status: "ok", mode: "demo", checks: {} });
  });
});
