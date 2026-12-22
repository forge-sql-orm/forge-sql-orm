#!/bin/sh
# Renders staged PlantUML sources (uml/*.txt, uml/*.puml) to img/<name>.png and stages the result.
# Used by .husky/pre-commit. Run manually: sh scripts/generate-uml.sh [uml/file.puml ...]
set -e

if [ "$#" -gt 0 ]; then
  FILES="$*"
else
  FILES=$(git diff --cached --name-only --diff-filter=ACM -- 'uml/*.txt' 'uml/*.puml')
fi

[ -z "$FILES" ] && exit 0

if ! command -v plantuml >/dev/null 2>&1; then
  echo '⚠️  plantuml not found (brew install plantuml): PNG files in img/ were NOT regenerated.'
  exit 0
fi

for f in $FILES; do
  name=$(basename "${f%.*}")
  out="img/$name.png"
  if ! plantuml -tpng -pipe < "$f" > "$out.tmp"; then
    rm -f "$out.tmp"
    echo "❌ PlantUML failed for $f"
    exit 1
  fi
  mv "$out.tmp" "$out"
  git add "$out"
  echo "🖼️  $f -> $out"
done
