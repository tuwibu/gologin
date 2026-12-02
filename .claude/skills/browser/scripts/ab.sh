#!/usr/bin/env bash
# Wrapper for the agent-browser CLI that calls the platform binary DIRECTLY
# (never the npm shim) with stdout/stderr redirected, so it does not hang in
# Git Bash on Windows. Passes through the real exit code.
#
# Usage: ab.sh <agent-browser args...>
#
# Exit codes:
#   3 - agent-browser is not installed / binary missing for this platform
#   4 - unsupported platform
#   *  - whatever the underlying binary returned
set -uo pipefail

npm_root="$(npm root -g 2>/dev/null || true)"
if [[ -z "$npm_root" || ! -d "$npm_root/agent-browser/bin" ]]; then
  echo "ab: agent-browser is not installed globally (npm root -g: '${npm_root:-<none>}'). Install with: npm install -g agent-browser" >&2
  exit 3
fi

bin_dir="$npm_root/agent-browser/bin"

case "$(uname -s)" in
  Darwin)
    if [[ "$(uname -m)" == "arm64" ]]; then
      bin="agent-browser-darwin-arm64"
    else
      bin="agent-browser-darwin-x64"
    fi
    ;;
  Linux)
    case "$(uname -m)" in
      aarch64|arm64) bin="agent-browser-linux-arm64" ;;
      *) bin="agent-browser-linux-x64" ;;
    esac
    ;;
  MINGW*|MSYS*|CYGWIN*)
    bin="agent-browser-win32-x64.exe"
    ;;
  *)
    echo "ab: unsupported platform: $(uname -s)" >&2
    exit 4
    ;;
esac

bin_path="$bin_dir/$bin"
if [[ ! -f "$bin_path" ]]; then
  echo "ab: expected binary not found at $bin_path" >&2
  exit 3
fi

tmp_out="$(mktemp)"
tmp_err="$(mktemp)"

"$bin_path" "$@" >"$tmp_out" 2>"$tmp_err"
code=$?

cat "$tmp_out"
cat "$tmp_err" >&2
rm -f "$tmp_out" "$tmp_err"

exit "$code"
