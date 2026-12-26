#!/bin/sh
# Installs or updates Tilewright as a service that starts with the computer. Your data is kept.
set -e
cd "$(dirname "$0")"
[ "$(id -u)" = 0 ] || { echo 'Run this as root, for example: sudo ./install.sh'; exit 1; }
command -v systemctl >/dev/null || { echo 'This system has no systemd. Run ./tilewright directly instead.'; exit 1; }
[ "$(pwd)" != /opt/tilewright ] || { echo 'Unpack the download somewhere other than /opt/tilewright and run it from there.'; exit 1; }

id tilewright >/dev/null 2>&1 || useradd --system --user-group --no-create-home --home-dir /opt/tilewright --shell /usr/sbin/nologin tilewright
systemctl stop tilewright 2>/dev/null || true
install -d -m 755 /opt/tilewright
install -d -m 700 -o tilewright -g tilewright /opt/tilewright/data
install -m 755 tilewright /opt/tilewright/tilewright
install -m 644 README.md LICENSES.txt /opt/tilewright/
install -m 644 tilewright.service /etc/systemd/system/tilewright.service
systemctl daemon-reload
since="$(date '+%Y-%m-%d %H:%M:%S')"
systemctl enable --now tilewright

for _ in 1 2 3 4 5 6 7 8 9 10; do
  sleep 1
  if journalctl -u tilewright --since "$since" -o cat --no-pager | grep -q 'is running\|behind your proxy'; then
    journalctl -u tilewright --since "$since" -o cat --no-pager | grep -v '^{\|systemd\|Started\|Starting'
    exit 0
  fi
done
echo 'Tilewright did not start. The last messages were:'
journalctl -u tilewright -n 20 --no-pager
exit 1
