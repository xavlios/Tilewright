#!/usr/bin/env bash
# Starts real copies of the apps in Docker and reads each one through server/services.js. Run by the "Real apps" workflow.
set -uo pipefail
KEY=0123456789abcdef0123456789abcdef
run() { docker run -d --name "$1" "${@:2}" >/dev/null || echo "could not start $1"; }
up() { for _ in $(seq 90); do curl -s -o /dev/null -m 3 "$1" && return; sleep 2; done; echo "not answering: $1"; }
field() { node -pe "try{JSON.parse(require('fs').readFileSync(0))$1}catch{''}"; }
failed=0
check() { # app address key detail
  node --input-type=module -e "
    const { service } = await import('./server/services.js');
    const [service_, url, key, detail] = process.argv.slice(1);
    service({ service: service_, url, detail, insecure: false }, key).then(d => console.log('OK', service_, JSON.stringify(d).slice(0, 300)), e => { console.log('FAILED', service_, e.message, e.cause ?? ''); process.exit(1); });" "$1" "$2" "$3" "${4:-}" || failed=1
}

for a in sonarr:8989 radarr:7878 lidarr:8686 prowlarr:9696; do n=${a%:*}; run "$n" -p "${a#*:}:${a#*:}" -e "${n^^}__AUTH__APIKEY=$KEY" "lscr.io/linuxserver/$n"; done
run pihole -p 8053:80 -e FTLCONF_webserver_api_password=pw pihole/pihole
run adguard -p 3000:3000 adguard/adguardhome
run transmission -p 9091:9091 -e USER=me -e PASS=pw lscr.io/linuxserver/transmission
run nzbget -p 6789:6789 -e NZBGET_USER=me -e NZBGET_PASS=pw lscr.io/linuxserver/nzbget
run sabnzbd -p 8085:8080 lscr.io/linuxserver/sabnzbd
run qbittorrent -p 8080:8080 -e WEBUI_PORT=8080 lscr.io/linuxserver/qbittorrent
run audiobookshelf -p 13378:80 ghcr.io/advplyr/audiobookshelf
run homeassistant -p 8123:8123 ghcr.io/home-assistant/home-assistant:stable
run nextcloud -p 8081:80 -e SQLITE_DATABASE=nc -e NEXTCLOUD_ADMIN_USER=me -e NEXTCLOUD_ADMIN_PASSWORD=long-test-password nextcloud:apache
for p in 8989 7878 8686 9696 8053/admin/ 3000 9091 6789 8085 8080 13378/healthcheck 8123 8081; do up "http://localhost:$p"; done
sleep 25

for a in sonarr:8989 radarr:7878 lidarr:8686 prowlarr:9696; do check "${a%:*}" "http://localhost:${a#*:}" "$KEY"; done
check pihole http://localhost:8053 pw
curl -s -X POST localhost:3000/control/install/configure -H 'Content-Type: application/json' -d '{"web":{"ip":"0.0.0.0","port":3000},"dns":{"ip":"0.0.0.0","port":5353},"username":"me","password":"pw-pw-pw-pw"}'; sleep 3
check adguard http://localhost:3000 me:pw-pw-pw-pw
check transmission http://localhost:9091 me:pw
check nzbget http://localhost:6789 me:pw
check sabnzbd http://localhost:8085 "$(docker exec sabnzbd sed -n 's/^api_key = //p' /config/sabnzbd.ini)"
check qbittorrent http://localhost:8080 "admin:$(docker logs qbittorrent 2>&1 | sed -n 's/.*temporary password.*: *//p' | tail -1)"
curl -s -X POST localhost:13378/init -H 'Content-Type: application/json' -d '{"newRoot":{"username":"me","password":"pw"}}' >/dev/null
check audiobookshelf http://localhost:13378 "$(curl -s -X POST localhost:13378/login -H 'Content-Type: application/json' -d '{"username":"me","password":"pw"}' | field '.user.accessToken ?? ""')"
code=$(curl -s -X POST localhost:8123/api/onboarding/users -H 'Content-Type: application/json' -d '{"client_id":"http://localhost:8123/","name":"me","username":"me","password":"pw","language":"en"}' | field .auth_code)
token=$(curl -s localhost:8123/auth/token -d "grant_type=authorization_code&code=$code&client_id=http://localhost:8123/" | field .access_token)
check homeassistant http://localhost:8123 "$token"
check homeassistant http://localhost:8123 "$token" 'sun.sun, sensor.not_there'
docker exec -u www-data nextcloud php occ config:app:set serverinfo token --value testtoken
check nextcloud http://localhost:8081 testtoken
exit $failed
