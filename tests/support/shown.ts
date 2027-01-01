// What the app can show, read from its source: every text somebody can come to see or hear, and every
// movement. A test plays the journeys and holds them against it (spec 18).
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { fromRoot } from "./paths.ts";

/** Where the app's own words are. */
const PLACES = [
  "apps/web/components/edition",
  "apps/web/lib/edition",
  "apps/web/lib/client",
  "packages/shared/src/edition",
];

export interface Text {
  /** As it is in the source, with `…` for what is put in. */
  words: string;
  file: string;
  /** Whether something on the page says it. */
  isIn: (text: string) => boolean;
}

const files = (dir: string): string[] =>
  readdirSync(fromRoot(dir), { recursive: true, withFileTypes: true })
    .filter((each) => each.isFile() && /\.tsx?$/.test(each.name))
    .map((each) => path.join(each.parentPath, each.name));

/** Attributes whose words are read, or heard. */
const READ = /^(title|label|aria-label|about|placeholder|alt|say|name|now|fresh|again)$/;
/** Names in the code that look like words: a style, a key, a header, the shape of a picture. */
const NAMES =
  /^(use client|[a-z]+_[a-z_]+|[.#].*|\(function.*|M[\d-].*|url\(.*|data-.*|\d+px .*|[A-Z]{3,}|bin|find|pen|down|here|copy|passkey|broke|plus|take over|PublicKeyCredential)$/s;
const letters = (text: string) => /\p{L}{2}/u.test(text);

/** Whether a string in the source is something to read, and not a name of something in the code. */
function isRead(node: ts.Node, text: string): boolean {
  if (!letters(text) || NAMES.test(text)) return false;
  for (let at: ts.Node = node, up = node.parent; up; at = up, up = up.parent) {
    if (ts.isImportDeclaration(up) || ts.isExportDeclaration(up) || ts.isTypeNode(up)) return false;
    if (ts.isJsxAttribute(up)) return READ.test(up.name.getText());
    if (ts.isJsxExpression(up) && !ts.isJsxAttribute(up.parent)) return true;
    if (ts.isBinaryExpression(up) && /^[!=]==?$/.test(up.operatorToken.getText())) return false;
    // (What a message is about is how it is taken back, and is not read.)
    if (
      ts.isPropertyAssignment(up) &&
      up.name.getText() === "about" &&
      /messages\.ts$/.test(node.getSourceFile().fileName)
    )
      return false;
    if (ts.isElementAccessExpression(up) && up.argumentExpression === at) return false;
    if (ts.isCaseClause(up) && up.expression === at) return false;
    if (ts.isCallExpression(up) && up.arguments.includes(at as ts.Expression)) {
      const called = up.expression.getText();
      if (
        /(querySelector|matches|closest|import|getItem|setItem|removeItem|createElement|addEventListener|Error|matchMedia|RegExp|useTransition|classList|getPropertyValue|fetch|call)\b/.test(
          called,
        )
      )
        return false;
    }
    if (ts.isNewExpression(up)) return false;
    if (ts.isStatement(up) || ts.isSourceFile(up)) break;
  }
  // Elsewhere: a sentence, or a word with a capital.
  return /^\p{Lu}/u.test(text) || /\p{L} \p{L}/u.test(text);
}

const tidy = (text: string) => text.replace(/\s+/g, " ").trim();

export function texts(): Text[] {
  const found = new Map<string, Text>();
  for (const file of PLACES.flatMap(files)) {
    const source = ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    const add = (parts: string[]) => {
      const words = tidy(parts.join("…"));
      if (found.has(words)) return;
      const isIn = (text: string) => {
        let from = 0;
        return parts.every((part) => {
          const at = text.indexOf(part.replace(/\s+/g, " "), from);
          from = at + part.length;
          return at >= 0;
        });
      };
      found.set(words, { words, file: path.relative(fromRoot("."), file), isIn });
    };
    const look = (node: ts.Node): void => {
      if (ts.isJsxText(node)) {
        if (letters(node.text)) add([node.text.trim()]);
      } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        if (isRead(node, node.text)) add([node.text]);
      } else if (ts.isTemplateExpression(node)) {
        const parts = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)];
        if (isRead(node, parts.join(" "))) add(parts);
      }
      ts.forEachChild(node, look);
    };
    look(source);
  }
  // What a style sheet says.
  const sheet = "apps/web/components/edition/edition.css";
  for (const [, words = ""] of readFileSync(fromRoot(sheet), "utf8").matchAll(
    /content: "([^"]*)"/g,
  ))
    if (letters(words))
      found.set(words, { words, file: sheet, isIn: (text) => text.includes(words) });
  return [...found.values()];
}

export interface Movement {
  /** The method of the stage, or the function, that makes it. */
  of: string;
  file: string;
  /** How long it takes and its curve, where the source says so by itself. */
  ms?: number;
  curve?: string;
}

/** Every movement the press makes, and every one that a style names. */
export function movements(
  times: Record<string, number>,
  curves: Record<string, string>,
): Movement[] {
  const found = new Map<string, Movement>();
  for (const file of files("packages/press/src")) {
    if (/motion\.ts$/.test(file)) continue;
    const source = ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    const look = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        /^(move|moveAway|keepMoving)$/.test(node.expression.getText())
      ) {
        let up: ts.Node = node;
        while (
          !ts.isMethodDeclaration(up) &&
          !(
            ts.isFunctionDeclaration(up) ||
            (ts.isVariableDeclaration(up) && ts.isSourceFile(up.parent.parent.parent))
          )
        )
          up = up.parent;
        const of = (up as ts.MethodDeclaration).name.getText().replace("#", "");
        const took = node.arguments[2]?.getText() ?? "";
        const ms = /^TIMES\.\w+$/.test(took)
          ? times[took.slice(6)]
          : /^[\d.]+$/.test(took)
            ? Number(took)
            : undefined;
        const by = node.arguments[3];
        const curve = !by ? curves.out : ts.isStringLiteral(by) ? curves[by.text] : undefined;
        const each = {
          of,
          file: path.relative(fromRoot("."), file),
          ms,
          curve: node.expression.getText() === "keepMoving" ? undefined : curve,
        };
        found.set(`${of} ${took} ${by?.getText()}`, each);
      }
      ts.forEachChild(node, look);
    };
    look(source);
  }
  return [...found.values()];
}
export const keyframes = (): string[] =>
  [
    ...readFileSync(fromRoot("apps/web/components/edition/edition.css"), "utf8").matchAll(
      /@keyframes ([\w-]+)/g,
    ),
  ].map((each) => each[1] as string);
