#!/bin/sh
set -eu
. /etc/circleup/read-password.sh

# Keep the generated ACL and the key copy private inside the container. The ACL
# stores only SHA-256 hashes of the passwords.
umask 077
dir=/tmp/circleup-redis
mkdir -p "$dir"
hash_of() {
    read_password "/run/secrets/$1"
    printf '%s' "$password" | sha256sum | cut -d ' ' -f 1
    unset password
}
admin=$(hash_of redis_password)
health=$(hash_of redis_health_password)
service=$(hash_of location_svc_redis_password)
worker=$(hash_of location_worker_redis_password)

# CU-053. Every user starts with nothing. A command, key or channel that is not
# listed is refused. Scripts are not allowed for the workloads, because a transaction
# with WATCH does the same without running code in Redis.
#
# circleup_bootstrap  administration by hand; no workload has its password.
# circleup_health     the container health check.
# location-svc        accepts samples: remembers and appends them, reads the latest
#                     positions, publishes changes. It cannot read the queued samples.
# location-worker     reads the queue, confirms and trims it, writes the latest positions.
#                     It starts the AOF rewrite, after which Redis's files no longer contain trimmed samples.
#                     It cannot add samples, nor delete a consumer with open entries.
cat > "$dir/users.acl" <<ACL
user default off
user circleup_bootstrap on #$admin ~* &* +@all
user circleup_health on #$health resetkeys resetchannels -@all +ping
user location-svc on #$service resetkeys resetchannels %W~loc:ingest ~loc:dedup:* ~loc:latest:* &loc:fanout:* -@all +ping +client|setname +client|setinfo +multi +exec +discard +watch +unwatch +xadd +xlen +get +mget +set +del +expire +pexpire +pttl +publish +subscribe +unsubscribe
user location-worker on #$worker resetkeys resetchannels ~loc:ingest ~loc:latest:* &loc:fanout:* -@all +ping +client|setname +client|setinfo +multi +exec +discard +xgroup|create +xreadgroup +xautoclaim +xclaim +xack +xdel +xtrim +xlen +xpending +xinfo|stream +xinfo|groups +xinfo|consumers +get +set +del +expire +pexpire +publish +bgrewriteaof
ACL
unset admin health service worker

cp /run/secrets/redis_server_cert "$dir/server.crt"
cp /run/secrets/redis_server_key "$dir/server.key"
cp /run/secrets/redis_ca_cert "$dir/ca.crt"
chown -R redis:redis "$dir"

# Retain the official image's volume ownership and privilege-drop behavior.
exec /usr/local/bin/docker-entrypoint.sh redis-server /etc/circleup/redis.conf
