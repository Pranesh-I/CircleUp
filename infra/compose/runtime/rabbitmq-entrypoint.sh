#!/bin/sh
set -eu
. /etc/circleup/read-password.sh
read_password /run/secrets/rabbitmq_password

# Generate sensitive configuration inside the container, not in Compose/env/argv.
# This default user is created only on a new RabbitMQ volume; file changes do not
# rotate credentials in an existing broker database.
umask 077
mkdir -p /tmp/circleup-rabbitmq
cat /etc/circleup/rabbitmq.conf > /tmp/circleup-rabbitmq/rabbitmq.conf
printf '\ndefault_user = circleup_bootstrap\ndefault_pass = %s\ndefault_vhost = circleup\n' "$password" >> /tmp/circleup-rabbitmq/rabbitmq.conf
unset password
cp /run/secrets/rabbitmq_server_cert /tmp/circleup-rabbitmq/server.crt
cp /run/secrets/rabbitmq_server_key /tmp/circleup-rabbitmq/server.key
cp /run/secrets/rabbitmq_ca_cert /tmp/circleup-rabbitmq/ca.crt
chown -R rabbitmq:rabbitmq /tmp/circleup-rabbitmq

# Local CLI tools use the persisted Erlang cookie. The official entrypoint still
# initializes volume ownership and drops privileges before starting the broker.
export RABBITMQ_CONFIG_FILE=/tmp/circleup-rabbitmq/rabbitmq.conf
# The upstream image enables Prometheus by default. An explicit empty plugin
# list disables that HTTP listener as well as management and other integrations.
export RABBITMQ_ENABLED_PLUGINS_FILE=/etc/circleup/rabbitmq-enabled-plugins
exec /usr/local/bin/docker-entrypoint.sh rabbitmq-server
