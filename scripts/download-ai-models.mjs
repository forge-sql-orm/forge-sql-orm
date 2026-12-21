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
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { download, exists, HF, root } from "./hf-download.mjs";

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
