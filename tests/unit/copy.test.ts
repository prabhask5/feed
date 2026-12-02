// The copy rules (spec 01): warm, quiet, sentence case, no exclamation marks, no productivity
// language. Feed has no message catalogue; its words are where they are shown. So this reads
// every component and page and checks every piece of text a person can be shown: the text
// between tags, the labels and placeholders, and the strings inside them.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { NUDGE_TEXT } from "@feed/shared/nudge";
import { BUILTIN_PROMPTS } from "@feed/shared/prompts";
import { fromRoot } from "../support/paths.ts";

/** Words of getting things done, which a journal of passing thoughts does not use. */
const BANNED =
  /\b(streaks?|goals?|crush(?:ed|ing)?|productiv\w*|achievements?|unlock(?:ed|s)?|level(?:led|ing)? up|hustle|optimi[sz]e\w*|habit tracker|gamif\w*)\b/i;
/** Attributes whose value a person reads or hears. */
const SHOWN = new Set(["aria-label", "placeholder", "title", "alt", "label", "summary"]);

function problems(text: string): string[] {
  const found: string[] = [];
  if (/!(?!\w|=)/.test(text)) found.push("an exclamation mark");
  const word = BANNED.exec(text)?.[0];
  if (word) found.push(`"${word}"`);
  return found;
}

/** Every piece of text in a file's JSX: [line, text]. */
function shown(file: string): [number, string][] {
  const source = ts.createSourceFile(
    file,
    readFileSync(fromRoot(file), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const out: [number, string][] = [];
  const line = (node: ts.Node) => source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  /** The strings inside an expression that is shown: a literal, a template, either side of a choice. */
  const strings = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node)) out.push([line(node), node.text]);
    else if (ts.isTemplateExpression(node)) {
      out.push([line(node), node.head.text]);
      for (const span of node.templateSpans) {
        out.push([line(span), span.literal.text]);
        strings(span.expression);
      }
    } else if (ts.isConditionalExpression(node)) {
      strings(node.whenTrue);
      strings(node.whenFalse);
    } else if (ts.isBinaryExpression(node)) {
      strings(node.left);
      strings(node.right);
    } else if (ts.isParenthesizedExpression(node)) strings(node.expression);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node) && node.text.trim()) out.push([line(node), node.text.trim()]);
    if (ts.isJsxExpression(node) && node.expression && ts.isJsxElement(node.parent))
      strings(node.expression);
    if (ts.isJsxAttribute(node) && SHOWN.has(node.name.getText()) && node.initializer) {
      if (ts.isStringLiteral(node.initializer)) out.push([line(node), node.initializer.text]);
      else if (ts.isJsxExpression(node.initializer) && node.initializer.expression)
        strings(node.initializer.expression);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

describe("the copy", () => {
  const files = execFileSync(
    "git",
    ["ls-files", "-co", "--exclude-standard", "apps/web/components", "apps/web/app"],
    { cwd: fromRoot("."), encoding: "utf8" },
  )
    .split("\n")
    .filter((file) => file.endsWith(".tsx"));

  it("is read from every component and page", () => {
    expect(files.length).toBeGreaterThan(40);
    // The reader finds what is there: text, a label, and the strings of a choice.
    const all = files.flatMap((file) => shown(file).map(([, text]) => text));
    expect(all).toContain("back to the journal");
    expect(all).toContain("A name for a new token");
    expect(all).toContain("find thoughts by meaning");
    expect(all.length).toBeGreaterThan(400);
  });

  it("has no exclamation marks and no productivity language, on any screen", () => {
    const found = files.flatMap((file) =>
      shown(file).flatMap(([line, text]) =>
        problems(text).map((what) => `${file}:${line} has ${what}: ${text.slice(0, 80)}`),
      ),
    );
    expect(found).toEqual([]);
  });

  it("nor in the prompt deck, nor in the nudge", () => {
    for (const { text } of BUILTIN_PROMPTS) expect(problems(text), text).toEqual([]);
    expect(problems(NUDGE_TEXT)).toEqual([]);
  });

  it("would catch them", () => {
    expect(problems("Well done!")).toEqual(["an exclamation mark"]);
    expect(problems("Keep your streak")).toEqual(['"streak"']);
    expect(problems("Crush your goals!")).toHaveLength(2);
    // Code that happens to be in a string is not copy.
    expect(problems("a !== b")).toEqual([]);
    expect(problems("A quiet line.")).toEqual([]);
  });
});
