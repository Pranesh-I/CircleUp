#!/usr/bin/env bash
# CU-257: run infra/online/deploy.sh on this computer as server.yaml does. ONLY for a throwaway computer such as a GitHub runner:
# it adds a user, opens ports and starts containers. Usage: rehearse-server.sh <commit whose images are published>
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "only on a GitHub runner"; exit 1; }
commit=$(git rev-parse HEAD)
sudo groupadd -g 10001 circleup
sudo useradd -u 10001 -g 10001 -G docker -m -d /opt/circleup -s /bin/bash circleup
git config --global --add safe.directory '*'
sudo git clone -q --no-checkout "$PWD" /opt/circleup/app
sudo cp infra/online/deploy.sh /opt/circleup/deploy.sh
printf 'CIRCLEUP_DOMAIN=circleup.localhost\nCIRCLEUP_PUBLIC_ADDRESS=127.0.0.1\nCIRCLEUP_ADMIN_ADDRESS=192.0.2.1\nAWS_EC2_METADATA_DISABLED=true\n' \
  | sudo tee /opt/circleup/settings.env > /dev/null
sudo chown -R circleup:circleup /opt/circleup
sudo chmod 0700 /opt/circleup
deploy() { sudo -u circleup -H env "PATH=$PATH" "CIRCLEUP_IMAGES=$1" bash /opt/circleup/deploy.sh "$commit"; }
sql() { docker exec circleup-postgres-1 sh -c 'export PGPASSWORD="$(cat "$POSTGRES_PASSWORD_FILE")"; exec psql -U "$POSTGRES_USER" -d group_db -Atc "$1"' x "$1"; }
page() { curl -sk -m 15 -o /dev/null -w '%{http_code}' --resolve "$1:443:127.0.0.1" "https://$1$2" || true; }

# A new server has nothing on the two ports of the website. A runner may, and then its program has to go.
listeners() { echo "programs on the ports 80 and 443:"; sudo ss -Hltnup '( sport = :80 or sport = :443 )'; }
listeners
for port in 80/tcp 443/tcp 443/udp; do sudo fuser -k "$port" || true; done
sleep 2; listeners

trap 'status=$?; [ $status = 0 ] || listeners; [ $status = 0 ] || for c in $(docker ps -aq); do docker inspect "$c" --format "== {{.Name}} {{.State.Status}}"; docker logs --tail 15 "$c" 2>&1; done; exit $status' EXIT
deploy "$1"
sql 'create table public.rehearsal (n int)' > /dev/null
deploy "$1"
[ "$(sql 'select count(*) from public.rehearsal')" = 0 ] && echo "PASS: the update kept the data"
sudo ls /opt/circleup/backups | grep -q . && echo "PASS: there is a backup from before the update"
d=circleup.localhost
for expected in "$d / 200" "api.$d /v1/me 401" "api.$d /v1/webhooks/livekit 404" "photos.$d / 403" "calls.$d /rtc/validate 401" "admin.$d / 000"; do
  read -r host path code <<< "$expected"
  found=$(page "$host" "$path")
  [ "$found" = "$code" ] && echo "PASS: $host$path $found" || { echo "FAIL: $host$path is $found, not $code"; exit 1; }
done
open=$(sudo ss -Hlntu | awk '{print $5}' | grep -v '^127\.\|^\[::1\]' | sed 's/.*://' | sort -un | grep -v '^50[0-9][0-9][0-9]$' | tr '\n' ' ')
echo "ports that are open besides 50000 to 50099: $open"
echo "memory: $(free -m | awk '/Mem/ {print $3}') MB used"
if deploy 0000000000000000000000000000000000000000; then echo "FAIL: an update without images passed"; exit 1; fi
[ "$(page "$d" /)" = 200 ] && echo "PASS: after a failed update the website still runs"
