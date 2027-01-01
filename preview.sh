#!/usr/bin/env bash
set -e

REPO_ROOT="$(cd "$(dirname "$0")" && pwd)"
PORT="${PORT:-8080}"

echo "▸ Syncing content from cms/..."
cd "$REPO_ROOT" && node cms/sync.mjs || true

echo ""
echo "▸ Serving unified site at http://localhost:$PORT"
echo "   /           → author homepage"
echo "   /tech/      → tech blog"
echo "   /syahi/     → hindi literature"
echo "   /galiyara/  → photo gallery"
echo "   /mehfil/    → music"
echo ""
cd "$REPO_ROOT" && python3 -m http.server "$PORT"
