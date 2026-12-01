// Serves the production standalone build the way the Docker image does: `node … <port>`.
import { spawn } from "node:child_process";
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const web = resolve(import.meta.dirname, "../../../apps/web");
const standalone = resolve(web, ".next/standalone/apps/web");
if (!existsSync(resolve(standalone, "server.js"))) {
  console.error("No standalone build found. Run `pnpm build` first.");
  process.exit(1);
}

// The standalone output leaves out the static files; copy them in once per build.
const build = readFileSync(resolve(web, ".next/BUILD_ID"), "utf8");
const copied = resolve(standalone, ".next/static-copied");
if (!existsSync(copied) || readFileSync(copied, "utf8") !== build) {
  cpSync(resolve(web, ".next/static"), resolve(standalone, ".next/static"), { recursive: true });
  cpSync(resolve(web, "public"), resolve(standalone, "public"), { recursive: true });
  writeFileSync(copied, build);
}

const child = spawn(process.execPath, ["server.js"], {
  cwd: standalone,
  stdio: "inherit",
  env: { ...process.env, PORT: process.argv[2] ?? "3100", HOSTNAME: "127.0.0.1" },
});
const stop = () => child.kill("SIGTERM");
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
child.on("exit", (code) => process.exit(code ?? 0));
