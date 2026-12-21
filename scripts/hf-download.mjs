// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

/**
 * Shared helpers for download-ai-models.mjs and download-backend-ai-models.mjs.
 * The working directory is the target project (npm runs scripts from the package directory).
 */
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export const root = process.cwd();
export const force = process.argv.includes("--force");
export const HF = process.env.HF_ENDPOINT ?? "https://huggingface.co";

/** Returns true when the file exists and is not empty. */
export async function exists(file) {
  try {
    return (await stat(file)).size > 0;
  } catch {
    return false;
  }
}

/** Returns the expected body size, or 0 when it cannot be checked (encoded body, no header). */
function expectedSize(response) {
  // content-length is the encoded size, so check it only when the body is not encoded.
  const encoding = response.headers.get("content-encoding") ?? "identity";
  return encoding === "identity" ? Number(response.headers.get("content-length") ?? 0) : 0;
}

async function fetchBody(url) {
  // Ask for the raw bytes: content-length must match what is written to disk.
  const response = await fetch(url, {
    redirect: "follow",
    headers: { "accept-encoding": "identity" },
  });
  if (!response.ok || !response.body) {
    throw new Error(`GET ${url} failed: ${response.status} ${response.statusText}`);
  }
  return response;
}

/** Writes the response to `tmp` and checks its size. */
async function saveBody(response, tmp, url) {
  await pipeline(Readable.fromWeb(response.body), createWriteStream(tmp));
  const expected = expectedSize(response);
  const size = (await stat(tmp)).size;
  if (expected && size !== expected) {
    throw new Error(`incomplete download of ${url}: ${size} of ${expected} bytes`);
  }
}

/** Downloads `url` to `target`. Skips an existing file unless --force is passed. */
export async function download(url, target) {
  const name = path.relative(root, target);
  if (!force && (await exists(target))) {
    console.log(`skip     ${name}`);
    return;
  }
  await mkdir(path.dirname(target), { recursive: true });
  const response = await fetchBody(url);
  const tmp = `${target}.part`;
  try {
    await saveBody(response, tmp, url);
    await rename(tmp, target);
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
  console.log(`download ${name}`);
}
