#!/usr/bin/env bash
# Install and build the full God's Eye View plugin for DeepSeek Harness (Linux / macOS / WSL).
#
# Usage:
#   ./install.sh                         # build app + register in desktop profile
#   ./install.sh --profile web           # target web profile
#   ./install.sh --dry-run               # show profile patch without modifying files
#   ./install.sh --skip-build            # skip npm install/build if already built
set -euo pipefail

PLUGIN_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_DIR="${GODSEYE_DIR:-$PLUGIN_DIR/app}"
LAUNCHER="$PLUGIN_DIR/gods_eye_mcp.mjs"
PROFILE="desktop"
PORT="${GODSEYE_PORT:-4173}"
API_BASE="${GODSEYE_API_BASE:-}"
DRY_RUN=0
SKIP_BUILD=0

while [ $# -gt 0 ]; do
  case "$1" in
    --profile) PROFILE="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --api-base) API_BASE="$2"; shift 2 ;;
    --app-dir) APP_DIR="$2"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    --skip-build) SKIP_BUILD=1; shift ;;
    -h|--help)
      sed -n '2,10p' "$0"
      exit 0
      ;;
    *) echo "Unknown argument: $1" >&2; exit 1 ;;
  esac
done

echo "[gods-eye-view] plugin dir: $PLUGIN_DIR"
echo "[gods-eye-view] app dir:    $APP_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: node is required. Install Node.js 22+ and retry." >&2
  exit 1
fi

NODE_BIN="$(command -v node)"
echo "[gods-eye-view] node:       $NODE_BIN ($("$NODE_BIN" -v))"

if [ ! -f "$APP_DIR/package.json" ]; then
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[gods-eye-view] dry-run: would initialize https://github.com/wearecyberrock/gods-eye-view.git into $APP_DIR"
  else
    REPO_ROOT="$(git -C "$PLUGIN_DIR" rev-parse --show-toplevel 2>/dev/null || true)"
    if [ -n "$REPO_ROOT" ] && [ "$APP_DIR" = "$PLUGIN_DIR/app" ]; then
      echo "[gods-eye-view] initializing git submodule plugins/gods-eye-view/app..."
      git -C "$REPO_ROOT" submodule update --init --recursive plugins/gods-eye-view/app
    else
      echo "[gods-eye-view] cloning https://github.com/wearecyberrock/gods-eye-view.git..."
      git clone --depth 1 https://github.com/wearecyberrock/gods-eye-view.git "$APP_DIR"
    fi
  fi
fi

if [ "$SKIP_BUILD" -eq 0 ]; then
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[gods-eye-view] dry-run: would run npm install, npm run build, and npm run build:panel in $APP_DIR"
  else
    echo "[gods-eye-view] installing dependencies & building full 3D Cesium globe + MCP panel..."
    (
      cd "$APP_DIR"
      npm install --no-audit --no-fund
      if [ -f "node_modules/esbuild/install.js" ]; then
        node node_modules/esbuild/install.js || true
      fi
      npm run build
      npm run build:panel
    )
  fi
fi

DSH_ROOT="${DSH_HOME:-$HOME/.dsh}"
PROFILE_PATCH="$DSH_ROOT/profiles/$PROFILE/cordis.patch.yml"

ENV_LINES="          GODSEYE_DIR: '$APP_DIR'
          GODSEYE_PORT: '$PORT'
          GODSEYE_AUTO_START: '1'"
if [ -n "$API_BASE" ]; then
  ENV_LINES="$ENV_LINES
          GODSEYE_API_BASE: '$API_BASE'"
fi

BLOCK="      gods-eye-view:
        transport: stdio
        command: '$NODE_BIN'
        args:
          - '$LAUNCHER'
        env:
$ENV_LINES
        startupTimeoutMs: 60000
        toolLoading: on-demand
        enabled: true"

echo ""
echo "[gods-eye-view] profile patch: $PROFILE_PATCH"

if [ -f "$PROFILE_PATCH" ]; then
  if grep -Eq '^[[:space:]]+gods-eye-view:' "$PROFILE_PATCH"; then
    echo "[gods-eye-view] a 'gods-eye-view' server is already configured — leaving it untouched."
  elif [ "$DRY_RUN" -eq 1 ]; then
    echo "[gods-eye-view] dry-run: would insert under mcp-manager servers:"
    printf '%s\n' "$BLOCK"
  elif grep -Eq '^[[:space:]]+servers:[[:space:]]*$' "$PROFILE_PATCH"; then
    cp "$PROFILE_PATCH" "$PROFILE_PATCH.bak"
    node -e '
      const fs = require("node:fs");
      const [file, block] = process.argv.slice(1);
      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
      const idx = lines.findIndex((l) => /^\s+servers:\s*$/.test(l));
      lines.splice(idx + 1, 0, ...block.split("\n"));
      fs.writeFileSync(file, lines.join("\n"));
    ' "$PROFILE_PATCH" "$BLOCK"
    echo "[gods-eye-view] inserted into $PROFILE_PATCH (backup: $PROFILE_PATCH.bak)"
  else
    echo "[gods-eye-view] no 'servers:' anchor found in $PROFILE_PATCH. Add this under mcp-manager:"
    printf '%s\n' "$BLOCK"
  fi
else
  echo "[gods-eye-view] profile patch not found yet. Install as a DSH bundle with:"
  echo "  dsh plugin --profile $PROFILE add '$PLUGIN_DIR'"
  echo ""
  echo "Or add this under mcp-manager -> config -> servers in $PROFILE_PATCH:"
  printf '%s\n' "$BLOCK"
fi

SKILL_SRC="$PLUGIN_DIR/skills/gods-eye-view/SKILL.md"
SKILL_DST_DIR="$DSH_ROOT/skills/gods-eye-view"
if [ -f "$SKILL_SRC" ]; then
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[gods-eye-view] dry-run: would install skill to $SKILL_DST_DIR/SKILL.md"
  else
    mkdir -p "$SKILL_DST_DIR"
    cp "$SKILL_SRC" "$SKILL_DST_DIR/SKILL.md"
    echo "[gods-eye-view] installed skill -> $SKILL_DST_DIR/SKILL.md"
  fi
fi

echo ""
echo "Done. Restart DeepSeek Harness and run /gods-eye-view or ask:"
echo "  \"Show San Diego in God's Eye View with military flights and nearby ships.\""
