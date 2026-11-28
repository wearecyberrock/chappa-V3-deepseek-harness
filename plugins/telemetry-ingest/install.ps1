# Install the zero-dependency Telemetry Ingestion plugin for DeepSeek Harness on Windows.
#
#   .\install.ps1                    # register in desktop profile + install /telemetry-ingest skill
#   .\install.ps1 -Profile web       # target web profile
#   .\install.ps1 -VigilUrl URL      # pin explicit Vigil HTTP URL
#   .\install.ps1 -DryRun            # preview profile edit without writing
param(
  [string]$Profile = "desktop",
  [string]$VigilUrl = "",
  [string]$BridgeUrl = "http://127.0.0.1:6988",
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$launcher = Join-Path $root "telemetry_mcp.mjs"

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  throw "Node.js 22+ is required on PATH to run Telemetry Ingestion."
}
$nodeExe = $nodeCmd.Source
Write-Host "[telemetry-ingest] node:  $nodeExe"
Write-Host "[telemetry-ingest] build: none needed (zero-dependency Node.js 22 ESM)"

$dshHome = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $HOME ".dsh" }
$profilePatch = Join-Path $dshHome "profiles/$Profile/cordis.patch.yml"

$nodeYaml = $nodeExe.Replace("'", "''")
$launcherYaml = $launcher.Replace("'", "''")
$bridgeYaml = $BridgeUrl.Replace("'", "''")
$envBlock = "    TELEMETRY_BRIDGE_URL: '$bridgeYaml'"
if ($VigilUrl) {
  $vigilYaml = $VigilUrl.Replace("'", "''")
  $envBlock += "`n    VIGIL_API_BASE: '$vigilYaml'"
}

$block = @"
telemetry-ingest:
  transport: stdio
  command: '$nodeYaml'
  args:
    - '$launcherYaml'
  env:
$envBlock
  startupTimeoutMs: 30000
  toolLoading: on-demand
  enabled: true
"@
$blockLines = $block -split "`r?`n"

Write-Host ""
Write-Host "[telemetry-ingest] profile patch: $profilePatch"
if (Test-Path $profilePatch) {
  if ((Get-Content $profilePatch -Raw) -match '(?m)^\s+telemetry-ingest:') {
    Write-Host "[telemetry-ingest] a 'telemetry-ingest' server is already configured — leaving it untouched."
  } elseif ($DryRun) {
    Write-Host "[telemetry-ingest] dry-run, would insert:"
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
      Write-Host "[telemetry-ingest] inserted into the profile (backup: cordis.patch.yml.bak)"
    } else {
      Write-Host "[telemetry-ingest] no 'servers:' anchor found. Paste this under mcp-manager:"
      $blockLines | ForEach-Object { Write-Host "        $_" }
    }
  }
} else {
  Write-Host "[telemetry-ingest] profile patch not found. Install as a DSH bundle with:"
  Write-Host "  dsh plugin --profile $Profile add `"$root`""
  Write-Host ""
  Write-Host "Or paste this under mcp-manager -> config -> servers:"
  $blockLines | ForEach-Object { Write-Host "        $_" }
}

$skillSrc = Join-Path $root "skills/telemetry-ingest/SKILL.md"
$skillDstDir = Join-Path $dshHome "skills/telemetry-ingest"
if (Test-Path $skillSrc) {
  if ($DryRun) {
    Write-Host "[telemetry-ingest] dry-run: would install skill to $(Join-Path $skillDstDir 'SKILL.md')"
  } else {
    New-Item -ItemType Directory -Path $skillDstDir -Force | Out-Null
    Copy-Item $skillSrc (Join-Path $skillDstDir "SKILL.md") -Force
    Write-Host "[telemetry-ingest] installed skill -> $(Join-Path $skillDstDir 'SKILL.md')"
  }
}

Write-Host ""
Write-Host "Optional live SIEM webhook bridge:"
Write-Host "  node `"$(Join-Path $root 'webhook_bridge.mjs')`" --port 6988 --syslog-udp-port 5514"
