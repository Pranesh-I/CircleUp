# Upgrade the development stack to the Wave 2 prerequisites

For the chat that looks after the running stack: Compose project `circleup`, folder `C:\circleup1`.

| | |
| --- | --- |
| From | `b7c20e0` (Gate) |
| To | `583778c6fd338896515591c5f9191fb644ea5906` on `release/v1.0.0`, with PRs #14, #15 and #16 |
| Moves folder | `circleup-postgres-1` still mounts its password from `C:\CircleUp`. Step 5 recreates it from `C:\circleup1`; the password is the same |
| Restarts | Everything: PostgreSQL, Redis, all eight services, the gateway and the web app. Everybody is signed out |
| Database changes | None. There is no new migration |
| New in the stack | Certificates `postgres`, `redis`, `object-storage`; six secret files; TLS for PostgreSQL and Redis; Redis users; `object-storage` with volume `circleup_object_storage_data` |

Commands are for Git Bash in `C:/circleup1`. Set this once per shell:

```sh
cd C:/circleup1
export MSYS_NO_PATHCONV=1
dc() { docker compose --env-file .env -f infra/compose/compose.yaml "$@"; }
services="identity-svc group-svc expense-svc location-svc media-svc call-svc event-svc notification-svc"
```

**Rules.** Never use `down -v`, `docker volume rm` or `docker system prune`. Never read or requeue the message in
`group-svc.audit.recorded`. Do not print passwords, `.env` or `apps/web/.env.local`. Stop and ask Pranesh if a step fails twice or the
data differs. Run the project `circleup` only from `C:\circleup1`: other folders have other passwords for the new accounts.

## 1. Before

```sh
git status --short                          # must be empty
docker ps -a --filter label=com.docker.compose.project=circleup --format '{{.Names}} {{.Status}} {{.Image}}'
dc exec -T rabbitmq rabbitmqctl -q list_queues -p circleup name messages      # write the numbers down
for s in $services api-gateway; do docker tag $(docker inspect circleup-$s-1 --format '{{.Image}}') circleup/$s:before-wave-2; done
docker tag $(docker inspect circleup-web --format '{{.Image}}') circleup-web:before-wave-2
docker images --format '{{.Repository}}:{{.Tag}}' | grep -c ':before-wave-2$'                # 10
```

Keep the tags `before-gate` and `before-release-v1` and the older backups.

## 2. Stop writing, then back up

```sh
docker stop circleup-web
dc --profile services stop $services api-gateway
backup="C:/Users/Pranesh/circleup-backups/$(date +%Y%m%d-%H%M%S)-before-wave-2"; mkdir -p "$backup"
pg() { docker exec circleup-postgres-1 sh -c "PGPASSWORD=\"\$(cat /run/secrets/postgres_password)\" $*"; }
for d in identity group expense location media call event notification; do
  pg pg_dump -h 127.0.0.1 -U circleup_admin -Fc ${d}_db > "$backup/${d}_db.dump" || echo "FAILED $d"
done
pg pg_dumpall -h 127.0.0.1 -U circleup_admin --roles-only > "$backup/roles.sql"
dc stop redis rabbitmq
pgimage=$(docker inspect circleup-postgres-1 --format '{{.Config.Image}}')
for v in redis_data rabbitmq_data; do
  docker run --rm --network none --entrypoint tar -v circleup_$v:/from:ro "$pgimage" -C /from -cf - . > "$backup/$v.tar"
done
(cd "$backup" && sha256sum * > SHA256SUMS && ls -l)
```

Count the rows of every table and prove that the dumps can be restored into a throwaway PostgreSQL, as for the earlier
backups. The folder holds personal data and password hashes: do not copy, commit or show it.

## 3. Code, secrets and certificates

```sh
git fetch origin && git switch release/v1.0.0 && git merge --ff-only 583778c6fd338896515591c5f9191fb644ea5906
find infra/compose/secrets -type f ! -name manifest.json -exec sha256sum {} + | sort > /tmp/secrets-before
node scripts/infra/bootstrap-secrets.mjs
sha256sum -c --quiet /tmp/secrets-before && echo "existing secrets unchanged"; rm /tmp/secrets-before
ls infra/compose/secrets infra/compose/secrets/pki/runtime
```

Expected additions: `location_svc_redis_password.txt`, `location_worker_redis_password.txt`, `redis_health_password.txt`,
`object_storage_password.txt`, `media_svc_storage_password.txt`, `identity_svc_contact_reference_key.txt`, and the folders `postgres`,
`redis` and `object-storage` under `pki/runtime`. `manifest.json` gets their fingerprints. The CA stays the same.
`.env` needs no new value.

From here on, finish or roll back without a long pause. The data stores mount scripts from this folder, so an old container
that restarts now would read the new ones.

## 4. Build

One at a time, because memory is short. All services change, because the shared database library does. Old images do
not work with the new Compose file, and new ones not with the old file.

```sh
for s in $services api-gateway; do dc --profile services build $s || break; done
docker build -f tests/e2e/mvp/Dockerfile -t circleup-web:local .     # the sign-out code changed
docker pull $(grep -o 'cgr.dev/chainguard/minio@sha256:[0-9a-f]*' infra/compose/compose.yaml)
```

## 5. Data stores, then check them

```sh
dc up -d --wait --wait-timeout 180 postgres redis rabbitmq
pg() { dc exec -T postgres sh -c "PGPASSWORD=\"\$(cat /run/secrets/postgres_password)\" psql -h 127.0.0.1 -U circleup_admin -d postgres -Atc \"$1\""; }
pg "show ssl"                                                         # on
pg "show hba_file"                                                    # /etc/circleup/pg_hba.conf
pg "select count(*) from pg_hba_file_rules where error is not null"   # 0
dc exec -T redis sh /etc/circleup/redis-healthcheck.sh; echo $?       # 0: TLS and the health user work
dc exec -T redis sh -c 'timeout 5 redis-cli -p 6379 ping'; echo $?    # an error: no plaintext
dc exec -T redis sh -c 'REDISCLI_AUTH="$(cat /run/secrets/redis_password)" redis-cli --no-auth-warning --user circleup_bootstrap --tls --cacert /run/secrets/redis_ca_cert --sni redis -h redis ACL USERS'
```

The last command lists `circleup_bootstrap`, `circleup_health`, `default` (switched off), `location-svc` and `location-worker`. `pg_hba.conf` and the
Redis users come from the repository at every start. Nothing has to be created in the volumes, and the provisioning scripts for
databases and the broker are not needed.

## 6. Migration jobs, services and object storage

```sh
jobs=$(for s in $services; do echo $s-migrate; done)
dc --profile migrate up -d --no-build --force-recreate $jobs
for j in $jobs; do echo "$j $(docker wait circleup-$j-1)"; done       # every one 0. They also prove TLS for the migrators
dc --profile services up -d --no-build --wait --wait-timeout 240
node scripts/infra/provision-object-storage.mjs                       # twice: the bucket and Media's account
node scripts/infra/provision-object-storage.mjs
dc --profile services ps
```

`storage-browser.yaml` (port 9480) is not needed yet: Media has no upload before Wave 2. `location-worker` stays off: its program
comes with CU-070.

## 7. Web app

Sign-out changed, so start the new image. Remove the stopped container only now; its image is kept as `before-wave-2`.

```sh
client=$(sed -n 's/^COGNITO_WEB_CLIENT_ID=//p' .env | tr -d '\r')
docker rm circleup-web
docker run -d --name circleup-web --restart unless-stopped --network circleup_edge_net -p 127.0.0.1:3000:3000 \
  --cap-drop ALL --security-opt no-new-privileges:true --memory 768m \
  --mount type=bind,source=C:/circleup1/infra/compose/secrets/pki/runtime/ca.crt,target=/run/ca.crt,readonly \
  -e NODE_EXTRA_CA_CERTS=/run/ca.crt -e APP_ORIGIN=http://localhost:3000 -e GATEWAY_URL=https://api-gateway:8080 \
  -e OIDC_ISSUER=https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_vpSKW3G8p -e OIDC_CLIENT_ID=$client \
  circleup-web:local npx next start --hostname 0.0.0.0 --port 3000
```

## 8. Accept

| Check | Expected |
| --- | --- |
| `dc --profile services ps` | 12 containers `healthy`: three data stores, eight services, the gateway. `object-storage` too |
| `pg "select a.usename, s.ssl, count(*) from pg_stat_activity a join pg_stat_ssl s using (pid) where a.client_addr is not null group by 1, 2"` | `t` in every row |
| `dc exec -T location-svc python -m location_svc.redis_client` | `redis answers` |
| Rows of every table | The same as before |
| Queues and messages | The same as before, with one message in `group-svc.audit.recorded` if it was there |
| Published ports | Only `circleup-web` on `127.0.0.1:3000` |
| Logs of all containers | No error, no password |
| In the browser: sign in, open a group, sign out | Works. This is Pranesh's part, with a real account |

**Useful for WEB-2.** After the sign-out, look for `token_revocation_failed` in `docker logs circleup-web`. No entry means that Cognito
accepted the revocation. Only a refused use of the old refresh token would prove it, so the defect stays open.

## Roll back

Possible at any step. Data written after the upgrade stays, because both versions use the same tables.

```sh
docker rm -f circleup-web
dc --profile services stop
dc --profile services rm -f object-storage                            # its volume stays
git switch --detach b7c20e0
for s in $services api-gateway; do docker tag circleup/$s:before-wave-2 circleup/$s:dev; done
docker tag circleup-web:before-wave-2 circleup-web:local
dc --profile services up -d --no-build --force-recreate --wait --wait-timeout 240
```

Then start the web app as in step 7. The new secret files, certificates and the storage volume may stay; the old version ignores them.
Restore the dumps only if data is damaged, and only after asking Pranesh: it discards everything written since.

## What was tested

- CI: old volumes with synthetic data go to TLS and back (`verify-private-data.mjs`), the whole stack from empty (`verify-stack.mjs`),
  and object storage. On this computer: the checks of step 5 and the provisioning of step 6, in a separate project.
- **Not tested:** this whole sequence with the development data. That is why the backup comes first.

## Known limits after the upgrade

- Certificates expire on 21 January 2027 (older ones) and 30 days after today's run (new ones). Nothing renews them.
- WEB-1 (sign-in timeout) and WEB-2 (revocation) are open. A sign-in may fail once with `OAUTH_TIMEOUT`; try again.
- Browser tests on this computer fail now and then for an unknown reason; in CI they pass.
