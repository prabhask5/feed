// Feed's version is in three places that must agree: whoever asks which one runs is told by the web
// app's, and the changelog says what is in it.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { fromRoot } from "../support/paths.ts";

const versionOf = (file: string) =>
  (JSON.parse(readFileSync(fromRoot(file), "utf8")) as { version: string }).version;

it("the changelog begins with the version that is built", () => {
  const version = versionOf("apps/web/package.json");
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  expect(versionOf("package.json")).toBe(version);
  const [newest] = readFileSync(fromRoot("CHANGELOG.md"), "utf8").match(/^## .*$/m) ?? [];
  expect(newest).toMatch(new RegExp(`^## ${version.replaceAll(".", "\\.")}, `));
});
