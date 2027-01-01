// The API's description of itself (spec 15): every route that exists is in the OpenAPI
// document, and the document names nothing that does not exist.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ERROR_STATUS,
  errorSchema,
  openApiDocument,
  operationSchema,
  ROUTES,
} from "@feed/shared/api";
import { fromRoot } from "../support/paths.ts";

const API = fromRoot("apps/web/app/api/v1");

/** Every `METHOD /path` a route file under app/api/v1 exports. */
function routesOnDisk(dir = API): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return routesOnDisk(full);
    if (entry.name !== "route.ts") return [];
    const route = `/${path.relative(API, dir).split(path.sep).join("/")}`.replace(
      /\[(\w+)\]/g,
      "{$1}",
    );
    const methods = [
      ...readFileSync(full, "utf8").matchAll(
        /^export (?:const|function|async function) (GET|POST|PATCH|PUT|DELETE)\b/gm,
      ),
    ];
    return methods.map((m) => `${m[1]} ${route}`);
  });
}

describe("docs/api.md", () => {
  it("lists every route there is", () => {
    const page = readFileSync(fromRoot("docs/api.md"), "utf8");
    const missing = ROUTES.map(
      (route) => `\`${route.method} ${route.path.replace(/\{(\w+)\}/g, ":$1")}\``,
    ).filter((line) => !page.includes(line));
    expect(missing).toEqual([]);
  });
});

describe("the OpenAPI document", () => {
  it("holds every route there is, and no other", () => {
    const documented = ROUTES.map((route) => `${route.method} ${route.path}`);
    expect(new Set(documented).size).toBe(documented.length);
    expect(documented.toSorted()).toEqual(routesOnDisk().toSorted());
  });

  it("describes each one: what it takes, what it gives, who may call it", () => {
    const document = openApiDocument("1.2.3") as {
      info: { version: string };
      paths: Record<
        string,
        Record<
          string,
          {
            summary: string;
            security?: unknown;
            requestBody?: unknown;
            responses: Record<string, unknown>;
          }
        >
      >;
      components: {
        schemas: { Error: { properties: { error: { properties: { code: { enum: string[] } } } } } };
      };
    };
    expect(document.info.version).toBe("1.2.3");
    for (const route of ROUTES) {
      const operation = document.paths[route.path]?.[route.method.toLowerCase()];
      expect(operation, `${route.method} ${route.path}`).toBeDefined();
      expect(operation!.summary.length).toBeGreaterThan(8);
      expect(Boolean(operation!.requestBody)).toBe(Boolean(route.request ?? route.proof));
      expect(Boolean(operation!.security)).toBe(["owner", "person", "cookie"].includes(route.auth));
      expect(Object.keys(operation!.responses)).toEqual([
        String(route.status ?? 200),
        ...(route.proof ? ["403", "429"] : []),
        "default",
      ]);
    }
    // Every code a failure can carry is in the envelope's schema.
    expect(document.components.schemas.Error.properties.error.properties.code.enum).toEqual(
      expect.arrayContaining(Object.keys(ERROR_STATUS)),
    );
    expect(
      errorSchema.safeParse({
        error: { code: "locked", message: "Wait.", retry_after_seconds: 30 },
      }).success,
    ).toBe(true);
  });

  it("says what every operation has in it, and so does the guide for an app", () => {
    const document = JSON.stringify(openApiDocument("1.2.3"));
    const kinds = operationSchema.options.map((one) => one.shape.kind.value);
    for (const kind of kinds) expect(document).toContain(`"const":"${kind}"`);
    const guide = readFileSync(fromRoot("docs/iphone-app.md"), "utf8");
    // (The last two are for bringing in what earlier Feeds had.)
    expect([...guide.matchAll(/^\| `(\w+\.\w+)`/gm)].map((row) => row[1])).toEqual(
      kinds.filter((kind) => !/^(sketch|prompt)/.test(kind)),
    );
    const example = /```json\n([\s\S]+?)```/.exec(guide)![1] as string;
    for (const op of JSON.parse(example).ops) operationSchema.parse(op);
  });
});

describe("what a token does with the passcode", () => {
  it("is described as it is sent, and as it is answered", () => {
    type Described = {
      "x-proof"?: string;
      security?: object[];
      requestBody?: { content: Record<string, { schema: { allOf?: { required?: string[] }[] } }> };
      responses: Record<string, unknown>;
    };
    const { paths } = openApiDocument("1.0.0") as unknown as {
      paths: Record<string, Record<string, Described>>;
    };
    const proven = ROUTES.filter((route) => route.proof);
    expect(proven.length).toBeGreaterThan(7);
    for (const { method, path } of proven) {
      const said = paths[path]![method.toLowerCase()]!;
      const what = `${method} ${path}`;
      expect(said["x-proof"], what).toBe("passcode");
      expect(said.security, what).toContainEqual({ bearer: [] });
      expect(JSON.stringify(said.requestBody), what).toContain("as it was typed");
      expect(Object.keys(said.responses), what).toEqual(
        expect.arrayContaining(["403", "429", "default"]),
      );
    }
    // The passcode there is comes as the proof: a token leaves it out.
    const change = paths["/auth/passcode/change"]!.post!.requestBody!.content["application/json"]!;
    expect(change.schema.allOf![0]!.required).toEqual(["passcode", "confirm"]);
  });
});
