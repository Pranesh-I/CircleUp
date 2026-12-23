#!/bin/sh
set -eu

# PostgreSQL refuses a private key that others could read, and a mounted secret
# keeps its host owner. Copy the key to private memory for the postgres user.
umask 077
cp /run/secrets/postgres_server_cert /tmp/circleup-postgres/server.crt
cp /run/secrets/postgres_server_key /tmp/circleup-postgres/server.key
chown -R postgres:postgres /tmp/circleup-postgres

# The access rules come from the repository, not from the data volume, so an
# existing volume gets them too and is not changed.
exec /usr/local/bin/docker-entrypoint.sh postgres \
    -c ssl=on \
    -c ssl_min_protocol_version=TLSv1.2 \
    -c ssl_cert_file=/tmp/circleup-postgres/server.crt \
    -c ssl_key_file=/tmp/circleup-postgres/server.key \
    -c hba_file=/etc/circleup/pg_hba.conf
