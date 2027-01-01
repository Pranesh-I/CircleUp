#!/usr/bin/env bash
# CU-257: run infra/online/deploy.sh on this computer as server.yaml does. ONLY for a throwaway computer such as a GitHub runner:
# it adds a user, opens ports and starts containers. Usage: rehearse-server.sh <commit whose images are published>
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "only on a GitHub runner"; exit 1; }
commit=$(git rev-parse HEAD)
shellcheck --severity=warning infra/online/watch.sh infra/online/nightly.sh scripts/ci/rehearse-server.sh
pipx run cfn-lint==1.64.0 --regions ap-south-1 -- infra/online/alarm.yaml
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

# The server's email account is here a program that keeps every email.
mails() { curl -sf http://127.0.0.1:8025/api/v1/messages; }
watch() { sudo -u circleup -H env "PATH=/opt/circleup/bin:$PATH" CIRCLEUP_WATCH_AFTER=0 CIRCLEUP_ALARM_SERVER=smtp://127.0.0.1:1025 bash /opt/circleup/app/infra/online/watch.sh; }
# same <what it is> <what was found> <what it has to be>
same() { [ "$2" = "$3" ] && echo "PASS: $1" || { echo "FAIL: $1: \"$2\", not \"$3\""; exit 1; }; }
newest() { mails | jq -r '"\(.total) \(.messages[0].Subject // "")"'; }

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

# CU-267: the backup, and back into a separate database.
same "the alarm and the backup start by themselves" "$(sudo crontab -u circleup -l | grep -c 'infra/online/')" 2
sudo crontab -u circleup -r # From here on only the rehearsal starts them.
sql 'insert into public.rehearsal values (1), (2), (3)' > /dev/null
nightly() { sudo -u circleup -H bash /opt/circleup/app/infra/online/nightly.sh "$@"; }
backups() { sudo find /opt/circleup/nightly -name "$1" | wc -l; }
nightly; nightly
same "one backup a day" "$(backups complete)" 1
folder=$(sudo find /opt/circleup/nightly -mindepth 1 -maxdepth 1 -type d)
sudo bash -c "cd '$folder' && sha256sum --quiet -c checksums && ls -l && tar -tf photos.tar | grep minio > /dev/null"
sql 'delete from public.rehearsal' > /dev/null
admin() { docker exec -i circleup-postgres-1 sh -c 'export PGPASSWORD="$(cat "$POSTGRES_PASSWORD_FILE")"; program=$1; shift; exec "$program" -U "$POSTGRES_USER" "$@"' x "$@"; }
admin createdb restore_check
sudo cat "$folder/group_db.dump" | admin pg_restore -d restore_check --no-owner --no-privileges
same "the backup brings back what was deleted" "$(admin psql -d restore_check -Atc 'select count(*) from public.rehearsal')" 3
admin dropdb restore_check
for _ in $(seq 8); do sleep 1; nightly now > /dev/null; done
same "seven backups stay, two with photos" "$(backups complete) $(backups photos.tar)" "7 2"

# CU-266: the emails.
sudo mkdir -p /opt/circleup/bin /tmp/mail
sudo tee /opt/circleup/bin/aws > /dev/null <<'END'
#!/bin/sh
case "$*" in *smtp-username*) echo rehearsal@example.com ;; *smtp-password*) printf '%s\n' 'quo"te and \ space' ;; *) exit 1 ;; esac
END
sudo chmod 0755 /opt/circleup/bin/aws
sudo openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost -keyout /tmp/mail/key.pem -out /tmp/mail/cert.pem 2> /dev/null
sudo chmod -R a+rX /tmp/mail
echo insecure | sudo -u circleup tee /opt/circleup/.curlrc > /dev/null # The certificates of the rehearsal are not real ones.
docker run -d --name rehearsal-mail -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 -v /tmp/mail:/mail:ro axllent/mailpit:v1.20 \
  --smtp-tls-cert /mail/cert.pem --smtp-tls-key /mail/key.pem --smtp-require-starttls --smtp-auth-accept-any > /dev/null
for _ in $(seq 30); do mails > /dev/null && break; sleep 1; done
watch; watch
same "no email while everything works" "$(newest)" "0 "
docker stop circleup-expense-svc-1 > /dev/null
watch
same "one bad look sends nothing" "$(newest)" "0 "
watch; watch
same "one email when something breaks" "$(newest)" "1 CircleUp is broken"
text=$(curl -sf "http://127.0.0.1:8025/api/v1/message/$(mails | jq -r '.messages[0].ID')" | jq -r .Text | tr -d '\r')
echo "$text"
same "it names only the program that was stopped" "$(grep '^- ' <<< "$text")" "- circleup-expense-svc-1 is not running."
docker start circleup-expense-svc-1 > /dev/null
for _ in $(seq 60); do [ "$(docker inspect -f '{{.State.Health.Status}}' circleup-expense-svc-1)" = healthy ] && break; sleep 2; done
watch; watch; watch
same "one email when it works again" "$(newest)" "2 CircleUp works again"
docker rm -f rehearsal-mail > /dev/null

open=$(sudo ss -Hlntu | awk '{print $5}' | grep -v '^127\.\|^\[::1\]' | sed 's/.*://' | sort -un | grep -v '^50[0-9][0-9][0-9]$' | tr '\n' ' ')
echo "ports that are open besides 50000 to 50099: $open"
echo "memory: $(free -m | awk '/Mem/ {print $3}') MB used"
if deploy 0000000000000000000000000000000000000000; then echo "FAIL: an update without images passed"; exit 1; fi
[ "$(page "$d" /)" = 200 ] && echo "PASS: after a failed update the website still runs"
