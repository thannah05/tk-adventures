#!/usr/bin/env bash
# Copy only the public site files into a destination directory.
# Used by the GitHub Pages workflow and by other static hosts.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST="${1:-}"

if [[ -z "$DEST" ]]; then
  echo "usage: $0 <destination-dir>" >&2
  exit 2
fi

mkdir -p "$DEST"

copy_path() {
  local src="$1"
  if [[ -e "$ROOT/$src" ]]; then
    mkdir -p "$DEST/$(dirname "$src")"
    cp -a "$ROOT/$src" "$DEST/$src"
  fi
}

# Public site allowlist. Keep paths relative so the site works under
# /tk-adventures/ on GitHub Pages and at the domain root.
for path in \
  index.html \
  404.html \
  privacy.html \
  terms.html \
  manifest.webmanifest \
  sw.js \
  .htaccess \
  css \
  js \
  assets \
  data \
  samples
do
  copy_path "$path"
done

# GitHub Pages needs this even when the source tree uses Jekyll excludes.
touch "$DEST/.nojekyll"

echo "Copied public site files to $DEST"
