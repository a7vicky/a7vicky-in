#!/usr/bin/env bash
set -e

REPO_ROOT="$(cd "$(dirname "$0")" && pwd)"
BLOG_DIR="$(dirname "$REPO_ROOT")/a7vicky-blog"
SHYAHI_DIR="$(dirname "$REPO_ROOT")/a7vicky-shyahi"
DIST="$REPO_ROOT/dist"
PORT="${PORT:-8080}"

echo "▸ Checking sibling repos..."
[ -d "$BLOG_DIR" ]   || { echo "✗ a7vicky-blog not found at $BLOG_DIR";  exit 1; }
[ -d "$SHYAHI_DIR" ] || { echo "✗ a7vicky-shyahi not found at $SHYAHI_DIR"; exit 1; }

echo "▸ Installing blog dependencies..."
cd "$BLOG_DIR" && npm ci --silent

echo "▸ Building tech blog (basePath=/tech)..."
NEXT_PUBLIC_BASE_PATH=/tech NODE_ENV=production npm run build --silent

echo "▸ Syncing Google Docs content (skipped if no real docIds)..."
cd "$REPO_ROOT" && node cms/sync.mjs || true

echo "▸ Assembling dist/..."
rm -rf "$DIST"
mkdir -p "$DIST/shyahi" "$DIST/tech"

cp "$REPO_ROOT/index.html"     "$DIST/index.html"
cp "$REPO_ROOT/avatar.png"     "$DIST/avatar.png"
cp "$SHYAHI_DIR/index.html"    "$DIST/shyahi/index.html"
cp "$SHYAHI_DIR/avatar.png"    "$DIST/shyahi/avatar.png"

  # /galiyara
  mkdir -p "$DIST/galiyara"
  cp -r "$REPO_ROOT/galiyara/." "$DIST/galiyara/"
cp -r "$BLOG_DIR/out/."        "$DIST/tech/"

echo "▸ Serving unified site at http://localhost:$PORT"
echo "   /         → author homepage"
echo "   /shyahi/  → literature"
echo "   /tech/    → tech blog"
echo ""
cd "$DIST" && python3 -m http.server "$PORT"
