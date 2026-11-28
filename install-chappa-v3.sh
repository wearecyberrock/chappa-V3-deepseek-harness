#!/usr/bin/env bash
# Unified 1-Command Installer for Chappa V3 on Ubuntu / Linux / WSL / macOS.
#
# Initializes real upstream submodules (Full God's Eye View 3D Cesium + Full Vigil AI SOC),
# builds both upstream apps + DeepSeek Harness, and installs all 6 Chappa V3 plugins & skills.
#
# Usage:
#   ./install-chappa-v3.sh                 # full build + install into web & desktop profiles
#   ./install-chappa-v3.sh --skip-dsh      # skip root pnpm build (only build/install Chappa plugins)
#   ./install-chappa-v3.sh --dry-run       # preview steps without modifying files
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")" && pwd)"
SKIP_DSH=0
DRY_RUN=0

while [ $# -gt 0 ]; do
  case "$1" in
    --skip-dsh) SKIP_DSH=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

echo "================================================================"
echo "  CHAPPA V3 — Full DeepSeek Harness + God's Eye + Vigil Setup"
echo "================================================================"
echo "[chappa-v3] repo: $REPO_ROOT"

for cmd in node npm python3 git; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: '$cmd' is required. Please install it first." >&2
    exit 1
  fi
done

echo "[chappa-v3] node:    $(node -v)"
echo "[chappa-v3] python3: $(python3 --version)"

if [ "$DRY_RUN" -eq 1 ]; then
  echo "[chappa-v3] dry-run: would init submodules plugins/gods-eye-view/app & plugins/vigil/app"
  echo "[chappa-v3] dry-run: would build God's Eye View 3D Cesium + Vigil AI SOC + DeepSeek Harness"
  echo "[chappa-v3] dry-run: would install all 6 Chappa V3 plugins & skills into ${DSH_HOME:-$HOME/.dsh}"
  exit 0
fi

# 1. Initialize real upstream submodules
echo "[chappa-v3] 1/5 Initializing real God's Eye View & Vigil AI SOC submodules..."
git -C "$REPO_ROOT" submodule update --init --recursive plugins/gods-eye-view/app plugins/vigil/app

# 2. Build Full God's Eye View (Cesium 3D globe + MCP panel)
echo "[chappa-v3] 2/5 Building Full God's Eye View (Cesium 3D)..."
(
  cd "$REPO_ROOT/plugins/gods-eye-view/app"
  npm install --no-audit --no-fund
  npm run build
  npm run build:panel
)

# 3. Build Full Vigil AI SOC (Python venv + React SOC Console)
echo "[chappa-v3] 3/5 Building Full Vigil AI SOC (FastAPI + React Console)..."
(
  cd "$REPO_ROOT/plugins/vigil/app"
  if [ ! -d ".venv" ]; then
    python3 -m venv .venv
  fi
  .venv/bin/pip install --upgrade pip -q
  .venv/bin/pip install -r requirements.txt -q
  if [ -f "clients/web/package.json" ]; then
    cd clients/web
    npm install --no-audit --no-fund
    VITE_DEV_MODE=true npm run build
  fi
)

# 4. Build DeepSeek Harness (optional skip)
if [ "$SKIP_DSH" -eq 0 ] && command -v pnpm >/dev/null 2>&1; then
  echo "[chappa-v3] 4/5 Building Full DeepSeek Harness runtime (pnpm install && pnpm run build:artifacts)..."
  (
    cd "$REPO_ROOT"
    pnpm install
    pnpm run build:artifacts
  )
else
  echo "[chappa-v3] 4/5 Skipping DeepSeek Harness monorepo build (install pnpm 11+ or omit --skip-dsh to build)."
fi

# 5. Install all 6 skills + plugin registrations
echo "[chappa-v3] 5/5 Installing Chappa V3 skills & plugin registrations..."
DSH_ROOT="${DSH_HOME:-$HOME/.dsh}"
mkdir -p "$DSH_ROOT/skills"
for pair in \
  "chappa-core:chappa-core" \
  "gods-eye-view:gods-eye-view" \
  "vigil:vigil" \
  "threat-intel:threat-intel" \
  "telemetry-ingest:telemetry-ingest" \
  "hackingtool:hackingtool"; do
  p="${pair%%:*}"
  s="${pair##*:}"
  src="$REPO_ROOT/plugins/$p/skills/$s/SKILL.md"
  if [ -f "$src" ]; then
    mkdir -p "$DSH_ROOT/skills/$s"
    cp "$src" "$DSH_ROOT/skills/$s/SKILL.md"
  fi
done

echo ""
echo "================================================================"
echo "  Chappa V3 Setup Complete!"
echo "================================================================"
echo "  Quick preview HUD + Real God's Eye + Vigil + Streaming Terminal:"
echo "    node $REPO_ROOT/plugins/chappa-core/server.mjs"
echo ""
echo "  Full DeepSeek Harness Web + Chappa V3:"
echo "    pnpm run dev:web"
echo "================================================================"
