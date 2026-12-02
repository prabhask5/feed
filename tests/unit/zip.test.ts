// The zip Feed writes (spec 15): read back by Feed, and by the system's own unzip.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { crc32, unzip, zip } from "@feed/shared/archive/zip";

const text = (s: string) => new TextEncoder().encode(s);
const whole = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};
const entries = [
  { name: "README.txt", data: text("A journal, in plain files.\n") },
  { name: "thoughts/2026/2026-03-14.md", data: text("# 14 March 2026\n\nCafé, déjà vu — 東京.\n") },
  { name: "empty.txt", data: new Uint8Array() },
  { name: "sketches/a.svg", data: text("<svg/>") },
];

describe("a zip file", () => {
  it("has the checksum every zip tool expects", () => {
    expect(crc32(text("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it("is read back as it was written", () => {
    const back = unzip(whole(zip(entries)));
    expect(back.map((entry) => entry.name)).toEqual(entries.map((entry) => entry.name));
    back.forEach((entry, i) =>
      expect(Array.from(entry.data)).toEqual(Array.from(entries[i]!.data)),
    );
  });

  it("is a zip to the system's own unzip", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "feed-zip-"));
    try {
      writeFileSync(
        path.join(dir, "out.zip"),
        whole(zip(entries, new Date("2026-03-14T09:41:30Z"))),
      );
      // `unzip -t` reads every entry and checks its checksum.
      expect(
        execFileSync("unzip", ["-t", path.join(dir, "out.zip")], { encoding: "utf8" }),
      ).toContain("No errors detected");
      execFileSync("unzip", ["-q", path.join(dir, "out.zip"), "-d", path.join(dir, "out")]);
      expect(readFileSync(path.join(dir, "out/thoughts/2026/2026-03-14.md"), "utf8")).toBe(
        "# 14 March 2026\n\nCafé, déjà vu — 東京.\n",
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("takes a file in pieces, and more files than the old count can say", () => {
    const pieces = [text("one, "), text("two, "), text("three")];
    const [back] = unzip(whole(zip([{ name: "a.txt", data: pieces }])));
    expect(new TextDecoder().decode(back!.data)).toBe("one, two, three");
    expect(crc32(text("three"), crc32(text("two, "), crc32(text("one, "))))).toBe(
      crc32(text("one, two, three")),
    );

    const many = Array.from({ length: 70_000 }, (_, i) => ({
      name: `sketches/${i}.svg`,
      data: text(String(i)),
    }));
    const bytes = whole(zip(many));
    const read = unzip(bytes);
    expect(read).toHaveLength(70_000);
    expect(new TextDecoder().decode(read[69_999]!.data)).toBe("69999");
    const dir = mkdtempSync(path.join(tmpdir(), "feed-zip-"));
    try {
      writeFileSync(path.join(dir, "many.zip"), bytes);
      const listed = execFileSync("unzip", ["-Z", "-1", path.join(dir, "many.zip")], {
        encoding: "utf8",
        maxBuffer: 1 << 26,
      });
      expect(listed.trimEnd().split("\n")).toHaveLength(70_000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it("refuses what is not one, or is cut short", () => {
    expect(() => unzip(text("not a zip"))).toThrow("This is not a zip file.");
    const bytes = whole(zip(entries));
    expect(() => unzip(bytes.subarray(0, bytes.length - 30))).toThrow();
  });
});
