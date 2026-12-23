#!/bin/sh
set -eu
. /etc/circleup/read-password.sh
read_password /run/secrets/redis_health_password

# redis-cli reads authentication from its process environment, never argv.
# The health-check definition and recorded output contain no password.
export REDISCLI_AUTH="$password"
unset password
[ "$(redis-cli --no-auth-warning --user circleup_health --tls --cacert /run/secrets/redis_ca_cert --sni redis -h 127.0.0.1 PING)" = PONG ]
