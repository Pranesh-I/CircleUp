#!/usr/bin/env bash
# CU-256: build one image of the online version and check that nothing secret is inside. Publishes nothing.
#   scripts/ci/image.sh <name> <tag>      names: the folders in services/, gateway, livekit, web, admin
set -euo pipefail
name=$1 tag=$2
label=(--label "org.opencontainers.image.source=https://github.com/${GITHUB_REPOSITORY:-Pranesh-I/CircleUp}")
case $name in
  gateway) docker build --quiet "${label[@]}" -f gateway/Dockerfile -t "$tag" . ;;
  livekit) docker build --quiet "${label[@]}" -t "$tag" infra/livekit ;;
  web | admin) docker build --quiet "${label[@]}" -f infra/online/page.Dockerfile --build-arg "APP=$name" -t "$tag" . ;;
  *) docker build --quiet "${label[@]}" -f "services/$name/Dockerfile" -t "$tag" . ;;
esac

work=$(mktemp -d)
container=$(docker create "$tag" none)
trap 'docker rm -f "$container" >/dev/null; rm -rf "$work"' EXIT
docker export "$container" | tar -x -C "$work" --no-same-owner --exclude='dev/*' --exclude='proc/*' --exclude='sys/*'
chmod -R u+rwX "$work"
# Our own files. The packages of others have examples and test keys of their own.
own=()
for folder in app repo etc/livekit run home root; do [ ! -e "$work/$folder" ] || own+=("$work/$folder"); done
if [ ${#own[@]} -gt 0 ]; then
  if find "${own[@]}" -path '*/node_modules' -prune -o -type f \( -name '.env*' -o -name '*.pem' -o -name '*.key' -o -name '*.p12' \
      -o -name '*.keystore' -o -name 'google-services.json' -o -name '*service-account*' -o -path '*/secrets/*' \) -print | grep .; then
    echo "FAIL: $name holds files that look secret"; exit 1
  fi
  if grep -rlE --exclude-dir=node_modules -e '-----BEGIN [A-Z ]*PRIVATE KEY-----[^"`]*[A-Za-z0-9+/]{40}' -e 'AKIA[0-9A-Z]{16}' "${own[@]}"; then
    echo "FAIL: $name holds a key"; exit 1
  fi
fi
if docker image inspect "$tag" --format '{{range .Config.Env}}{{println .}}{{end}}' | grep -E '(PASSWORD|SECRET|TOKEN|PRIVATE_KEY)=.'; then
  echo "FAIL: $name has a secret setting"; exit 1
fi

if [ "$name" = web ] || [ "$name" = admin ]; then
  docker run -d --rm --name "try-$name" -p 127.0.0.1:3999:3999 --read-only --tmpfs /tmp --tmpfs /app/.next/cache -e PORT=3999 \
    -e APP_ORIGIN=http://localhost:3999 -e GATEWAY_URL=https://api-gateway:8080 -e STORAGE_ORIGIN=http://localhost:9480 \
    -e OIDC_ISSUER=https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_vpSKW3G8p -e OIDC_CLIENT_ID=none "$tag" >/dev/null
  for _ in $(seq 30); do curl -sf -o /dev/null http://127.0.0.1:3999/ && ok=1 && break; sleep 1; done
  [ "${ok:-}" ] || { docker logs "try-$name"; docker stop "try-$name" >/dev/null; echo "FAIL: $name does not answer"; exit 1; }
  docker stop "try-$name" >/dev/null
fi
echo "PASS: $name, $(docker image inspect "$tag" --format '{{.Size}}') bytes"
