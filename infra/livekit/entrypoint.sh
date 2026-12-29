#!/bin/sh
# Gives LiveKit its one API key. The secret is in no file, image layer or command line.
set -eu
. /etc/circleup/read-password.sh
read_password /run/secrets/livekit_api_secret
export LIVEKIT_KEYS="circleup-call: $password"
unset password
exec /livekit-server --config /etc/livekit/livekit.yaml
