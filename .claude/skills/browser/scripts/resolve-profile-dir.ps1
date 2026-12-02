# Resolve the absolute path of a throwaway Chrome profile directory.
#
# Usage: powershell -File resolve-profile-dir.ps1 [-Name <name>] [-Port <port>]
#
# Rule: name wins over port.
#   -Name given         -> <parent>/<slug(name)>
#   -Port given only    -> <parent>/port-<port>
#   neither given       -> <parent>/default
#
# Forbidden in -Name (rejected outright, never auto-fixed): "..", "/", "\", ":"
# Must produce IDENTICAL output to resolve-profile-dir.sh for identical input.
param(
  [string]$Name = "",
  [string]$Port = ""
)

if ($Name -ne "") {
  if ($Name -match '\.\.' -or $Name -match '/' -or $Name -match '\\' -or $Name -match ':') {
    [Console]::Error.WriteLine("resolve-profile-dir: rejected name '$Name' - contains forbidden pattern (.., /, \, :) or is an absolute path")
    exit 1
  }
}

function Slugify([string]$s) {
  $s = $s.ToLowerInvariant()
  $s = $s -replace '[ _]', '-'
  $s = $s -replace '[^a-z0-9-]', ''
  $s = $s -replace '-+', '-'
  $s = $s.Trim('-')
  return $s
}

if ($Name -ne "") {
  $child = Slugify $Name
  if ($child -eq "") {
    [Console]::Error.WriteLine("resolve-profile-dir: name '$Name' is empty after slugification")
    exit 1
  }
} elseif ($Port -ne "") {
  $child = "port-$Port"
} else {
  $child = "default"
}

if ($env:LOCALAPPDATA) {
  $parent = ($env:LOCALAPPDATA -replace '\\', '/') + "/claudex-browser"
} else {
  $parent = ($env:HOME -replace '\\', '/') + "/.cache/claudex-browser"
}

Write-Output "$parent/$child"
