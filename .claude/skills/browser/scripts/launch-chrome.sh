#!/usr/bin/env bash
# Spawn (or reuse) a throwaway Chrome instance with CDP open.
#
# Usage: launch-chrome.sh [--name <name>] [--port <port>]
#
# Dedup rules:
#   not running                        -> spawn, write .ck-meta.json
#   running on the requested port      -> reuse, print port + dir, no spawn
#   running on a DIFFERENT port        -> error, exit non-zero
#   dead pid in .ck-meta.json          -> treat as not running
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

name=""
port=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --name) name="${2:-}"; shift 2 ;;
    --port) port="${2:-}"; shift 2 ;;
    *) echo "launch-chrome: unknown argument: $1" >&2; exit 1 ;;
  esac
done

cdp_port="${port:-9222}"

profile_dir="$("$script_dir/resolve-profile-dir.sh" --name "$name" --port "$port")"
mkdir -p "$profile_dir"

meta_file="$profile_dir/.ck-meta.json"

cdp_alive() {
  curl -s -m 2 "http://127.0.0.1:${1}/json/version" >/dev/null 2>&1
}

if [[ -f "$meta_file" ]]; then
  meta_port="$(grep -oE '"port"[[:space:]]*:[[:space:]]*[0-9]+' "$meta_file" | grep -oE '[0-9]+' || true)"
  if [[ -n "$meta_port" ]] && cdp_alive "$meta_port"; then
    if [[ "$meta_port" == "$cdp_port" ]]; then
      echo "launch-chrome: reusing running profile on port $meta_port"
      echo "$cdp_port"
      echo "$profile_dir"
      exit 0
    else
      echo "launch-chrome: profile is already running on port $meta_port, cannot open it on $cdp_port" >&2
      exit 1
    fi
  fi
fi

find_chrome() {
  if [[ -n "${CK_CHROME_PATH:-}" ]]; then
    printf '%s' "$CK_CHROME_PATH"
    return 0
  fi
  local candidates=()
  case "$(uname -s)" in
    Darwin)
      candidates+=("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
      ;;
    Linux)
      for bin in google-chrome google-chrome-stable chromium chromium-browser; do
        if command -v "$bin" >/dev/null 2>&1; then
          command -v "$bin"
          return 0
        fi
      done
      ;;
    *)
      candidates+=(
        "${PROGRAMFILES:-/c/Program Files}/Google/Chrome/Application/chrome.exe"
        "${PROGRAMFILES_X86:-/c/Program Files (x86)}/Google/Chrome/Application/chrome.exe"
        "${LOCALAPPDATA:-}/Google/Chrome/Application/chrome.exe"
      )
      ;;
  esac
  for c in ${candidates[@]+"${candidates[@]}"}; do
    [[ -f "$c" ]] && { printf '%s' "$c"; return 0; }
  done
  return 1
}

chrome_path="$(find_chrome)" || {
  echo "launch-chrome: Chrome executable not found. Install Google Chrome, or set CK_CHROME_PATH to its binary." >&2
  exit 1
}

"$chrome_path" \
  --remote-debugging-port="$cdp_port" \
  --user-data-dir="$profile_dir" \
  --disable-blink-features=AutomationControlled \
  --disable-features=AutomationControlled \
  --no-first-run --no-default-browser-check \
  --window-size=1440,900 \
  >/dev/null 2>&1 &
pid=$!
disown 2>/dev/null || true

tries=0
until cdp_alive "$cdp_port" || [[ $tries -ge 20 ]]; do
  sleep 0.5
  tries=$((tries + 1))
done

if ! cdp_alive "$cdp_port"; then
  echo "launch-chrome: Chrome did not open CDP on port $cdp_port in time" >&2
  exit 1
fi

created_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
derived_name="$(basename "$profile_dir")"
printf '{ "name": "%s", "port": %s, "pid": %s, "createdAt": "%s" }\n' \
  "$derived_name" "$cdp_port" "$pid" "$created_at" > "$meta_file"

echo "$cdp_port"
echo "$profile_dir"
