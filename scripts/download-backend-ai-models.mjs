// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

/**
 * Downloads the ONNX models (and their tokenizer/config metadata) from Hugging Face
 * into <cwd>/models. The files are not stored in git.
 *
 * Run from examples/forge-sql-orm-example-backend-ai (npm run models:download does it).
 *
 * Usage: npm run models:download [-- --force]
 */
import path from "node:path";
import { download, HF, root } from "./hf-download.mjs";

const META = ["config.json", "special_tokens_map.json", "tokenizer.json", "tokenizer_config.json"];

/** target dir (under ./models) -> Hugging Face repo and the remote model file */
const MODELS = [
  {
    dir: "all-MiniLM-L6-v2",
    repo: "Xenova/all-MiniLM-L6-v2",
    remoteModel: "onnx/model_quantized.onnx",
  },
  {
    dir: "ms-marco-MiniLM-L6-v2",
    repo: "cross-encoder/ms-marco-MiniLM-L6-v2",
    // the same int8 file is published for arm64 / avx512 / avx512_vnni
    remoteModel: "onnx/model_qint8_arm64.onnx",
  },
];

for (const { dir, repo, remoteModel } of MODELS) {
  const base = `${HF}/${repo}/resolve/main`;
  const out = path.join(root, "models", dir);
  for (const file of META) {
    await download(`${base}/${file}`, path.join(out, file));
  }
  // The runtime loads onnx/model.onnx (see ai-lib/src/index.ts), so the remote file is renamed.
  await download(`${base}/${remoteModel}`, path.join(out, "onnx", "model.onnx"));
}
console.log("Models are ready.");
