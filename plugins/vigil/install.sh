#!/usr/bin/env bash
# Install and build the full Vigil AI SOC plugin for DeepSeek Harness (Linux / macOS / WSL).
#
# Usage:
#   ./install.sh                         # build Vigil venv + console + register desktop profile
#   ./install.sh --profile web           # target web profile
#   ./install.sh --dry-run               # show profile patch without modifying files
#   ./install.sh --skip-build            # skip Python venv and web console builds
#   ./install.sh --skip-web-build        # skip React console build (MCP-only fast setup)
set -euo pipefail

PLUGIN_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_DIR="${VIGIL_APP_DIR:-$PLUGIN_DIR/app}"
LAUNCHER="$PLUGIN_DIR/vigil_mcp.mjs"
PROFILE="desktop"
PORT="${VIGIL_PORT:-6987}"
API_BASE="${VIGIL_API_BASE:-}"
DRY_RUN=0
SKIP_BUILD=0
SKIP_WEB_BUILD=0

while [ $# -gt 0 ]; do
  case "$1" in
    --profile) PROFILE="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --api-base) API_BASE="$2"; shift 2 ;;
    --app-dir) APP_DIR="$2"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    --skip-build) SKIP_BUILD=1; shift ;;
    --skip-web-build) SKIP_WEB_BUILD=1; shift ;;
    -h|--help)
      sed -n '2,11p' "$0"
      exit 0
      ;;
    *) echo "Unknown argument: $1" >&2; exit 1 ;;
  esac
done

echo "[vigil] plugin dir: $PLUGIN_DIR"
echo "[vigil] app dir:    $APP_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: node is required. Install Node.js 22+ and retry." >&2
  exit 1
fi
if ! command -v python3 >/dev/null 2>&1; then
  echo "Error: python3 (3.11+) is required to run Vigil AI SOC." >&2
  exit 1
fi

NODE_BIN="$(command -v node)"
PYTHON_SYS="$(command -v python3)"
echo "[vigil] node:       $NODE_BIN ($("$NODE_BIN" -v))"
echo "[vigil] python3:    $PYTHON_SYS ($("$PYTHON_SYS" --version))"

if [ ! -f "$APP_DIR/tools/mcp/vigil.py" ]; then
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[vigil] dry-run: would initialize https://github.com/wearecyberrock/vigil.git into $APP_DIR"
  else
    REPO_ROOT="$(git -C "$PLUGIN_DIR" rev-parse --show-toplevel 2>/dev/null || true)"
    if [ -n "$REPO_ROOT" ] && [ "$APP_DIR" = "$PLUGIN_DIR/app" ]; then
      echo "[vigil] initializing git submodule plugins/vigil/app..."
      git -C "$REPO_ROOT" submodule update --init --recursive plugins/vigil/app
    else
      echo "[vigil] cloning https://github.com/wearecyberrock/vigil.git..."
      git clone --depth 1 https://github.com/wearecyberrock/vigil.git "$APP_DIR"
    fi
  fi
fi

if [ "$SKIP_BUILD" -eq 0 ]; then
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[vigil] dry-run: would create $APP_DIR/.venv and install requirements.txt"
    if [ "$SKIP_WEB_BUILD" -eq 0 ]; then
      echo "[vigil] dry-run: would build Vigil React SOC Console in $APP_DIR/clients/web"
    fi
  else
    echo "[vigil] installing Full Vigil AI SOC Python environment ($APP_DIR/.venv)..."
    (
      cd "$APP_DIR"
      if [ ! -d ".venv" ]; then
        "$PYTHON_SYS" -m venv .venv
      fi
      .venv/bin/pip install --upgrade pip -q
      .venv/bin/pip install -r requirements.txt
    )
    if [ "$SKIP_WEB_BUILD" -eq 0 ] && [ -f "$APP_DIR/clients/web/package.json" ]; then
      if command -v npm >/dev/null 2>&1; then
        echo "[vigil] building Full Vigil React SOC Console (VITE_DEV_MODE=true)..."
        (
          cd "$APP_DIR/clients/web"
          npm install --no-audit --no-fund
          VITE_DEV_MODE=true npm run build
        )
      else
        echo "[vigil] note: npm not found — skipping React web console build (MCP tools still work)."
      fi
    fi
  fi
fi

# Advisory check for local PostgreSQL & Redis (zero-root auto-start uses pg_ctl/initdb/psql)
PG_CTL_BIN="$(command -v pg_ctl 2>/dev/null || true)"
if [ -z "$PG_CTL_BIN" ]; then
  for candidate in /usr/lib/postgresql/*/bin/pg_ctl /opt/homebrew/opt/postgresql*/bin/pg_ctl /usr/local/opt/postgresql*/bin/pg_ctl /Library/PostgreSQL/*/bin/pg_ctl; do
    if [ -x "$candidate" ]; then
      PG_CTL_BIN="$candidate"
      break
    fi
  done
fi
if [ -n "$PG_CTL_BIN" ]; then
  echo "[vigil] postgresql: detected ($PG_CTL_BIN — launcher can auto-start zero-root cluster on 127.0.0.1:15432)"
else
  echo "[vigil] note: PostgreSQL binaries (pg_ctl) not found locally."
  echo "        Install PostgreSQL (apt install postgresql / brew install postgresql@16) or point"
  echo "        POSTGRES_HOST / POSTGRES_PORT / POSTGRESQL_CONNECTION_STRING at your database."
fi

if command -v redis-server >/dev/null 2>&1; then
  echo "[vigil] redis:      detected (optional; speeds up web console startup)"
else
  echo "[vigil] redis:      not installed (optional; Vigil runs with in-memory fallback)"
fi

DSH_ROOT="${DSH_HOME:-$HOME/.dsh}"
PROFILE_PATCH="$DSH_ROOT/profiles/$PROFILE/cordis.patch.yml"

ENV_LINES="    VIGIL_APP_DIR: '$APP_DIR'
    VIGIL_PORT: '$PORT'
    VIGIL_AUTO_START: '1'
    VIGIL_AUTO_START_WEB: '1'
    DEV_MODE: 'true'"
if [ -n "$API_BASE" ]; then
  ENV_LINES="$ENV_LINES
    VIGIL_API_BASE: '$API_BASE'"
fi

BLOCK="vigil:
  transport: stdio
  command: '$NODE_BIN'
  args:
    - '$LAUNCHER'
  env:
$ENV_LINES
  startupTimeoutMs: 90000
  toolLoading: on-demand
  enabled: true"

echo ""
echo "[vigil] profile patch: $PROFILE_PATCH"

if [ -f "$PROFILE_PATCH" ]; then
  if grep -Eq '^[[:space:]]+vigil:' "$PROFILE_PATCH"; then
    echo "[vigil] a 'vigil' server is already configured — leaving it untouched."
  elif [ "$DRY_RUN" -eq 1 ]; then
    echo "[vigil] dry-run: would insert under mcp-manager servers:"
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
    echo "[vigil] inserted into $PROFILE_PATCH (backup: $PROFILE_PATCH.bak)"
  else
    echo "[vigil] no 'servers:' anchor found in $PROFILE_PATCH. Add this under mcp-manager:"
    printf '%s\n' "$BLOCK" | sed 's/^/        /'
  fi
else
  echo "[vigil] profile patch not found yet. Install as a DSH bundle with:"
  echo "  dsh plugin --profile $PROFILE add '$PLUGIN_DIR'"
  echo ""
  echo "Or add this under mcp-manager -> config -> servers in $PROFILE_PATCH:"
  printf '%s\n' "$BLOCK" | sed 's/^/        /'
fi

SKILL_SRC="$PLUGIN_DIR/skills/vigil/SKILL.md"
SKILL_DST_DIR="$DSH_ROOT/skills/vigil"
if [ -f "$SKILL_SRC" ]; then
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[vigil] dry-run: would install skill to $SKILL_DST_DIR/SKILL.md"
  else
    mkdir -p "$SKILL_DST_DIR"
    cp "$SKILL_SRC" "$SKILL_DST_DIR/SKILL.md"
    echo "[vigil] installed skill -> $SKILL_DST_DIR/SKILL.md"
  fi
fi

echo ""
echo "Done. Restart DeepSeek Harness and run /vigil or ask:"
echo "  \"Triage open Vigil security findings, check the ATT&CK technique rollup, and open a case for anything high severity.\""
