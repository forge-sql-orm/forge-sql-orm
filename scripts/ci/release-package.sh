#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
# SPDX-License-Identifier: MIT
#
# Packs one workspace package, generates its SBOMs and publishes the packed tarball to npmjs.com
# with provenance (Sigstore, via GitHub OIDC "trusted publishing", no long-lived npm token).
#
# Usage: scripts/ci/release-package.sh <package-dir> <output-dir>
#
# Environment:
#   VERSION   expected version (must match the package.json of <package-dir>)
#   NPM_TAG   npm dist-tag to publish under (default: latest)
#   DRY_RUN   when "true", packs and generates SBOMs but does not publish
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
npm_tag="${NPM_TAG:-latest}"
dry_run="${DRY_RUN:-false}"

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

if [ "$dry_run" != "true" ] && npm view "${name}@${version}" version > /dev/null 2>&1; then
  echo "${name}@${version} is already published, downloading the published tarball"
  tarball="$(npm pack "${name}@${version}" --pack-destination "$out_dir" --silent | tail -n 1)"
  echo "Done: $out_dir/$tarball"
  exit 0
fi

tarball="$(npm pack --pack-destination "$out_dir" --silent | tail -n 1)"

if [ "$dry_run" = "true" ]; then
  echo "DRY_RUN: would publish $out_dir/$tarball with tag $npm_tag"
  exit 0
fi

# Publish the exact tarball that is attached to the GitHub release.
npm publish "$out_dir/$tarball" --provenance --access public --tag "$npm_tag"
echo "Published ${name}@${version} (tag: $npm_tag)"
