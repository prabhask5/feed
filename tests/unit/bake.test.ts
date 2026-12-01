// Baked assets are reproducible (spec 03): the committed art is what the toolkit makes.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fromRoot } from "../support/paths.ts";

describe("baked art", () => {
  it("matches a fresh bake of the toolkit", () => {
    const out = execFileSync(process.execPath, [fromRoot("scripts/bake.ts"), "--check"], {
      encoding: "utf8",
    });
    expect(out).toMatch(/\d+ baked assets match the toolkit/);
  }, 60_000);

  it("holds nothing the manifest does not name, and no tile over 30 KB", () => {
    const art = fromRoot("apps/web/public/art");
    const manifest = Object.keys(
      JSON.parse(readFileSync(`${art}/manifest.json`, "utf8")) as object,
    );
    const files = readdirSync(art, { recursive: true })
      .map(String)
      .filter((file) => file.endsWith(".webp"));
    expect(files.sort()).toEqual(manifest.filter((file) => file.endsWith(".webp")).sort());
    // The icons and launch images, beside the art, are in the same manifest.
    const drawn = manifest.filter((file) => file.endsWith(".png"));
    expect(drawn.length).toBe(5 + 16 * 2);
    for (const file of drawn)
      expect(existsSync(fromRoot("apps/web/public", file)), file).toBe(true);
    for (const file of files) {
      expect(readFileSync(`${art}/${file}`).length, file).toBeLessThanOrEqual(30 * 1024);
    }
  });
});
