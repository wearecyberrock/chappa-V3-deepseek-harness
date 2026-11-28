# Install the zero-dependency Threat Intelligence plugin for DeepSeek Harness on Windows.
#
#   .\install.ps1                    # register in desktop profile + install /threat-intel skill
#   .\install.ps1 -Profile web       # target web profile
#   .\install.ps1 -DryRun            # preview profile edit without writing
param(
  [string]$Profile = "desktop",
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$launcher = Join-Path $root "threat_intel_mcp.mjs"

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  throw "Node.js 22+ is required on PATH to run Threat Intelligence."
}
$nodeExe = $nodeCmd.Source
Write-Host "[threat-intel] node:  $nodeExe"
Write-Host "[threat-intel] build: none needed (zero-dependency Node.js 22 ESM)"

$dshHome = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $HOME ".dsh" }
$profilePatch = Join-Path $dshHome "profiles/$Profile/cordis.patch.yml"

$nodeYaml = $nodeExe.Replace("'", "''")
$launcherYaml = $launcher.Replace("'", "''")
$block = @"
threat-intel:
  transport: stdio
  command: '$nodeYaml'
  args:
    - '$launcherYaml'
  env:
    THREAT_INTEL_CACHE_TTL_MS: '900000'
    THREAT_INTEL_TIMEOUT_MS: '10000'
  startupTimeoutMs: 30000
  toolLoading: on-demand
  enabled: true
"@
$blockLines = $block -split "`r?`n"

Write-Host ""
Write-Host "[threat-intel] profile patch: $profilePatch"
if (Test-Path $profilePatch) {
  if ((Get-Content $profilePatch -Raw) -match '(?m)^\s+threat-intel:') {
    Write-Host "[threat-intel] a 'threat-intel' server is already configured — leaving it untouched."
  } elseif ($DryRun) {
    Write-Host "[threat-intel] dry-run, would insert:"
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
      Write-Host "[threat-intel] inserted into the profile (backup: cordis.patch.yml.bak)"
    } else {
      Write-Host "[threat-intel] no 'servers:' anchor found. Paste this under mcp-manager:"
      $blockLines | ForEach-Object { Write-Host "        $_" }
    }
  }
} else {
  Write-Host "[threat-intel] profile patch not found. Install as a DSH bundle with:"
  Write-Host "  dsh plugin --profile $Profile add `"$root`""
  Write-Host ""
  Write-Host "Or paste this under mcp-manager -> config -> servers:"
  $blockLines | ForEach-Object { Write-Host "        $_" }
}

$skillSrc = Join-Path $root "skills/threat-intel/SKILL.md"
$skillDstDir = Join-Path $dshHome "skills/threat-intel"
if (Test-Path $skillSrc) {
  if ($DryRun) {
    Write-Host "[threat-intel] dry-run: would install skill to $(Join-Path $skillDstDir 'SKILL.md')"
  } else {
    New-Item -ItemType Directory -Path $skillDstDir -Force | Out-Null
    Copy-Item $skillSrc (Join-Path $skillDstDir "SKILL.md") -Force
    Write-Host "[threat-intel] installed skill -> $(Join-Path $skillDstDir 'SKILL.md')"
  }
}

Write-Host ""
Write-Host "Next: restart DeepSeek Harness and run /threat-intel or ask:"
Write-Host "  Look up CVE-2021-44228, check CISA KEV + EPSS, and enrich 1.1.1.1."
