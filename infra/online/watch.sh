#!/usr/bin/env bash
# CU-266: an email when CircleUp on this server breaks, and one when it works again. Cron starts it every two minutes as the user circleup.
# It writes to the address that CircleUp sends from. The emails and the log name programs only: no address, no person and no secret.
# A server that is off cannot send anything: see alarm.yaml.
set -euo pipefail
home=/opt/circleup project=circleup
set -a; . "$home/settings.env"; set +a
cd "$home"
state=$home/watch
mkdir -p "$state"
exec 8> "$state/lock"
flock -n 8 || exit 0
# Programs need some minutes after a start, and an update stops some on purpose.
[ "$(cut -d. -f1 /proc/uptime)" -gt "${CIRCLEUP_WATCH_AFTER:-600}" ] || exit 0
exec 9> "$home/deploy.lock"
flock -n 9 || exit 0
flock -u 9

code() { curl -s -m 20 -o /dev/null -w '%{http_code}' "$1" || true; }
problems() {
  local found name status health
  found=$(code "https://$CIRCLEUP_DOMAIN/"); [ "$found" = 200 ] || echo "The website does not answer as it should (answer: $found)."
  found=$(code "https://api.$CIRCLEUP_DOMAIN/v1/me"); [ "$found" = 401 ] || echo "The server behind the apps does not answer as it should (answer: $found)."
  docker ps -a --filter "label=com.docker.compose.project=$project" --filter label=com.docker.compose.oneoff=False --format '{{.Names}}|{{.State}}|{{.Status}}' > "$state/programs" \
    || echo "The programs cannot be looked at."
  [ -s "$state/programs" ] || echo "No program is there."
  while IFS='|' read -r name status health; do
    if [ "$status" != running ]; then echo "$name is not running."
    elif [[ $health == *unhealthy* ]]; then echo "$name is running but does not work."; fi
  done < "$state/programs"
  found=$(df --output=pcent / | tail -n 1 | tr -dc 0-9); [ "$found" -lt 85 ] || echo "The disk is $found % full."
  # After a long break the first hour makes a new one.
  if [ "$(cut -d. -f1 /proc/uptime)" -gt 7200 ] && [ -z "$(find "$home/nightly" -mindepth 2 -maxdepth 2 -name complete -mmin -1560 2> /dev/null)" ]; then
    echo "There is no backup from the last 26 hours."
  fi
}

parameter() { aws ssm get-parameter --with-decryption --name "/circleup/$1" --query Parameter.Value --output text 2> /dev/null || true; }
quoted() { sed 's/[\\"]/\\&/g' <<< "$1"; }
# mail <subject> <file with the text>
mail() {
  local user password sent=0
  user=$(parameter smtp-username) password=$(parameter smtp-password)
  if [ -z "$user" ] || [ -z "$password" ]; then echo "no email account is set up"; return 1; fi
  {
    printf 'From: CircleUp <%s>\r\nTo: <%s>\r\nSubject: %s\r\nDate: %s\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n' "$user" "$user" "$1" "$(date -R)"
    sed 's/$/\r/' "$2"
  } > "$state/email"
  # Through standard input, so that the list of processes does not show the password.
  printf 'user = "%s:%s"\nmail-from = "%s"\nmail-rcpt = "%s"\n' "$(quoted "$user")" "$(quoted "$password")" "$(quoted "$user")" "$(quoted "$user")" \
    | curl -s -m 60 --ssl-reqd -K - -T "$state/email" "${CIRCLEUP_ALARM_SERVER:-smtp://smtp.gmail.com:587}" > /dev/null || sent=$?
  : > "$state/email"
  [ "$sent" = 0 ] || { echo "the email could not be sent (curl $sent)"; return 1; }
}

problems > "$state/now"
now=works; [ ! -s "$state/now" ] || now=broken
told=$(cat "$state/told" 2> /dev/null || echo works)
before=$(cat "$state/before" 2> /dev/null || echo works)
echo "$now" > "$state/before"
# One bad look can be chance. Two in a row count. If the email fails, the next look tries again.
if [ "$now" = "$told" ] || [ "$now" != "$before" ]; then exit 0; fi
if [ "$now" = broken ]; then
  { echo "Something on your CircleUp server is broken:"; echo; sed 's/^/- /' "$state/now"; echo; echo "You get another email when it works again. What to do: docs/runbooks/backup-and-alarm.md"; } > "$state/text"
  mail "CircleUp is broken" "$state/text"
else
  echo "Everything on your CircleUp server works again." > "$state/text"
  mail "CircleUp works again" "$state/text"
fi
echo "$now" > "$state/told"
echo "$(date -u +'%Y-%m-%d %H:%M:%S') email sent: $now"
