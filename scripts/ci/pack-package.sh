#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
# SPDX-License-Identifier: MIT
#
# Packs one workspace package and generates its SBOMs. It does NOT publish: the release workflow
# publishes the packed tarball in a separate `npm publish --provenance` step.
#
# Usage: scripts/ci/pack-package.sh <package-dir> <output-dir>
#
# Environment:
#   VERSION   expected version (must match the package.json of <package-dir>)
#
# Outputs (written to $GITHUB_OUTPUT when it is set):
#   tarball   absolute path of the tarball to attach to the release (and to publish)
#   publish   "true" when the version is not on npm yet, "false" when it already is
#
# The script is idempotent: if the version is already on the registry (workflow re-run), the
# published tarball is downloaded instead, so the release assets always match what users install.
set -euo pipefail

if [ "$#" -ne 2 ]; then
  echo "Usage: $0 <package-dir> <output-dir>" >&2
  exit 2
fi

package_dir="$1"
mkdir -p "$2"
out_dir="$(cd "$2" && pwd)"
: "${VERSION:?VERSION is required}"

cd "$package_dir"

name="$(node -p 'require("./package.json").name')"
version="$(node -p 'require("./package.json").version')"
if [ "$version" != "$VERSION" ]; then
  echo "::error::$name has version $version in package.json, expected $VERSION" >&2
  exit 1
fi

base="${name}-${version}"

# SBOMs of the production dependency tree (needs installed node_modules).
npm sbom --sbom-format spdx --omit dev > "$out_dir/${base}.spdx.json"
npm sbom --sbom-format cyclonedx --omit dev > "$out_dir/${base}.cdx.json"

publish=true
if npm view "${name}@${version}" version --prefer-online > /dev/null 2>&1; then
  publish=false
  echo "${name}@${version} is already published, downloading the published tarball"
  tarball="$(npm pack "${name}@${version}" --pack-destination "$out_dir" --silent | tail -n 1)"
else
  tarball="$(npm pack --pack-destination "$out_dir" --silent | tail -n 1)"
fi

echo "Tarball: $out_dir/$tarball (publish: $publish)"
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  {
    echo "tarball=$out_dir/$tarball"
    echo "publish=$publish"
  } >> "$GITHUB_OUTPUT"
fi
