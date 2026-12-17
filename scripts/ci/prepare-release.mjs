// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

// Prepares CHANGELOG.md for a release.
//
// Usage: node scripts/ci/prepare-release.mjs <version> [--prerelease]
//
// Stable release (X.Y.Z): the `## [X.Y.Z] - NEXT_RELEASE` heading gets today's date (DD.MM.YYYY,
// UTC) and a fresh `## [X.Y.(Z+1)] - NEXT_RELEASE` section is added above it.
// Pre-release (X.Y.Z-rc.N): CHANGELOG.md is left untouched (the GitHub release only says it is a
// release candidate of X.Y.Z).

import { readFileSync, writeFileSync } from "node:fs";

const [version, flag] = process.argv.slice(2);
const prerelease = flag === "--prerelease";
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/;

const match = SEMVER.exec(version ?? "");
if (!match) {
  throw new Error(`Invalid version "${version}", expected X.Y.Z or X.Y.Z-rc.N`);
}
const [, major, minor, patch, suffix] = match;
if (prerelease !== Boolean(suffix)) {
  throw new Error(
    prerelease
      ? `Pre-release versions must look like X.Y.Z-rc.N, got "${version}"`
      : `"${version}" has a pre-release suffix; tick the pre-release option`,
  );
}

if (prerelease) {
  console.log(`Pre-release ${version}: CHANGELOG.md is not modified`);
  process.exit(0);
}

const path = "CHANGELOG.md";
const changelog = readFileSync(path, "utf8");
const baseVersion = `${major}.${minor}.${patch}`;
// Plain string matching on purpose (no RegExp built from the command-line argument).
const headingPrefix = `## [${baseVersion}] - `;
const lines = changelog.split("\n");
const headingIndex = lines.findIndex((line) => line.startsWith(headingPrefix));
if (headingIndex === -1) {
  throw new Error(`CHANGELOG.md has no "## [${baseVersion}] - ..." section`);
}
const found = [lines[headingIndex], lines[headingIndex].slice(headingPrefix.length)];

if (!/^NEXT_?RELEASE$/.test(found[1].trim())) {
  throw new Error(
    `CHANGELOG.md section for ${baseVersion} is already dated ("${found[1]}"); was it released before?`,
  );
}

const now = new Date();
const date = [
  String(now.getUTCDate()).padStart(2, "0"),
  String(now.getUTCMonth() + 1).padStart(2, "0"),
  now.getUTCFullYear(),
].join(".");

const nextVersion = `${major}.${minor}.${Number(patch) + 1}`;
const nextSection = `## [${nextVersion}] - NEXT_RELEASE

📦 Dependency Updates

Updated npm dependencies to their latest versions to improve compatibility, security, and overall maintenance stability.

`;

lines[headingIndex] = `${nextSection}${headingPrefix}${date}`;
const updated = lines.join("\n");
writeFileSync(path, updated);
console.log(
  `CHANGELOG.md: released ${baseVersion} on ${date}, added ${nextVersion} - NEXT_RELEASE`,
);
