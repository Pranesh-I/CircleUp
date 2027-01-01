#!/usr/bin/env bash
# CU-267: a backup of the databases and the photos once a day. Cron starts it every hour as the user circleup, because the server is often off
# at night: the first hour in which the newest backup is older than 20 hours makes the next one. `nightly.sh now` does not wait for that.
# See docs/runbooks/backup-and-alarm.md.
set -euo pipefail
home=/opt/circleup project=circleup
folders=/opt/circleup/nightly
say() { echo "$(date -u +'%Y-%m-%d %H:%M:%S') $*"; }
trap 'say "FAIL: no backup was made"' ERR

cd "$home"
mkdir -p "$folders"
[ "${1:-}" = now ] || [ -z "$(find "$folders" -mindepth 2 -maxdepth 2 -name complete -mmin -1200)" ] || exit 0
# Not during an update, and only one at a time. An update waits for this.
exec 9> "$home/deploy.lock"
flock -n 9 || { say "an update is running, next try in an hour"; exit 0; }
# What a backup that was cut off left behind. With the full path, so that nothing else can be meant.
rm -rf -- /opt/circleup/nightly/*.partial

# Room for one more like the last one, and 2 GB for everything else.
last=$(find "$folders" -mindepth 2 -maxdepth 2 -name complete | sort | tail -n 1)
needed=$((2 * 1024 * 1024))
[ -z "$last" ] || needed=$((needed + $(du -sk "${last%/complete}" | cut -f1)))
free=$(df -k --output=avail "$folders" | tail -n 1)
[ "$free" -gt "$needed" ] || { say "FAIL: the disk is too full for a backup"; exit 1; }

postgres=$project-postgres-1
folder=$folders/$(date -u +%Y%m%d-%H%M%S)
mkdir "$folder.partial"
cd "$folder.partial"
databases=$(docker exec "$postgres" sh -c 'export PGPASSWORD="$(cat "$POSTGRES_PASSWORD_FILE")"; exec psql -U "$POSTGRES_USER" -d postgres -Atc "$1"' x "select datname from pg_database where right(datname, 3) = '_db' order by 1")
[ -n "$databases" ]
for database in $databases; do
  docker exec "$postgres" sh -c 'export PGPASSWORD="$(cat "$POSTGRES_PASSWORD_FILE")"; exec pg_dump -U "$POSTGRES_USER" -Fc "$1"' x "$database" > "$database.dump"
  docker exec -i "$postgres" pg_restore --list < "$database.dump" > /dev/null # It can be read again.
done
# After the databases, so that every photo they know is there. Any image with tar will do.
docker run --rm --network none --read-only -v "${project}_object_storage_data:/from:ro" --entrypoint tar "$(docker inspect -f '{{.Image}}' "$postgres")" -C /from -cf - . > photos.tar
tar -tf photos.tar > /dev/null
sha256sum -- *.dump photos.tar > checksums
touch complete
mv "$folder.partial" "$folder"

# The newest seven stay, and the photos only in the newest two, because they need the most room.
find /opt/circleup/nightly -mindepth 1 -maxdepth 1 -type d | sort | head -n -7 | xargs -r rm -rf --
find /opt/circleup/nightly -mindepth 2 -maxdepth 2 -name photos.tar | sort | head -n -2 | xargs -r rm -f --
say "PASS: a backup of $(wc -w <<< "$databases") databases and the photos, $(du -sh "$folder" | cut -f1)"
