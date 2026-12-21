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
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

// npm runs scripts with the package directory as cwd
const root = process.cwd();
const force = process.argv.includes("--force");
const HF = process.env.HF_ENDPOINT ?? "https://huggingface.co";

const META = ["config.json", "special_tokens_map.json", "tokenizer.json", "tokenizer_config.json"];

/** target dir (under ./models) -> Hugging Face repo, remote model file, local model file */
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
