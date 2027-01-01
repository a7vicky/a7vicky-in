#!/usr/bin/env bash
set -e

REPO_ROOT="$(cd "$(dirname "$0")" && pwd)"
DIST="$REPO_ROOT/.preview-dist"
PORT="${PORT:-8080}"

echo "▸ Syncing content from cms/..."
cd "$REPO_ROOT"
if [ -f .env ]; then
  set -a; source .env; set +a
fi
node cms/sync.mjs

echo "▸ Assembling public dist (excludes cms/, .github/, secrets)..."
rm -rf "$DIST"
mkdir -p "$DIST"

# Copy only the public-facing directories and files
for item in index.html avatar.png CNAME .nojekyll tech syahi galiyara mehfil; do
  [ -e "$REPO_ROOT/$item" ] && cp -r "$REPO_ROOT/$item" "$DIST/$item"
done

echo "▸ Serving at http://127.0.0.1:$PORT (localhost only)"
echo "   /           → author homepage"
echo "   /tech/      → tech blog"
echo "   /syahi/     → hindi literature"
echo "   /galiyara/  → photo gallery"
echo "   /mehfil/    → music"
echo ""
cd "$DIST" && python3 -m http.server --bind 127.0.0.1 "$PORT"
