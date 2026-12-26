#!/usr/bin/env bash
# Unpacks the finished download, runs it the way a person would, and signs in.
set -euo pipefail
work="$(mktemp -d)"; archive="$(ls "$PWD"/dist/Tilewright-*)"; cd "$work"
check() { [ "$2" = "$3" ] && echo "ok: $1" || { echo "FAILED: $1 gave $2, wanted $3"; cat "$work/log.txt"; exit 1; }; }
status() { curl -sk -o /dev/null -w '%{http_code}' "$@"; }
code() { tr -d '\r' < "$1" | sed -n 's/.*[Cc]ode: \([A-Z0-9-]*\).*/\1/p' | tail -1; }
setup() { status -D headers.txt -H 'X-Tilewright: 1' -H 'Content-Type: application/json' -d "{\"code\":\"$1\",\"password\":\"smoke test password\"}" "$url/api/password"; }
url=https://localhost:7443

if [[ "$archive" == *.zip ]]; then 7z x -bso0 "$archive"; exe=./tilewright/Tilewright.exe; else tar xzf "$archive"; exe=./tilewright/tilewright; fi
# An empty PATH proves that nothing else has to be installed.
if [ "${1:-}" = service ]; then sudo ./tilewright/install.sh | tee log.txt; else env PATH= "$exe" > log.txt 2>&1 & trap 'kill %1 2>/dev/null || true' EXIT; fi
for _ in $(seq 30); do curl -fsk "$url/health" -o /dev/null && break; sleep 1; done
check 'login page' "$(status "$url/login")" 200
for f in /assets/main.js /assets/font.woff2 /shared/schema.js /vendor/gridstack-all.js; do check "$f" "$(status "$url$f")" 200; done
check 'HTTP redirects' "$(status http://localhost:7080/)" 308
check 'locked without a login' "$(status "$url/api/config")" 401
check 'wrong setup code' "$(setup WRONG)" 403
check 'right setup code' "$(setup "$(code log.txt)")" 200
cookie="$(grep -io '__Host-tilewright=[^;]*' headers.txt)"
check 'dashboard' "$(status -H "Cookie: $cookie" "$url/")" 200
check 'system tile' "$(status -H "Cookie: $cookie" "$url/api/data/system")" 200
if [ "${1:-}" = service ]; then
  sudo /opt/tilewright/tilewright reset-password | tee reset.txt
  check 'password reset while the service runs' "$(setup "$(code reset.txt)")" 200
  sudo ./tilewright/install.sh >/dev/null
  cookie="$(grep -io '__Host-tilewright=[^;]*' headers.txt)"
  check 'data kept after an update' "$(status -H "Cookie: $cookie" "$url/api/config")" 200
  sudo systemctl disable --now tilewright
else
  check 'data folder is next to the program' "$(ls tilewright/data/config.yaml)" tilewright/data/config.yaml
fi
