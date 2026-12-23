// Serves the production standalone build the way the Docker image does: `node … <port>`.
import { spawn } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { cpus, freemem } from "node:os";
import { dirname, resolve } from "node:path";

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

// As in the full image: the embedding runtime's library for this system beside its binding
// (Next's tracing brings the binding and not the library), and the model, when it has been
// fetched (`pnpm model`). Without it the server is as the lite image is.
const runtime = "node_modules/onnxruntime-node/bin/napi-v6";
const here = `${process.platform}/${process.arch}`;
const library = resolve(web, runtime, here);
const traced = resolve(standalone, "../../node_modules/onnxruntime-node", "bin/napi-v6", here);
const pnpmTraced = resolve(
  standalone,
  "../../node_modules/.pnpm",
  `onnxruntime-node@${JSON.parse(readFileSync(resolve(web, "node_modules/onnxruntime-node/package.json"), "utf8")).version}`,
  runtime,
  here,
);
// Never over a file that is there: another server (each run starts two) may have it loaded, and
// a library that is written over while it is in use loses its resolved addresses. That server
// then ends with a segmentation fault at its next call into it.
for (const target of [traced, pnpmTraced]) {
  if (!existsSync(library) || !existsSync(resolve(target, "onnxruntime_binding.node"))) continue;
  for (const name of readdirSync(library)) {
    const [from, to] = [resolve(library, name), resolve(target, name)];
    if (existsSync(to) && statSync(to).size === statSync(from).size) continue;
    copyFileSync(from, `${to}.${process.pid}`);
    renameSync(`${to}.${process.pid}`, to);
  }
}
const model = resolve(web, "model");
const withModel = existsSync(resolve(model, "model_quantized.onnx"));

// How a server ended that stopped by itself, for the tests that then find nobody there
// (fixtures.ts): in the answer of a failed test it is read, in a log of a thousand lines not.
const port = process.argv[2] ?? "3100";
const ended = resolve(import.meta.dirname, `../../.tmp/server-${port}-ended.txt`);
rmSync(ended, { force: true });

const child = spawn(process.execPath, ["server.js"], {
  cwd: standalone,
  stdio: ["inherit", "inherit", "pipe"],
  env: {
    ...process.env,
    PORT: port,
    HOSTNAME: "127.0.0.1",
    ...(withModel && !process.env.FEED_MODEL_DIR ? { FEED_MODEL_DIR: model } : {}),
  },
});
let last = "";
child.stderr.on("data", (said) => {
  process.stderr.write(said);
  last = (last + said).slice(-2000);
});
let stopping = false;
const stop = () => {
  stopping = true;
  child.kill("SIGTERM");
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
child.on("exit", (code, signal) => {
  // A server that stops by itself in the middle of a run says how: once, on a hosted runner,
  // it was simply gone (every request after it refused), with nothing written.
  if (!stopping) {
    const free = Math.round(freemem() / 2 ** 20);
    const how = `code ${code}, signal ${signal ?? "none"}, ${free} MB of memory free, on ${cpus()[0]?.model}`;
    console.error(`[server] stopped by itself: ${how}`);
    mkdirSync(dirname(ended), { recursive: true });
    writeFileSync(ended, `${how}\n${last}`);
  }
  process.exit(code ?? (stopping ? 0 : 1));
});
