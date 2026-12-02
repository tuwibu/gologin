# Wrapper for the agent-browser CLI that calls the win32-x64 binary DIRECTLY
# (never the npm .cmd/.js shim) with stdout/stderr redirected, so it does not
# hang. Passes through the real exit code.
#
# Usage: powershell -File ab.ps1 <agent-browser args...>
#
# Exit codes:
#   3 - agent-browser is not installed / binary missing for this platform
#   *  - whatever the underlying binary returned

$NpmRoot = $null
try {
  $NpmRoot = (npm root -g 2>$null | Out-String).Trim()
} catch {
  $NpmRoot = $null
}

if (-not $NpmRoot -or -not (Test-Path (Join-Path $NpmRoot "agent-browser\bin"))) {
  [Console]::Error.WriteLine("ab: agent-browser is not installed globally (npm root -g: '$NpmRoot'). Install with: npm install -g agent-browser")
  exit 3
}

$BinDir = Join-Path $NpmRoot "agent-browser\bin"
$BinName = "agent-browser-win32-x64.exe"
$BinPath = Join-Path $BinDir $BinName

if (-not (Test-Path $BinPath)) {
  [Console]::Error.WriteLine("ab: expected binary not found at $BinPath")
  exit 3
}

$OutFile = [System.IO.Path]::GetTempFileName()
$ErrFile = [System.IO.Path]::GetTempFileName()

$QuotedArgs = $args | ForEach-Object { if ($_ -match '\s') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ } }
$proc = Start-Process -FilePath $BinPath -ArgumentList ($QuotedArgs -join ' ') -RedirectStandardOutput $OutFile -RedirectStandardError $ErrFile -NoNewWindow -Wait -PassThru

Get-Content $OutFile
Get-Content $ErrFile | ForEach-Object { [Console]::Error.WriteLine($_) }
Remove-Item $OutFile, $ErrFile -ErrorAction SilentlyContinue

exit $proc.ExitCode
