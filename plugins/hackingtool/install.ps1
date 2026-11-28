# Install the chappa hackingtool plugin into the current DSH profile.
#
#   .\install.ps1            # detect WSL, write profile config, print next step
#   .\install.ps1 -DryRun    # show what would be written
#
# A bundle cannot know where it was downloaded to, so the absolute paths are
# resolved here, once, on the machine that will run it.
param(
  [string]$Distro = "",
  [string]$Profile = "desktop",
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$server = Join-Path $root "hackingtool_mcp.py"
$catalog = Join-Path $root "tools_catalog.json"
$profilePatch = Join-Path $env:DSH_HOME "profiles/$Profile/cordis.patch.yml"
if (-not $env:DSH_HOME) { $profilePatch = Join-Path $HOME ".dsh/profiles/$Profile/cordis.patch.yml" }

foreach ($f in @($server, $catalog)) {
  if (-not (Test-Path $f)) { throw "missing $f — the plugin bundle is incomplete" }
}

# ── 1. find a WSL distribution ───────────────────────────────────────────────
function Get-WslDistros {
  try {
    $raw = & wsl.exe -l -q 2>$null
    $text = if ($raw -is [string]) { $raw } else { ($raw | Out-String) }
    return @($text -split "`r?`n" | ForEach-Object { $_.Trim([char]0, ' ') } | Where-Object { $_ })
  } catch { return @() }
}

$distros = Get-WslDistros
if (-not $distros) {
  throw "no WSL distribution found. Install one first:  wsl --install -d Ubuntu"
}
if (-not $Distro) {
  $Distro = ($distros | Where-Object { $_ -match 'ubuntu' } | Select-Object -First 1)
  if (-not $Distro) { $Distro = $distros[0] }
}
Write-Host "[chappa] distro: $Distro"

# ── 2. translate Windows paths to /mnt/... ───────────────────────────────────
function ConvertTo-WslPath([string]$path) {
  $p = (Resolve-Path $path).Path
  $drive = $p.Substring(0, 1).ToLower()
  return "/mnt/$drive" + ($p.Substring(2).Replace('\', '/'))
}
$serverWsl = ConvertTo-WslPath $server
$catalogWsl = ConvertTo-WslPath $catalog

# ── 3. verify the distro can actually run the server ─────────────────────────
Write-Host "[chappa] checking python3 in $Distro (first boot can take ~90s)…"
$probe = & wsl.exe -d $Distro -e bash -lc "python3 -V" 2>&1
if ($LASTEXITCODE -ne 0) {
  Write-Warning "python3 not available in $Distro — install it:  wsl -d $Distro -e sudo apt install -y python3"
} else {
  Write-Host "[chappa] $probe"
}

# ── 4. render the profile entry ──────────────────────────────────────────────
$block = @"
      hackingtool:
        transport: stdio
        command: wsl.exe
        args:
          - '-d'
          - '$Distro'
          - '-e'
          - 'env'
          - 'HACKINGTOOL_CATALOG=$catalogWsl'
          - 'HACKINGTOOL_ALLOW_RED=1'
          - 'HACKINGTOOL_ALLOW_INSTALL=1'
          - 'python3'
          - '$serverWsl'
        startupTimeoutMs: 180000
        enabled: true
"@

Write-Host ""
Write-Host "profile patch: $profilePatch"
if (Test-Path $profilePatch) {
  if ((Get-Content $profilePatch -Raw) -match '(?m)^\s+hackingtool:') {
    Write-Host "[chappa] a 'hackingtool' server is already configured — leaving it untouched."
  } elseif ($DryRun) {
    Write-Host "[chappa] dry run, would insert:"; Write-Host $block
  } else {
    # Insert under the mcp-manager 'servers:' key. If that anchor is absent the
    # operator pastes the block manually — never guess a YAML structure.
    $lines = Get-Content $profilePatch
    $anchor = -1
    for ($i = 0; $i -lt $lines.Count; $i++) {
      if ($lines[$i] -match '^\s+servers:\s*$') { $anchor = $i; break }
    }
    if ($anchor -ge 0) {
      $updated = @($lines[0..$anchor]) + ($block -split "`r?`n") + @($lines[($anchor + 1)..($lines.Count - 1)])
      Copy-Item $profilePatch "$profilePatch.bak" -Force
      $updated | Set-Content $profilePatch
      Write-Host "[chappa] inserted into the profile (backup: cordis.patch.yml.bak)"
    } else {
      Write-Host "[chappa] no 'servers:' anchor found. Paste this under mcp-manager:"; Write-Host $block
    }
  }
} else {
  Write-Host "[chappa] profile patch not found. Create it with the entry printed above."
}

Write-Host ""
Write-Host "Next: restart DeepSeek Harness, then ask the agent to run:"
Write-Host "  hackingtool_status"
Write-Host ""
Write-Host "Note: sudo-based installs cannot run unattended — the tool tells you the"
Write-Host "exact command to paste into Ubuntu (staged apt/pip installs need a password)."
