#!/bin/sh
set -eu

# Mounted secrets keep their host owner. Copy them to private memory for the
# unprivileged user that runs the server, then drop every privilege.
umask 077
dir=/tmp/circleup-storage
mkdir -p "$dir/certs/CAs"
cp /run/secrets/object_storage_password "$dir/password"
cp /run/secrets/object_storage_server_cert "$dir/certs/public.crt"
cp /run/secrets/object_storage_server_key "$dir/certs/private.key"
chown -R 65532:65532 "$dir"
chown 65532:65532 /data

export MINIO_ROOT_USER=circleup_bootstrap MINIO_ROOT_PASSWORD_FILE="$dir/password"
# No web console, no calls to the internet.
export MINIO_BROWSER=off MINIO_UPDATE=off
exec chroot --userspec=65532:65532 --skip-chdir / \
    /usr/bin/minio server /data --quiet --address :9000 --certs-dir "$dir/certs"
