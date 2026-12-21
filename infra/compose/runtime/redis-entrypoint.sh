#!/bin/sh
set -eu
. /etc/circleup/read-password.sh
read_password /run/secrets/redis_password

# Keep the generated ACL private inside the container, storing only a SHA-256
# hash. The default user cannot authenticate; bootstrap access is deliberately
# broad until application-specific command/key/channel requirements are defined.
umask 077
mkdir -p /tmp/circleup-redis
hash=$(printf '%s' "$password" | sha256sum | cut -d ' ' -f 1)
printf 'user default off\nuser circleup_bootstrap on #%s ~* &* +@all\n' "$hash" > /tmp/circleup-redis/users.acl
unset password hash
chown -R redis:redis /tmp/circleup-redis

# Retain the official image's volume ownership and privilege-drop behavior.
exec /usr/local/bin/docker-entrypoint.sh redis-server /etc/circleup/redis.conf
