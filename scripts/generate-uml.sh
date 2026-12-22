#!/usr/bin/env bash
# Renders PlantUML sources (uml/*.puml) to img/<name>.png and stages the result.
#
# Hook mode (no arguments, used by .husky/pre-commit): takes the staged sources
# (added, copied, modified or renamed) and renders them from the git index, so the PNG
# always matches what is being committed. Fails if plantuml is not installed.
# Manual mode (arguments): renders the given files from the working tree; a missing
# plantuml only produces a warning.
set -euo pipefail

HOOK_MODE=0
SOURCES=()
if [ "$#" -gt 0 ]; then
  SOURCES=("$@")
else
  HOOK_MODE=1
  while IFS= read -r -d '' f; do
    SOURCES+=("$f")
  done < <(git diff --cached --name-only -z --diff-filter=ACMR -- 'uml/*.puml')
fi

[ "${#SOURCES[@]}" -eq 0 ] && exit 0

if ! command -v plantuml >/dev/null 2>&1; then
  if [ "$HOOK_MODE" -eq 1 ]; then
    echo '❌ plantuml not found (brew install plantuml): cannot regenerate PNG files in img/.'
    exit 1
  fi
  echo '⚠️  plantuml not found (brew install plantuml): PNG files in img/ were NOT regenerated.'
  exit 0
fi

for f in "${SOURCES[@]}"; do
  base="${f##*/}"
  out="img/${base%.*}.png"
  if [ "$HOOK_MODE" -eq 1 ]; then
    render() { git show ":$f" | plantuml -tpng -pipe; }
  else
    render() { plantuml -tpng -pipe < "$f"; }
  fi
  if ! render > "$out.tmp"; then
    rm -f "$out.tmp"
    echo "❌ PlantUML failed for $f"
    exit 1
  fi
  mv "$out.tmp" "$out"
  git add -- "$out"
  echo "🖼️  $f -> $out"
done
