<#
.SYNOPSIS
  Windows PowerShell launcher for Chappa V3 Portable USB / Thumbdrive Tools Vault.
.DESCRIPTION
  Auto-detects removable USB thumbdrives (or uses -Drive E), locates Node.js (including
  Chappa V3's bundled portable Node 24 if installed), and downloads all 315 HackingTools
  into <Drive>:\Chappa-Tools-Vault.
.EXAMPLE
  .\download-to-thumbdrive.ps1
  .\download-to-thumbdrive.ps1 -Drive E
  .\download-to-thumbdrive.ps1 -Drive E -DryRun
#>
param(
  [string]$Drive = "",
  [string]$Category = "",
  [string]$Team = "",
  [int]$Jobs = 4,
  [switch]$DryRun,
  [switch]$Update
)

$ErrorActionPreference = "Stop"

if (-not $Drive) {
  $usb = Get-Volume | Where-Object { $_.DriveType -eq 'Removable' -and $_.DriveLetter } | Select-Object -First 1
  if (-not $usb) {
    Write-Host "No removable USB thumbdrive detected. Plug in your thumbdrive or pass -Drive E" -ForegroundColor Red
    exit 1
  }
  $Drive = $usb.DriveLetter
  $freeGB = [math]::Round($usb.SizeRemaining / 1GB, 1)
  Write-Host "Detected removable USB drive: $($Drive):\ ($($usb.FileSystemLabel), $freeGB GB free)" -ForegroundColor Cyan
}

$Drive = $Drive.TrimEnd(':', '\', '/')
$Dest = "$($Drive):\Chappa-Tools-Vault"

# Prefer system node, fall back to Chappa V3 Desktop's bundled portable node.exe
$NodeExe = (Get-Command node -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1)
if (-not $NodeExe) {
  $bundled = Join-Path $env:LOCALAPPDATA "Programs\Chappa V3\resources\node\node.exe"
  if (Test-Path $bundled) { $NodeExe = $bundled }
}
if (-not $NodeExe) {
  Write-Host "Node.js not found. Install Chappa V3 Setup.exe or Node.js 20+ first." -ForegroundColor Red
  exit 1
}

$ScriptPath = Join-Path $PSScriptRoot "download-to-thumbdrive.mjs"
if (-not (Test-Path $ScriptPath)) {
  $ScriptPath = Join-Path $env:TEMP "chappa-download-to-thumbdrive.mjs"
  Invoke-WebRequest -Uri "https://raw.githubusercontent.com/wearecyberrock/chappa-V3-deepseek-harness/master/plugins/hackingtool/download-to-thumbdrive.mjs" -OutFile $ScriptPath
}

$ArgsList = @($ScriptPath, "--dest", $Dest, "--jobs", "$Jobs")
if ($Category) { $ArgsList += @("--category", $Category) }
if ($Team) { $ArgsList += @("--team", $Team) }
if ($DryRun) { $ArgsList += "--dry-run" }
if ($Update) { $ArgsList += "--update" }

Write-Host "Launching Chappa V3 USB Vault Downloader -> $Dest" -ForegroundColor Green
& $NodeExe @ArgsList
exit $LASTEXITCODE
