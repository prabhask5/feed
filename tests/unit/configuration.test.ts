import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONFIG_VARIABLES, renderConfigurationDoc } from "@feed/shared/configuration";
import { fromRoot } from "../support/paths.ts";

const read = (file: string) => readFileSync(fromRoot(file), "utf8");

describe("configuration", () => {
  it("docs/configuration.md matches the configuration source", () => {
    expect(read("docs/configuration.md"), "run `pnpm docs:config`").toBe(renderConfigurationDoc());
  });

  it(".env.example and the compose file offer exactly the same variables", () => {
    const names = CONFIG_VARIABLES.map((v) => v.name).sort();
    const example = [...read(".env.example").matchAll(/^([A-Z_]+)=/gm)].map((m) => m[1]);
    expect(example.filter((name) => name !== "PORT").sort()).toEqual(names);
    const compose = [...read("docker-compose.yml").matchAll(/^ {6}([A-Z_]+): \$\{\1:-\}$/gm)];
    expect(compose.map((m) => m[1]).sort()).toEqual(names);
  });
});
