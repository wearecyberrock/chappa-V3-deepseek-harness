# Install and build the full God's Eye View plugin for DeepSeek Harness on Windows.
#
#   .\install.ps1                    # build app + register in desktop profile
#   .\install.ps1 -Profile web       # target web profile
#   .\install.ps1 -DryRun            # preview profile edit without writing
#   .\install.ps1 -SkipBuild         # skip npm install/build if already built
param(
  [string]$Profile = "desktop",
  [int]$Port = 4173,
  [string]$ApiBase = "",
  [string]$AppDir = "",
  [switch]$DryRun,
  [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$launcher = Join-Path $root "gods_eye_mcp.mjs"
if (-not $AppDir) {
  $AppDir = if ($env:GODSEYE_DIR) { $env:GODSEYE_DIR } else { Join-Path $root "app" }
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  throw "Node.js 22+ is required on PATH to run God's Eye View."
}
$nodeExe = $nodeCmd.Source
Write-Host "[gods-eye-view] node:    $nodeExe"
Write-Host "[gods-eye-view] app dir: $AppDir"

if (-not (Test-Path (Join-Path $AppDir "package.json"))) {
  if ($DryRun) {
    Write-Host "[gods-eye-view] dry-run: would initialize https://github.com/wearecyberrock/gods-eye-view.git into $AppDir"
  } else {
    $repoRoot = (& git -C $root rev-parse --show-toplevel 2>$null)
    if ($LASTEXITCODE -eq 0 -and $repoRoot -and ($AppDir -eq (Join-Path $root "app"))) {
      Write-Host "[gods-eye-view] initializing git submodule plugins/gods-eye-view/app..."
      & git -C $repoRoot submodule update --init --recursive plugins/gods-eye-view/app
    } else {
      Write-Host "[gods-eye-view] cloning https://github.com/wearecyberrock/gods-eye-view.git..."
      & git clone --depth 1 https://github.com/wearecyberrock/gods-eye-view.git $AppDir
    }
  }
}

if (-not $SkipBuild) {
  if ($DryRun) {
    Write-Host "[gods-eye-view] dry-run: would run npm install, npm run build, and npm run build:panel in $AppDir"
  } else {
    Push-Location $AppDir
    try {
      Write-Host "[gods-eye-view] installing dependencies & building full 3D Cesium globe + MCP panel..."
      & npm install --no-audit --no-fund
      if (Test-Path "node_modules/esbuild/install.js") {
        & node node_modules/esbuild/install.js 2>$null
      }
      & npm run build
      & npm run build:panel
    } finally {
      Pop-Location
    }
  }
}

$dshHome = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $HOME ".dsh" }
$profilePatch = Join-Path $dshHome "profiles/$Profile/cordis.patch.yml"

$nodeYaml = $nodeExe.Replace("'", "''")
$launcherYaml = $launcher.Replace("'", "''")
$appYaml = $AppDir.Replace("'", "''")
$envBlock = @"
          GODSEYE_DIR: '$appYaml'
          GODSEYE_PORT: '$Port'
          GODSEYE_AUTO_START: '1'
"@
if ($ApiBase) {
  $apiYaml = $ApiBase.Replace("'", "''")
  $envBlock += "`n          GODSEYE_API_BASE: '$apiYaml'"
}

$block = @"
      gods-eye-view:
        transport: stdio
        command: '$nodeYaml'
        args:
          - '$launcherYaml'
        env:
$envBlock
        startupTimeoutMs: 60000
        toolLoading: on-demand
        enabled: true
"@

Write-Host ""
Write-Host "[gods-eye-view] profile patch: $profilePatch"
if (Test-Path $profilePatch) {
  if ((Get-Content $profilePatch -Raw) -match '(?m)^\s+gods-eye-view:') {
    Write-Host "[gods-eye-view] a 'gods-eye-view' server is already configured — leaving it untouched."
  } elseif ($DryRun) {
    Write-Host "[gods-eye-view] dry-run, would insert:"
    Write-Host $block
  } else {
    $lines = Get-Content $profilePatch
    $anchor = -1
    for ($i = 0; $i -lt $lines.Count; $i++) {
      if ($lines[$i] -match '^\s+servers:\s*$') { $anchor = $i; break }
    }
    if ($anchor -ge 0) {
      $updated = @($lines[0..$anchor]) + ($block -split "`r?`n") + @($lines[($anchor + 1)..($lines.Count - 1)])
      Copy-Item $profilePatch "$profilePatch.bak" -Force
      $updated | Set-Content $profilePatch
      Write-Host "[gods-eye-view] inserted into the profile (backup: cordis.patch.yml.bak)"
    } else {
      Write-Host "[gods-eye-view] no 'servers:' anchor found. Paste this under mcp-manager:"
      Write-Host $block
    }
  }
} else {
  Write-Host "[gods-eye-view] profile patch not found. Install as a DSH bundle with:"
  Write-Host "  dsh plugin --profile $Profile add `"$root`""
  Write-Host ""
  Write-Host "Or paste this under mcp-manager -> config -> servers:"
  Write-Host $block
}

$skillSrc = Join-Path $root "skills/gods-eye-view/SKILL.md"
$skillDstDir = Join-Path $dshHome "skills/gods-eye-view"
if (Test-Path $skillSrc) {
  if ($DryRun) {
    Write-Host "[gods-eye-view] dry-run: would install skill to $(Join-Path $skillDstDir 'SKILL.md')"
  } else {
    New-Item -ItemType Directory -Path $skillDstDir -Force | Out-Null
    Copy-Item $skillSrc (Join-Path $skillDstDir "SKILL.md") -Force
    Write-Host "[gods-eye-view] installed skill -> $(Join-Path $skillDstDir 'SKILL.md')"
  }
}

Write-Host ""
Write-Host "Next: restart DeepSeek Harness and run /gods-eye-view or ask:"
Write-Host "  Show San Diego in God's Eye View with military flights and nearby ships."
