# Spawn (or reuse) a throwaway Chrome instance with CDP open.
#
# Usage: powershell -File launch-chrome.ps1 [-Name <name>] [-Port <port>]
#
# Dedup rules:
#   not running                        -> spawn, write .ck-meta.json
#   running on the requested port      -> reuse, print port + dir, no spawn
#   running on a DIFFERENT port        -> error, exit non-zero
#   dead pid in .ck-meta.json          -> treat as not running
param(
  [string]$Name = "",
  [string]$Port = ""
)

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$CdpPort = if ($Port -ne "") { $Port } else { "9222" }

$ProfileDir = & "$ScriptDir\resolve-profile-dir.ps1" -Name $Name -Port $Port
if ($LASTEXITCODE) {
  exit $LASTEXITCODE
}

New-Item -ItemType Directory -Force -Path $ProfileDir | Out-Null
$MetaFile = Join-Path $ProfileDir ".ck-meta.json"

function Test-CdpAlive([string]$p) {
  try {
    $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$p/json/version" -UseBasicParsing -TimeoutSec 2
    return $resp.StatusCode -eq 200
  } catch {
    return $false
  }
}

if (Test-Path $MetaFile) {
  $meta = Get-Content $MetaFile -Raw | ConvertFrom-Json
  $metaPort = $meta.port
  if ($metaPort -and (Test-CdpAlive $metaPort)) {
    if ("$metaPort" -eq "$CdpPort") {
      Write-Output "launch-chrome: reusing running profile on port $metaPort"
      Write-Output "$CdpPort"
      Write-Output "$ProfileDir"
      exit 0
    } else {
      [Console]::Error.WriteLine("launch-chrome: profile is already running on port $metaPort, cannot open it on $CdpPort")
      exit 1
    }
  }
}

function Find-Chrome {
  if ($env:CK_CHROME_PATH) { return $env:CK_CHROME_PATH }
  $candidates = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
  )
  foreach ($c in $candidates) {
    if ($c -and (Test-Path $c)) { return $c }
  }
  return $null
}

$ChromePath = Find-Chrome
if (-not $ChromePath) {
  [Console]::Error.WriteLine("launch-chrome: Chrome executable not found. Install Google Chrome, or set CK_CHROME_PATH to its binary.")
  exit 1
}

$ChromeArgs = @(
  "--remote-debugging-port=$CdpPort",
  "--user-data-dir=$ProfileDir",
  "--disable-blink-features=AutomationControlled",
  "--disable-features=AutomationControlled",
  "--no-first-run",
  "--no-default-browser-check",
  "--window-size=1440,900"
)

$QuotedChromeArgs = $ChromeArgs | ForEach-Object { if ($_ -match '\s') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ } }
$proc = Start-Process -FilePath $ChromePath -ArgumentList ($QuotedChromeArgs -join ' ') -PassThru

$tries = 0
while (-not (Test-CdpAlive $CdpPort) -and $tries -lt 20) {
  Start-Sleep -Milliseconds 500
  $tries++
}

if (-not (Test-CdpAlive $CdpPort)) {
  [Console]::Error.WriteLine("launch-chrome: Chrome did not open CDP on port $CdpPort in time")
  exit 1
}

$CreatedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$DerivedName = Split-Path -Leaf $ProfileDir
$MetaObj = [ordered]@{
  name      = $DerivedName
  port      = [int]$CdpPort
  pid       = $proc.Id
  createdAt = $CreatedAt
}
$MetaObj | ConvertTo-Json -Compress | Set-Content -Path $MetaFile -Encoding utf8

Write-Output "$CdpPort"
Write-Output "$ProfileDir"
