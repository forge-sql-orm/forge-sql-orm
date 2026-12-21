// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

/**
 * Prepares binary assets that are not stored in git:
 *  - public/models/all-MiniLM-L6-v2: model + tokenizer/config metadata from Hugging Face
 *  - public/wasm: ONNX runtime (copied from node_modules/onnxruntime-web, so the version always
 *    matches the installed @huggingface/transformers)
 *
 * Run from examples/forge-sql-orm-example-ai/static/forge-orm-example (the working directory is the
 * target project); `npm run models:download` does it and runs before `build` and `start`.
 * Usage: npm run models:download [-- --force]
 */
import { createWriteStream } from "node:fs";
import { copyFile, mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

// npm runs scripts with the package directory as cwd
const root = process.cwd();
const force = process.argv.includes("--force");
const HF = process.env.HF_ENDPOINT ?? "https://huggingface.co";

const REPO = "Xenova/all-MiniLM-L6-v2";
const META = [
  "config.json",
  "special_tokens_map.json",
  "tokenizer.json",
  "tokenizer_config.json",
  "vocab.txt",
];
const MODEL_FILE = "onnx/model_quantized.onnx";
const WASM_FILES = [
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.asyncify.mjs",
  "ort-wasm-simd-threaded.asyncify.wasm",
];

async function exists(file) {
  try {
    return (await stat(file)).size > 0;
  } catch {
    return false;
  }
}

async function download(url, target) {
  if (!force && (await exists(target))) {
    console.log(`skip     ${path.relative(root, target)}`);
    return;
  }
  await mkdir(path.dirname(target), { recursive: true });
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok || !response.body) {
    throw new Error(`GET ${url} failed: ${response.status} ${response.statusText}`);
  }
  const expected = Number(response.headers.get("content-length") ?? 0);
  const tmp = `${target}.part`;
  try {
    await pipeline(Readable.fromWeb(response.body), createWriteStream(tmp));
    const size = (await stat(tmp)).size;
    if (expected && size !== expected) {
      throw new Error(`incomplete download of ${url}: ${size} of ${expected} bytes`);
    }
    await rename(tmp, target);
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
  console.log(`download ${path.relative(root, target)}`);
}

const modelDir = path.join(root, "public", "models", "all-MiniLM-L6-v2");
for (const file of [...META, MODEL_FILE]) {
  await download(`${HF}/${REPO}/resolve/main/${file}`, path.join(modelDir, file));
}

const ortDist = path.join(root, "node_modules", "onnxruntime-web", "dist");
const wasmDir = path.join(root, "public", "wasm");
await mkdir(wasmDir, { recursive: true });
for (const file of WASM_FILES) {
  const source = path.join(ortDist, file);
  if (!(await exists(source))) {
    throw new Error(`${source} not found. Run "npm install" first.`);
  }
  await copyFile(source, path.join(wasmDir, file));
  console.log(`copy     public/wasm/${file}`);
}
console.log("Models and ONNX runtime are ready.");
