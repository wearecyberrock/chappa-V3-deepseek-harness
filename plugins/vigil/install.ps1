# Install and build the full Vigil AI SOC plugin for DeepSeek Harness on Windows.
#
#   .\install.ps1                    # build Vigil venv + web console + register desktop profile
#   .\install.ps1 -Profile web       # target web profile
#   .\install.ps1 -DryRun            # preview profile edit without writing
#   .\install.ps1 -SkipBuild         # skip Python venv and web console builds
#   .\install.ps1 -SkipWebBuild      # skip React console build (MCP-only fast setup)
param(
  [string]$Profile = "desktop",
  [int]$Port = 6987,
  [string]$ApiBase = "",
  [string]$AppDir = "",
  [switch]$DryRun,
  [switch]$SkipBuild,
  [switch]$SkipWebBuild
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$launcher = Join-Path $root "vigil_mcp.mjs"
if (-not $AppDir) {
  $AppDir = if ($env:VIGIL_APP_DIR) { $env:VIGIL_APP_DIR } else { Join-Path $root "app" }
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  throw "Node.js 22+ is required on PATH to run Vigil AI SOC."
}
$pythonCmd = Get-Command python -ErrorAction SilentlyContinue
if (-not $pythonCmd) {
  $pythonCmd = Get-Command py -ErrorAction SilentlyContinue
}
if (-not $pythonCmd) {
  throw "Python 3.11+ is required on PATH to run Vigil AI SOC."
}

$nodeExe = $nodeCmd.Source
$pythonExe = $pythonCmd.Source
Write-Host "[vigil] node:    $nodeExe"
Write-Host "[vigil] python:  $pythonExe"
Write-Host "[vigil] app dir: $AppDir"

if (-not (Test-Path (Join-Path $AppDir "tools/mcp/vigil.py"))) {
  if ($DryRun) {
    Write-Host "[vigil] dry-run: would initialize https://github.com/wearecyberrock/vigil.git into $AppDir"
  } else {
    $repoRoot = (& git -C $root rev-parse --show-toplevel 2>$null)
    if ($LASTEXITCODE -eq 0 -and $repoRoot -and ($AppDir -eq (Join-Path $root "app"))) {
      Write-Host "[vigil] initializing git submodule plugins/vigil/app..."
      & git -C $repoRoot submodule update --init --recursive plugins/vigil/app
    } else {
      Write-Host "[vigil] cloning https://github.com/wearecyberrock/vigil.git..."
      & git clone --depth 1 https://github.com/wearecyberrock/vigil.git $AppDir
    }
  }
}

if (-not $SkipBuild) {
  if ($DryRun) {
    Write-Host "[vigil] dry-run: would create $AppDir\.venv and install requirements.txt"
    if (-not $SkipWebBuild) {
      Write-Host "[vigil] dry-run: would build Vigil React SOC Console in $AppDir\clients\web"
    }
  } else {
    Push-Location $AppDir
    try {
      Write-Host "[vigil] installing Full Vigil AI SOC Python environment (.venv)..."
      if (-not (Test-Path ".venv")) {
        & $pythonExe -m venv .venv
      }
      $venvPip = Join-Path $AppDir ".venv/Scripts/pip.exe"
      & $venvPip install --upgrade pip -q
      & $venvPip install -r requirements.txt
    } finally {
      Pop-Location
    }

    $webDir = Join-Path $AppDir "clients/web"
    if ((-not $SkipWebBuild) -and (Test-Path (Join-Path $webDir "package.json"))) {
      $npmCmd = Get-Command npm -ErrorAction SilentlyContinue
      if ($npmCmd) {
        Push-Location $webDir
        try {
          Write-Host "[vigil] building Full Vigil React SOC Console (VITE_DEV_MODE=true)..."
          & npm install --no-audit --no-fund
          $env:VITE_DEV_MODE = "true"
          & npm run build
        } finally {
          Pop-Location
        }
      } else {
        Write-Host "[vigil] note: npm not found — skipping React web console build (MCP tools still work)."
      }
    }
  }
}

$dshHome = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $HOME ".dsh" }
$profilePatch = Join-Path $dshHome "profiles/$Profile/cordis.patch.yml"

$nodeYaml = $nodeExe.Replace("'", "''")
$launcherYaml = $launcher.Replace("'", "''")
$appYaml = $AppDir.Replace("'", "''")
$envBlock = @"
    VIGIL_APP_DIR: '$appYaml'
    VIGIL_PORT: '$Port'
    VIGIL_AUTO_START: '1'
    VIGIL_AUTO_START_WEB: '1'
    DEV_MODE: 'true'
"@
if ($ApiBase) {
  $apiYaml = $ApiBase.Replace("'", "''")
  $envBlock += "`n    VIGIL_API_BASE: '$apiYaml'"
}

$block = @"
vigil:
  transport: stdio
  command: '$nodeYaml'
  args:
    - '$launcherYaml'
  env:
$envBlock
  startupTimeoutMs: 90000
  toolLoading: on-demand
  enabled: true
"@

$blockLines = $block -split "`r?`n"

Write-Host ""
Write-Host "[vigil] profile patch: $profilePatch"
if (Test-Path $profilePatch) {
  if ((Get-Content $profilePatch -Raw) -match '(?m)^\s+vigil:') {
    Write-Host "[vigil] a 'vigil' server is already configured — leaving it untouched."
  } elseif ($DryRun) {
    Write-Host "[vigil] dry-run, would insert:"
    $blockLines | ForEach-Object { Write-Host "        $_" }
  } else {
    $lines = Get-Content $profilePatch
    $anchor = -1
    for ($i = 0; $i -lt $lines.Count; $i++) {
      if ($lines[$i] -match '^\s+servers:\s*$') { $anchor = $i; break }
    }
    if ($anchor -ge 0) {
      $baseIndent = ([regex]::Match($lines[$anchor], '^(\s*)').Groups[1].Value) + "  "
      $indented = $blockLines | ForEach-Object { "$baseIndent$_" }
      $updated = @($lines[0..$anchor]) + $indented + @($lines[($anchor + 1)..($lines.Count - 1)])
      Copy-Item $profilePatch "$profilePatch.bak" -Force
      $updated | Set-Content $profilePatch
      Write-Host "[vigil] inserted into the profile (backup: cordis.patch.yml.bak)"
    } else {
      Write-Host "[vigil] no 'servers:' anchor found. Paste this under mcp-manager:"
      $blockLines | ForEach-Object { Write-Host "        $_" }
    }
  }
} else {
  Write-Host "[vigil] profile patch not found. Install as a DSH bundle with:"
  Write-Host "  dsh plugin --profile $Profile add `"$root`""
  Write-Host ""
  Write-Host "Or paste this under mcp-manager -> config -> servers:"
  $blockLines | ForEach-Object { Write-Host "        $_" }
}

$skillSrc = Join-Path $root "skills/vigil/SKILL.md"
$skillDstDir = Join-Path $dshHome "skills/vigil"
if (Test-Path $skillSrc) {
  if ($DryRun) {
    Write-Host "[vigil] dry-run: would install skill to $(Join-Path $skillDstDir 'SKILL.md')"
  } else {
    New-Item -ItemType Directory -Path $skillDstDir -Force | Out-Null
    Copy-Item $skillSrc (Join-Path $skillDstDir "SKILL.md") -Force
    Write-Host "[vigil] installed skill -> $(Join-Path $skillDstDir 'SKILL.md')"
  }
}

Write-Host ""
Write-Host "Next: ensure PostgreSQL is available locally (or set POSTGRES_HOST/POSTGRES_PORT), restart DeepSeek Harness, and run /vigil or ask:"
Write-Host "  Triage open Vigil security findings, check the ATT&CK technique rollup, and open a case for anything high severity."
