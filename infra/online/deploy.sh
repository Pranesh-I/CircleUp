#!/usr/bin/env bash
# CU-257: bring the server to a commit of main. Started by circleup-deploy (server.yaml) as the user circleup.
# If the new version does not work, the version from before comes back. Migrations only add, so it runs with the newer database.
# GitHub shows this output to everybody: never print a secret.
set -euo pipefail
commit=$1 home=/opt/circleup
[ -n "${2:-}" ] || { exec 9> "$home/deploy.lock"; flock -w 900 9; }
cd "$home/app"
set -a; . "$home/settings.env"; set +a
before=$(cat "$home/running" 2>/dev/null || true)
names="identity-svc group-svc expense-svc location-svc media-svc call-svc event-svc notification-svc gateway livekit web admin"
say() { echo "$(date -u +%H:%M:%S) $*"; }

# A value from AWS Parameter Store, or nothing if it is not there. The server's role may read it, the containers may not.
parameter() { aws ssm get-parameter --with-decryption --name "/circleup/$1" --query Parameter.Value --output text 2>/dev/null || true; }

prepare() {
  git checkout -q --force "$1"
  node scripts/infra/bootstrap-secrets.mjs > /dev/null
  local secrets=infra/compose/secrets files address
  # PostgreSQL reads it as another user. The folders above are closed to everybody else.
  chmod 0644 $secrets/postgres_password.txt
  files=infra/compose/compose.yaml:infra/compose/storage-browser.yaml:infra/compose/livekit.yaml:infra/compose/phone-gateway.yaml
  parameter firebase-key > $secrets/fcm-service-account.json
  [ ! -s $secrets/fcm-service-account.json ] || files+=:infra/compose/push.yaml
  parameter smtp-password | tr -d '\n' > $secrets/smtp_password.txt
  CIRCLEUP_SMTP_USERNAME=$(parameter smtp-username)
  if [ -s $secrets/smtp_password.txt ] && [ -n "$CIRCLEUP_SMTP_USERNAME" ]; then files+=:infra/compose/email.yaml; fi
  address=$(parameter admin-address)
  export COMPOSE_FILE=$files:infra/online/online.yaml COMPOSE_PROJECT_NAME=circleup COMPOSE_PROFILES=services
  export CIRCLEUP_ADMIN_ADDRESS=${address:-$CIRCLEUP_ADMIN_ADDRESS} CIRCLEUP_WEB_ORIGIN=https://$CIRCLEUP_DOMAIN
  export CIRCLEUP_SMTP_USERNAME CIRCLEUP_SMTP_HOST=smtp.gmail.com CIRCLEUP_SMTP_PORT=587
  # Public identifiers of the Cognito apps, not secrets.
  export COGNITO_ISSUER=https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_vpSKW3G8p
  export COGNITO_MOBILE_CLIENT_ID=7js93n4rrtsr5m1j7j76fa7ua0 COGNITO_WEB_CLIENT_ID=2nhst5bofgtks92a8vtm39hmtg
  export CIRCLEUP_WEB_CLIENT_ID=$COGNITO_WEB_CLIENT_ID CIRCLEUP_ADMIN_CLIENT_ID=$COGNITO_WEB_CLIENT_ID
  docker compose config --quiet
}

images() {
  local name target image
  for name in $names; do
    image=ghcr.io/pranesh-i/circleup:$name-${CIRCLEUP_IMAGES:-$1} # another commit only in the rehearsal
    docker pull --quiet "$image" > /dev/null
    case $name in
      gateway) target=circleup/api-gateway:dev ;;
      web | admin) target=circleup-$name:online ;;
      *) target=circleup/$name:dev ;;
    esac
    docker tag "$image" "$target"
  done
}

backup() {
  [ -n "$before" ] || return 0
  local folder database
  folder=$home/backups/$(date -u +%Y%m%d-%H%M%S)
  mkdir -p "$folder"
  for database in $(node -p "require('./infra/postgres/service-databases.json').services.map(s => s.database).join(' ')"); do
    docker compose exec -T postgres sh -c 'export PGPASSWORD="$(cat "$POSTGRES_PASSWORD_FILE")"; exec pg_dump -U "$POSTGRES_USER" -Fc "$1"' x "$database" > "$folder/$database.dump"
    [ -s "$folder/$database.dump" ]
  done
  # The newest seven stay.
  ls -1d "$home"/backups/*/ | head -n -7 | xargs -r rm -rf --
}

databases() {
  docker compose up -d --no-build --wait --wait-timeout 180 postgres redis rabbitmq object-storage
  node scripts/infra/provision-databases.mjs > /dev/null
  node scripts/infra/provision-broker.mjs > /dev/null
  node scripts/infra/provision-object-storage.mjs > /dev/null
  local job
  for job in $(COMPOSE_PROFILES=migrate docker compose config --services | grep -- '-migrate$'); do
    COMPOSE_PROFILES=services,migrate docker compose run --rm --no-deps -T "$job" > /tmp/migrate.log 2>&1 || { tail -20 /tmp/migrate.log; return 1; }
  done
}

start() {
  local up="docker compose up -d --no-build --remove-orphans --wait --wait-timeout 300"
  # Once in the rehearsal Docker called port 443 taken although nothing else used it. The second try starts only what is missing.
  $up || { say "not everything started, trying once more"; sleep 10; $up; }
  # Git writes changed settings as new files, and a running container still has the old ones.
  docker compose up -d --no-build --no-deps --force-recreate --wait --wait-timeout 120 caddy phone-gateway-edge object-storage-edge livekit livekit-edge
}

works() {
  for _ in $(seq 20); do
    if docker compose exec -T caddy wget -q -O /dev/null http://web:3000/ \
      && docker compose exec -T caddy wget -q -O /dev/null http://admin:3200/ \
      && docker compose exec -T caddy sh -c 'wget -S -O /dev/null http://phone-gateway-edge:8081/v1/me 2>&1 | grep -q " 401 "' \
      && [ -z "$(docker compose ps --format '{{.Name}} {{.Health}}' | grep unhealthy)" ]; then return 0; fi
    sleep 3
  done
  docker compose ps --format 'table {{.Name}}\t{{.Status}}'
  return 1
}

# The alarm and the backup of this version (CU-266, CU-267). Nothing of CircleUp depends on them, so an update does not fail because of them.
watching() {
  command -v crontab > /dev/null || { say "no cron here: no alarm and no nightly backup"; return 0; }
  crontab - <<END || say "the alarm and the nightly backup could not be set up"
PATH=/usr/local/bin:/usr/bin:/bin
MAILTO=""
*/2 * * * * bash $home/app/infra/online/watch.sh >> $home/watch.log 2>&1
17 * * * * bash $home/app/infra/online/nightly.sh >> $home/nightly.log 2>&1
END
}

# Each version starts in a bash of its own: in a condition, this one would go on after an error in the middle of a step.
case ${2:-} in
  update)
    say "preparing ${commit:0:7}"; prepare "$commit"
    say "images"; images "$commit"
    say "backup"; backup
    say "databases"; databases
    say "starting"; start
    works; exit ;;
  back) prepare "$commit"; images "$commit"; start; works; exit ;;
esac

if bash "$0" "$commit" update; then
  echo "$commit" > "$home/running"
  say "PASS: ${commit:0:7} is running"
  watching
  docker image prune -af --filter until=168h > /dev/null || true
  exit
fi
say "FAIL: ${commit:0:7} does not work"
if [ -n "$before" ] && [ "$before" != "$commit" ]; then
  if bash "$0" "$before" back; then say "the version from before, ${before:0:7}, is running again"
  else say "the version from before does not start either"; fi
fi
exit 1
