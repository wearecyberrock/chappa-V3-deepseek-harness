#!/usr/bin/env bash
# Install the zero-dependency Threat Intelligence plugin for DeepSeek Harness (Linux / macOS / WSL).
#
# Usage:
#   ./install.sh                         # register in desktop profile + install /threat-intel skill
#   ./install.sh --profile web           # target web profile
#   ./install.sh --dry-run               # show profile patch without modifying files
set -euo pipefail

PLUGIN_DIR="$(cd "$(dirname "$0")" && pwd)"
LAUNCHER="$PLUGIN_DIR/threat_intel_mcp.mjs"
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
echo "[threat-intel] plugin dir: $PLUGIN_DIR"
echo "[threat-intel] node:       $NODE_BIN ($("$NODE_BIN" -v))"
echo "[threat-intel] build:      none needed (zero-dependency Node.js 22 ESM)"

DSH_ROOT="${DSH_HOME:-$HOME/.dsh}"
PROFILE_PATCH="$DSH_ROOT/profiles/$PROFILE/cordis.patch.yml"

BLOCK="threat-intel:
  transport: stdio
  command: '$NODE_BIN'
  args:
    - '$LAUNCHER'
  env:
    THREAT_INTEL_CACHE_TTL_MS: '900000'
    THREAT_INTEL_TIMEOUT_MS: '10000'
  startupTimeoutMs: 30000
  toolLoading: on-demand
  enabled: true"

echo ""
echo "[threat-intel] profile patch: $PROFILE_PATCH"

if [ -f "$PROFILE_PATCH" ]; then
  if grep -Eq '^[[:space:]]+threat-intel:' "$PROFILE_PATCH"; then
    echo "[threat-intel] a 'threat-intel' server is already configured — leaving it untouched."
  elif [ "$DRY_RUN" -eq 1 ]; then
    echo "[threat-intel] dry-run: would insert under mcp-manager servers:"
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
    echo "[threat-intel] inserted into $PROFILE_PATCH (backup: $PROFILE_PATCH.bak)"
  else
    echo "[threat-intel] no 'servers:' anchor found in $PROFILE_PATCH. Add this under mcp-manager:"
    printf '%s\n' "$BLOCK" | sed 's/^/        /'
  fi
else
  echo "[threat-intel] profile patch not found yet. Install as a DSH bundle with:"
  echo "  dsh plugin --profile $PROFILE add '$PLUGIN_DIR'"
  echo ""
  echo "Or add this under mcp-manager -> config -> servers in $PROFILE_PATCH:"
  printf '%s\n' "$BLOCK" | sed 's/^/        /'
fi

SKILL_SRC="$PLUGIN_DIR/skills/threat-intel/SKILL.md"
SKILL_DST_DIR="$DSH_ROOT/skills/threat-intel"
if [ -f "$SKILL_SRC" ]; then
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[threat-intel] dry-run: would install skill to $SKILL_DST_DIR/SKILL.md"
  else
    mkdir -p "$SKILL_DST_DIR"
    cp "$SKILL_SRC" "$SKILL_DST_DIR/SKILL.md"
    echo "[threat-intel] installed skill -> $SKILL_DST_DIR/SKILL.md"
  fi
fi

echo ""
echo "Done. Restart DeepSeek Harness and run /threat-intel or ask:"
echo "  \"Look up CVE-2021-44228, check CISA KEV + EPSS, and enrich 1.1.1.1.\""
