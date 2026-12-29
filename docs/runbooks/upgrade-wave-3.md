# Upgrade the development stack to Wave 3

For the running Compose project `circleup`, folder `C:\circleup1`. **Needs Pranesh's approval before it starts.**

| | |
| --- | --- |
| From | `bfb6e65` |
| To | The head of `release/v1.0.0` with PRs #22 to #29 (`29182f0`) or later |
| Database changes | Four new migrations, all numbered 0003: Expense, Event, Notification, Call |
| New in the stack | `object-storage-edge` on `127.0.0.1:9480`, for photos in the browser. A certificate and a secret for LiveKit |
| Web app | New image and the new setting `STORAGE_ORIGIN` |
| Unchanged | PostgreSQL, Redis, RabbitMQ, their settings, and existing secrets and certificates |
| Optional | LiveKit, see the end |

Follow the **Rules** and set the shell up as in [the upgrade before Wave 2](upgrade-before-wave-2.md), but include the storage edge from
now on:

```sh
dc() { docker compose --env-file .env -f infra/compose/compose.yaml -f infra/compose/storage-browser.yaml "$@"; }
```

## 1. Before, and backup

Do steps 1 and 2 of that upgrade with these differences:

- Tag the images, including `circleup-web:local`, as `before-wave-3-update`. All earlier `before-...` tags stay.
- Name the backup folder `...-before-wave-3-update`.
- Also run `dc start redis rabbitmq` after their volumes are saved.

Prove that the dumps can be restored into a throwaway PostgreSQL **before** step 3. The rollback depends on them.

## 2. Code, secrets and images

```sh
git status --short                                   # must be empty
git fetch origin && git switch release/v1.0.0 && git merge --ff-only origin/release/v1.0.0
find infra/compose/secrets -type f ! -name manifest.json -exec sha256sum {} + | sort > /tmp/secrets-before
node scripts/infra/bootstrap-secrets.mjs             # adds LiveKit's certificate and secret
sha256sum -c --quiet /tmp/secrets-before && echo "existing secrets unchanged"; rm /tmp/secrets-before
for s in $services api-gateway; do dc --profile services build $s || break; done
docker build -f tests/e2e/mvp/Dockerfile -t circleup-web:local .
```

Stop here if an existing secret has changed. Build one image at a time. `compose.yaml` does not say where images come from, so never
start a service whose image was not built: Docker would ask Docker Hub for it.

## 3. Migrations and services

```sh
jobs=$(for s in $services; do echo $s-migrate; done)
dc --profile migrate up -d --no-build --force-recreate $jobs
for j in $jobs; do echo "$j $(docker wait circleup-$j-1)"; done       # every one 0; stop here if not
dc --profile services up -d --no-build --wait --wait-timeout 240
```

Then replace the web app. Rename the old container instead of deleting it (`docker rename circleup-web circleup-web-before-wave-3`), and
switch its automatic restart off (`docker update --restart no circleup-web-before-wave-3`). Start the new one as in step 5 of
[the local runbook](mvp-local.md), with one more setting: `-e STORAGE_ORIGIN=http://localhost:9480`.

## 4. Accept

| Check | Expected |
| --- | --- |
| `dc --profile services ps` | The 14 containers from before `healthy`, and `object-storage-edge` running |
| Rows of the tables that existed before | The same as before |
| Published ports | `127.0.0.1:3000` (web app) and `127.0.0.1:9480` (photos), nothing else |
| Logs of all containers | No error, no password, no coordinate |
| In the browser, with a real account (Pranesh) | Sign in, open a group, upload and open a photo, add an expense and settle it, sign out |

Open the web app as `http://localhost:3000`. From `127.0.0.1` photos do not load, because it is another origin.

Without provider accounts no email, SMS or push message is sent. Calls answer `UNAVAILABLE` without LiveKit.

## LiveKit (optional)

The web app has no call screens yet, so nothing needs it before CU-117. Then add `-f infra/compose/livekit.yaml`, and follow
[its README](../../infra/livekit/README.md). The first build takes about six minutes on this computer.

## Roll back

The old services were never tested with the new tables. So go back with the backup, after asking Pranesh: **everything written since the
backup is lost.** Stop the services, restore the eight dumps, set the images back to `before-wave-3-update`, switch the folder to
`bfb6e65`, start the services, and start the old web container again under its old name. Remove `object-storage-edge` with
`dc rm --stop object-storage-edge`. The new certificate and secret may stay. Before the migrations have run, setting back the images and
the folder is enough.

## Not tested

This sequence with the development data. CI proves that the migrations run from an empty database and that the whole stack starts.
