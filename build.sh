#!/usr/bin/env bash
# Copies the latest built Option C pages into ./public, plus the review layer.
# Run after every build.py rebuild, then deploy.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
src="${1:-$here/../designs/option-c-pages}"
rm -rf "$here/public" && mkdir -p "$here/public/_review"
for f in "$src"/*.html; do
  b="$(basename "$f")"
  case "$b" in index.html|m.html) continue;; esac   # design overview + phone viewer stay out
  cp "$f" "$here/public/$b"
done
cp -R "$src/assets" "$src/img" "$src/docs" "$here/public/"
cp "$here/review/review.js" "$here/review/review.css" "$here/public/_review/"
echo "public/ ready: $(find "$here/public" -type f | wc -l) files"
