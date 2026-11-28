#!/usr/bin/env bash
# Install the zero-dependency Telemetry Ingestion plugin for DeepSeek Harness (Linux / macOS / WSL).
#
# Usage:
#   ./install.sh                         # register in desktop profile + install /telemetry-ingest skill
#   ./install.sh --profile web           # target web profile
#   ./install.sh --vigil-url URL         # pin explicit Vigil HTTP URL (default auto-discovers 6987/16987)
#   ./install.sh --dry-run               # show profile patch without modifying files
set -euo pipefail

PLUGIN_DIR="$(cd "$(dirname "$0")" && pwd)"
LAUNCHER="$PLUGIN_DIR/telemetry_mcp.mjs"
PROFILE="desktop"
VIGIL_URL="${VIGIL_API_BASE:-}"
BRIDGE_URL="${TELEMETRY_BRIDGE_URL:-http://127.0.0.1:6988}"
DRY_RUN=0

while [ $# -gt 0 ]; do
  case "$1" in
    --profile) PROFILE="$2"; shift 2 ;;
    --vigil-url) VIGIL_URL="$2"; shift 2 ;;
    --bridge-url) BRIDGE_URL="$2"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help)
      sed -n '2,9p' "$0"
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
echo "[telemetry-ingest] plugin dir: $PLUGIN_DIR"
echo "[telemetry-ingest] node:       $NODE_BIN ($("$NODE_BIN" -v))"
echo "[telemetry-ingest] build:      none needed (zero-dependency Node.js 22 ESM)"

DSH_ROOT="${DSH_HOME:-$HOME/.dsh}"
PROFILE_PATCH="$DSH_ROOT/profiles/$PROFILE/cordis.patch.yml"

ENV_LINES="    TELEMETRY_BRIDGE_URL: '$BRIDGE_URL'"
if [ -n "$VIGIL_URL" ]; then
  ENV_LINES="$ENV_LINES
    VIGIL_API_BASE: '$VIGIL_URL'"
fi

BLOCK="telemetry-ingest:
  transport: stdio
  command: '$NODE_BIN'
  args:
    - '$LAUNCHER'
  env:
$ENV_LINES
  startupTimeoutMs: 30000
  toolLoading: on-demand
  enabled: true"

echo ""
echo "[telemetry-ingest] profile patch: $PROFILE_PATCH"

if [ -f "$PROFILE_PATCH" ]; then
  if grep -Eq '^[[:space:]]+telemetry-ingest:' "$PROFILE_PATCH"; then
    echo "[telemetry-ingest] a 'telemetry-ingest' server is already configured — leaving it untouched."
  elif [ "$DRY_RUN" -eq 1 ]; then
    echo "[telemetry-ingest] dry-run: would insert under mcp-manager servers:"
    printf '%s\n' "$BLOCK" | sed 's/^/        /'
  elif grep -Eq '^[[:space:]]+servers:[[:space:]]*$' "$PROFILE_PATCH"; then
    cp "$PROFILE_PATCH" "$PROFILE_PATCH.bak"
    node -e '
      const fs = require("node:fs");
      const [file, block] = process.argv.slice(1);
      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
      const idx = lines.findIndex((l) => /^\s+servers:\s*$/.test(l));
      const baseIndent = (lines[idx].match(/^(\s*)/) || ["", ""])[1] + "  ";
      const indented = block.split("\n").map((l) => baseIndent + l);
      lines.splice(idx + 1, 0, ...indented);
      fs.writeFileSync(file, lines.join("\n"));
    ' "$PROFILE_PATCH" "$BLOCK"
    echo "[telemetry-ingest] inserted into $PROFILE_PATCH (backup: $PROFILE_PATCH.bak)"
  else
    echo "[telemetry-ingest] no 'servers:' anchor found in $PROFILE_PATCH. Add this under mcp-manager:"
    printf '%s\n' "$BLOCK" | sed 's/^/        /'
  fi
else
  echo "[telemetry-ingest] profile patch not found yet. Install as a DSH bundle with:"
  echo "  dsh plugin --profile $PROFILE add '$PLUGIN_DIR'"
  echo ""
  echo "Or add this under mcp-manager -> config -> servers in $PROFILE_PATCH:"
  printf '%s\n' "$BLOCK" | sed 's/^/        /'
fi

SKILL_SRC="$PLUGIN_DIR/skills/telemetry-ingest/SKILL.md"
SKILL_DST_DIR="$DSH_ROOT/skills/telemetry-ingest"
if [ -f "$SKILL_SRC" ]; then
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[telemetry-ingest] dry-run: would install skill to $SKILL_DST_DIR/SKILL.md"
  else
    mkdir -p "$SKILL_DST_DIR"
    cp "$SKILL_SRC" "$SKILL_DST_DIR/SKILL.md"
    echo "[telemetry-ingest] installed skill -> $SKILL_DST_DIR/SKILL.md"
  fi
fi

echo ""
echo "Done. Optional live SIEM/IDS webhook bridge:"
echo "  node '$PLUGIN_DIR/webhook_bridge.mjs' --port 6988 --syslog-udp-port 5514"
echo ""
echo "Restart DeepSeek Harness and run /telemetry-ingest or ask:"
echo "  \"Collect live host telemetry, enrich any public remote IPs, and push anomalies into Vigil.\""
