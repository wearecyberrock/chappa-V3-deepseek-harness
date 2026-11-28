<#
.SYNOPSIS
  Install @chappa/core (Chappa V2 HUD, 3D Hacker Mask, Fish Audio + Voice Studio) for DeepSeek Harness on Windows.
.EXAMPLE
  .\install.ps1
  .\install.ps1 -Profile web -DryRun
#>
param(
  [string]$Profile = 'desktop',
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$PluginDir = Split-Path -Parent $MyInvocation.MyCommand.Path

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw 'node is required. Install Node.js 22+ and retry.'
}

Write-Host "[chappa-core] plugin dir: $PluginDir"
Write-Host "[chappa-core] node:       $(node -v)"

$DshRoot = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $HOME '.dsh' }
$SkillSrc = Join-Path $PluginDir 'skills\chappa-core\SKILL.md'
$SkillDstDir = Join-Path $DshRoot 'skills\chappa-core'

if (Get-Command dsh -ErrorAction SilentlyContinue) {
  if ($DryRun) {
    Write-Host "[chappa-core] dry-run: would run: dsh plugin --profile $Profile add `"$PluginDir`""
  } else {
    & dsh plugin --profile $Profile add $PluginDir
  }
} else {
  Write-Host "[chappa-core] 'dsh' CLI not on PATH — install the bundle once 'dsh' is available with:"
  Write-Host "  dsh plugin --profile $Profile add `"$PluginDir`""
}

if (Test-Path $SkillSrc) {
  if ($DryRun) {
    Write-Host "[chappa-core] dry-run: would install skill to $SkillDstDir\SKILL.md"
  } else {
    New-Item -ItemType Directory -Force -Path $SkillDstDir | Out-Null
    Copy-Item -Force $SkillSrc (Join-Path $SkillDstDir 'SKILL.md')
    Write-Host "[chappa-core] installed skill -> $SkillDstDir\SKILL.md"
  }
}

Write-Host ""
Write-Host "Done. Restart DeepSeek Harness (or preview standalone with: node `"$PluginDir\server.mjs`")."
Write-Host "Open Voice Studio with Alt+V to add your FISH_AUDIO_API_KEY and switch between Ultron & JARVIS."
