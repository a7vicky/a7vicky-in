#!/usr/bin/env bash
# Rebuild all generated files from cms/ sources, then stage changes.
# Usage:
#   ./publish.sh              — rebuild everything
#   ./publish.sh --mehfil     — rebuild only mehfil (playlist changes)
#   ./publish.sh --syahi      — rebuild only syahi pieces
#   ./publish.sh --galiyara — rebuild only Google Drive photos
#   ./publish.sh --tech       — rebuild only tech posts
#
# After running, review changes with: git diff
# Commit with: git add -A && git commit -m "content: ..."

set -euo pipefail
cd "$(dirname "$0")"

# Load .env if present (keeps secrets out of git)
if [ -f .env ]; then
  set -a; source .env; set +a
fi

MODE="${1:-all}"

case "$MODE" in
  --galiyara)
    echo "▸ Syncing galiyara photos…"
    node cms/sync.mjs --only galiyara
    ;;
  --mehfil)
    echo "▸ Syncing mehfil playlist…"
    node cms/sync.mjs --only mehfil
    ;;
  --syahi)
    echo "▸ Syncing syahi pieces…"
    node cms/sync.mjs --only syahi
    ;;
  --tech)
    echo "▸ Syncing tech posts…"
    node cms/sync.mjs --only tech
    ;;
  all|*)
    echo "▸ Syncing all content…"
    node cms/sync.mjs
    ;;
esac

echo ""
echo "Done. Review changes:"
echo "  git diff --stat"
echo "  git add -A && git commit -m 'content: describe what you added'"
echo "  git push"
