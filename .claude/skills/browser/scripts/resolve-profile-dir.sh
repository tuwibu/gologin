#!/usr/bin/env bash
# Resolve the absolute path of a throwaway Chrome profile directory.
#
# Usage: resolve-profile-dir.sh [--name <name>] [--port <port>]
#
# Rule: name wins over port.
#   --name given         -> <parent>/<slug(name)>
#   --port given only    -> <parent>/port-<port>
#   neither given        -> <parent>/default
#
# Forbidden in --name (rejected outright, never auto-fixed): "..", "/", "\", ":"
# (covers path traversal and absolute paths on POSIX and Windows).
set -euo pipefail

name=""
port=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --name) name="${2:-}"; shift 2 ;;
    --port) port="${2:-}"; shift 2 ;;
    *) echo "resolve-profile-dir: unknown argument: $1" >&2; exit 1 ;;
  esac
done

if [[ -n "$name" ]]; then
  case "$name" in
    *..*|*/*|*\\*|*:*)
      echo "resolve-profile-dir: rejected name '$name' — contains forbidden pattern (.., /, \\, :) or is an absolute path" >&2
      exit 1
      ;;
  esac
fi

slugify() {
  local s="$1"
  s="$(printf '%s' "$s" | tr '[:upper:]' '[:lower:]')"
  s="${s// /-}"
  s="${s//_/-}"
  s="$(printf '%s' "$s" | sed -E 's/[^a-z0-9-]//g')"
  s="$(printf '%s' "$s" | sed -E 's/-+/-/g')"
  s="$(printf '%s' "$s" | sed -E 's/^-+//; s/-+$//')"
  printf '%s' "$s"
}

if [[ -n "$name" ]]; then
  child="$(slugify "$name")"
  if [[ -z "$child" ]]; then
    echo "resolve-profile-dir: name '$name' is empty after slugification" >&2
    exit 1
  fi
elif [[ -n "$port" ]]; then
  child="port-${port}"
else
  child="default"
fi

if [[ -n "${LOCALAPPDATA:-}" ]]; then
  parent="$(printf '%s' "$LOCALAPPDATA" | sed 's#\\#/#g')/claudex-browser"
else
  parent="${HOME}/.cache/claudex-browser"
fi

printf '%s/%s\n' "$parent" "$child"
