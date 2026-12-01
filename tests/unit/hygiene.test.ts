// scripts/check-hygiene.sh against a fixture repository that breaks each rule once (spec 21).
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { fromRoot } from "../support/paths.ts";

const SHA = "3d3c42e5aac5ba805825da76410c181273ba90b1";
const root = mkdtempSync(path.join(tmpdir(), "feed-hygiene-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

let repo = "";
let n = 0;

function write(file: string, content: string | Buffer): void {
  const target = path.join(repo, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function check(...args: string[]): { ok: boolean; rules: string[]; output: string } {
  const run = spawnSync("bash", [fromRoot("scripts/check-hygiene.sh"), ...args], {
    env: { ...process.env, HYGIENE_ROOT: repo },
    encoding: "utf8",
  });
  const output = run.stdout + run.stderr;
  const rules = [...output.matchAll(/^✗ ([a-z-]+): /gm)].map((m) => m[1] as string);
  return { ok: run.status === 0, rules: [...new Set(rules)], output };
}

beforeEach(() => {
  repo = path.join(root, String(n++));
  mkdirSync(repo);
  execFileSync("git", ["init", "-q"], { cwd: repo });
  write("README.md", "# A clean repository\n\nWrite to someone@example.com.\n");
  write("apps/web/app/page.tsx", "// The home page.\nexport const page = 1;\n");
  write("apps/web/public/art/tile.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]));
  write("tests/unit/a.test.ts", 'it.skip("waits", () => {}); // reason: needs the stack\n');
  write("scripts/a.mjs", 'console.info("done"); // TODO(M3) say more\n');
  write(".github/workflows/ci.yml", `steps:\n  - uses: actions/checkout@${SHA} # v7\n`);
  write("docs/spec/01.md", "- [x] Done (`a.test.ts`)\n");
});

describe("check-hygiene.sh", () => {
  it("passes a clean repository", () => {
    expect(check()).toMatchObject({ ok: true, rules: [] });
  });

  const breaks: [rule: string, file: string, content: string | Buffer][] = [
    ["top-level", "notes.txt", "a stray note\n"],
    ["stray-file", "apps/web/app/page.tsx.orig", "left by a merge\n"],
    ["stray-file", "packages/scratch/try.ts", "export {};\n"],
    ["large-file", "docs/big.md", "x".repeat(600 * 1024)],
    ["binary", "packages/shared/src/blob.bin", Buffer.from([0, 1, 2, 3, 0, 255])],
    ["debug-output", "apps/web/app/a.ts", "console" + '.log("here");\n'],
    ["debug-output", "apps/web/app/b.ts", "  debug" + "ger;\n"],
    ["todo-marker", "apps/web/app/c.ts", "// TO" + "DO: finish this\nexport {};\n"],
    ["todo-marker", "docs/d.md", "FIX" + "ME later\n"],
    ["commented-out-code", "apps/web/app/e.ts", "// const old = compute(1);\nexport {};\n"],
    ["commented-out-code", "apps/web/app/f.ts", "// save(thought);\nexport {};\n"],
    ["skipped-test", "tests/unit/g.test.ts", "it.sk" + 'ip("later", () => {});\n'],
    ["unpinned-action", ".github/workflows/h.yml", "steps:\n  - uses: actions/checkout@v7\n"],
    [
      "unpinned-action",
      ".github/workflows/o.yml",
      "jobs:\n  ci:\n    uses: someone/else/.github/workflows/p.yml@main\n",
    ],
    ["personal-data", "docs/i.md", "Mail jane.roe@" + "mail.test.dev about it.\n"],
    ["personal-data", "scripts/j.sh", "cd /Us" + "ers/jane/feed\n"],
    ["test-location", "packages/shared/src/k.test.ts", "export {};\n"],
  ];

  it.each(breaks)("%s: catches %s", (rule, file, content) => {
    write(file, content);
    const result = check();
    expect(result.ok, result.output).toBe(false);
    expect(result.rules, result.output).toEqual([rule]);
    expect(result.output).toContain(`✗ ${rule}: ${file}`);
  });

  it("allows what the rules allow", () => {
    write("apps/web/public/geo/cities.bin", Buffer.alloc(700 * 1024, 7));
    write(
      "apps/web/app/l.ts",
      "// Returns the page; the caller decides (see spec 07).\nexport {};\n",
    );
    write(
      "tests/e2e/m.spec.ts",
      'test.skip(\n  name !== "chromium",\n  "reason: Chromium only",\n);\n',
    );
    write("Dockerfile", "RUN chown node /home/node\n");
    write(
      "apps/web/app/n.css",
      '.paper { background: url("/art/tile@2x.webp"), url("/splash/393x852@3x-day.png"); }\n',
    );
    // The shared pipeline is followed at main; its stub and hook are part of the standard.
    write(
      ".github/workflows/ci.yml",
      "jobs:\n  ci:\n    uses: prabhask5/standards/.github/workflows/pipeline.yml@main\n",
    );
    write(".githooks/pre-push", "#!/usr/bin/env bash\n");
    write("ARCHITECTURE.md", "# How it works\n");
    expect(check()).toMatchObject({ ok: true, rules: [] });
  });

  describe("--release", () => {
    it("passes a repository in its end state", () => {
      write("scripts/a.mjs", 'console.info("done");\n');
      expect(check("--release")).toMatchObject({ ok: true, rules: [] });
    });

    const leftovers: [rule: string, file: string, content: string][] = [
      ["release-leftover", "docs/milestones.md", "# What is left\n"],
      ["release-leftover", "docs/agent-workflow.md", "# How it was built\n"],
      ["release-leftover", ".claude/commands/next.md", "Continue.\n"],
      ["todo-marker", "apps/web/app/n.ts", "// TODO(M9) the last one\nexport {};\n"],
      ["unticked-box", "docs/spec/02.md", "- [ ] Not proven yet\n"],
      ["milestone-wording", "docs/spec/03.md", "The design milestone decides.\n"],
      ["milestone-wording", "docs/spec/04.md", "Arrives in M4.\n"],
    ];

    it.each(leftovers)("%s: catches %s", (rule, file, content) => {
      write("scripts/a.mjs", 'console.info("done");\n');
      write(file, content);
      const result = check("--release");
      expect(result.ok, result.output).toBe(false);
      expect(result.rules, result.output).toContain(rule);
      expect(result.output).toContain(`${rule}: ${file}`);
    });
  });
});
