// The embedding model in the server (spec 14): thoughts in, vectors out. It runs here, in
// this process, with ONNX Runtime; nothing is sent anywhere. The model's files are in a
// folder of the image (not in the lite image, where all of this answers "not available"),
// and neither they nor the runtime are loaded until there is something to read.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type * as Tokenizers from "@huggingface/tokenizers";
import type * as Ort from "onnxruntime-node";
import type { Embedder } from "./job";

export interface ModelManifest {
  name: string;
  dimensions: number;
  pool: "mean" | "cls";
  /** Put before every text, for the models that want one. */
  prefix: string;
  maxTokens: number;
  files: { name: string; bytes: number; sha256: string }[];
}

/**
 * Where the model is: FEED_MODEL_DIR, or where the full image says it put it
 * (FEED_IMAGE_MODEL_DIR, which the image sets and nobody else does). Two names, because a
 * compose file passes FEED_MODEL_DIR through as an empty value when it is not set, and that
 * must not hide the image's own. And from the environment only: a path written here, whole
 * or worked out from the server's folder, makes Next trace the entire project into the
 * standalone output. With neither (the lite image), there is no model.
 */
const modelDir = (): string =>
  process.env.FEED_MODEL_DIR?.trim() || process.env.FEED_IMAGE_MODEL_DIR?.trim() || "";

/** A file of the model. Plain concatenation: the folder is found when the server runs, and is not part of the build to trace. */
const at = (dir: string, name: string): string => `${dir}${path.sep}${name}`;

/** The model that is there, if all of its files are; nothing otherwise. */
export function modelAt(dir = modelDir()): ModelManifest | null {
  if (!dir) return null;
  try {
    const manifest = JSON.parse(readFileSync(at(dir, "model.json"), "utf8")) as ModelManifest;
    return manifest.files.every((file) => existsSync(at(dir, file.name))) ? manifest : null;
  } catch {
    return null;
  }
}

/** Whether a model's files are the ones its manifest names. Slow (it reads them all): for tests and the build. */
export function modelIsWhole(dir = modelDir()): boolean {
  const manifest = modelAt(dir);
  return (
    manifest !== null &&
    manifest.files.every(
      (file) =>
        createHash("sha256")
          .update(readFileSync(at(dir, file.name)))
          .digest("hex") === file.sha256,
    )
  );
}

/** How many threads the model may use: half the processors, and never fewer than one. */
const modelThreads = (): number => {
  const asked = Number(process.env.FEED_MEANING_THREADS);
  return Number.isInteger(asked) && asked > 0
    ? asked
    : Math.max(1, Math.floor(os.cpus().length / 2));
};

export interface LoadedModel extends Embedder {
  manifest: ModelManifest;
  close(): Promise<void>;
}

/**
 * Loads the model. Nothing when it, or the runtime, is not there. A text is cut at the
 * model's length, pooled and normalized, so that the nearness of two vectors is their dot
 * product.
 */
export async function loadModel(
  dir = modelDir(),
  threads = modelThreads(),
): Promise<LoadedModel | null> {
  const manifest = modelAt(dir);
  if (!manifest) return null;
  let ort: typeof Ort;
  let Tokenizer: typeof Tokenizers.Tokenizer;
  try {
    ort = await import("onnxruntime-node");
    ({ Tokenizer } = await import("@huggingface/tokenizers"));
  } catch {
    return null;
  }
  const read = (name: string) => JSON.parse(readFileSync(at(dir, name), "utf8")) as object;
  const tokenizer = new Tokenizer(read("tokenizer.json"), read("tokenizer_config.json"));
  const onnx = manifest.files.find((file) => file.name.endsWith(".onnx"));
  if (!onnx) return null;
  const session = await ort.InferenceSession.create(at(dir, onnx.name), {
    intraOpNumThreads: threads,
    interOpNumThreads: 1,
    // Errors only: on a server with no graphics card it otherwise warns that it found none.
    logSeverityLevel: 3,
  });
  const typed = session.inputNames.includes("token_type_ids");
  return {
    manifest,
    async embed(texts) {
      // One text at a time. A quantized model scales its numbers by what it is given, so a
      // text's vector would otherwise depend a little on what it was batched with (0.99
      // alike, measured); a thought's vector must be its own.
      const vectors: Float32Array[] = [];
      for (const text of texts) {
        const row = tokenizer.encode(manifest.prefix + text).ids.slice(0, manifest.maxTokens);
        const shape = [1, row.length];
        const out = await session.run({
          input_ids: new ort.Tensor("int64", BigInt64Array.from(row, BigInt), shape),
          attention_mask: new ort.Tensor("int64", new BigInt64Array(row.length).fill(1n), shape),
          ...(typed
            ? { token_type_ids: new ort.Tensor("int64", new BigInt64Array(row.length), shape) }
            : {}),
        });
        const hidden = out.last_hidden_state ?? out[session.outputNames[0] as string];
        if (!hidden) throw new Error("The model answered nothing.");
        const data = hidden.data as Float32Array;
        const dim = hidden.dims[2] as number;
        const vector = new Float32Array(dim);
        // The whole of the text (the mean of its tokens), or its first token, as the model was made.
        const count = manifest.pool === "cls" ? 1 : row.length;
        for (let i = 0; i < count; i++)
          for (let d = 0; d < dim; d++)
            vector[d] = (vector[d] as number) + (data[i * dim + d] as number);
        let norm = 0;
        for (let d = 0; d < dim; d++) norm += (vector[d] as number) ** 2;
        norm = Math.sqrt(norm) || 1;
        for (let d = 0; d < dim; d++) vector[d] = (vector[d] as number) / norm;
        vectors.push(vector);
      }
      return vectors;
    },
    close: () => session.release(),
  };
}
