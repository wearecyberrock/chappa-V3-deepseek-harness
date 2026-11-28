#!/usr/bin/env bash
# Install @chappa/core (Chappa V2 HUD, 3D Hacker Mask, Fish Audio + Voice Studio) for DeepSeek Harness.
#
# Usage:
#   ./install.sh                         # install into desktop profile + /chappa-core skill
#   ./install.sh --profile web           # target web profile
#   ./install.sh --dry-run               # show actions without modifying files
set -euo pipefail

PLUGIN_DIR="$(cd "$(dirname "$0")" && pwd)"
PROFILE="desktop"
DRY_RUN=0

while [ $# -gt 0 ]; do
  case "$1" in
    --profile) PROFILE="$2"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help)
      sed -n '2,8p' "$0"
      exit 0
      ;;
    *) echo "Unknown argument: $1" >&2; exit 1 ;;
  esac
done

if ! command -v node >/dev/null 2>&1; then
  echo "Error: node is required. Install Node.js 22+ and retry." >&2
  exit 1
fi

NODE_BIN="$(command -v node)"
echo "[chappa-core] plugin dir: $PLUGIN_DIR"
echo "[chappa-core] node:       $NODE_BIN ($("$NODE_BIN" -v))"
echo "[chappa-core] build:      none needed (zero-dependency Node.js 22 ESM)"

DSH_ROOT="${DSH_HOME:-$HOME/.dsh}"
SKILL_SRC="$PLUGIN_DIR/skills/chappa-core/SKILL.md"
SKILL_DST_DIR="$DSH_ROOT/skills/chappa-core"

if command -v dsh >/dev/null 2>&1; then
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[chappa-core] dry-run: would run: dsh plugin --profile $PROFILE add '$PLUGIN_DIR'"
  else
    dsh plugin --profile "$PROFILE" add "$PLUGIN_DIR"
  fi
else
  echo "[chappa-core] 'dsh' CLI not on PATH — install the bundle once 'dsh' is available with:"
  echo "  dsh plugin --profile $PROFILE add '$PLUGIN_DIR'"
fi

if [ -f "$SKILL_SRC" ]; then
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[chappa-core] dry-run: would install skill to $SKILL_DST_DIR/SKILL.md"
  else
    mkdir -p "$SKILL_DST_DIR"
    cp "$SKILL_SRC" "$SKILL_DST_DIR/SKILL.md"
    echo "[chappa-core] installed skill -> $SKILL_DST_DIR/SKILL.md"
  fi
fi

echo ""
echo "Done. Restart DeepSeek Harness (or preview standalone with: node '$PLUGIN_DIR/server.mjs')."
echo "Open Voice Studio with Alt+V to add your FISH_AUDIO_API_KEY and switch between Ultron & JARVIS."
