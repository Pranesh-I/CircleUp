# Upgrade the development stack to Wave 2

For the running Compose project `circleup`, folder `C:\circleup1`. **Needs Pranesh's approval before it starts.**

| | |
| --- | --- |
| From | `583778c` |
| To | The head of `release/v1.0.0` with PRs #18 to #21 (`d6869ac`) or later |
| Database changes | Eight new migrations: Group 0005 to 0009, Identity 0005, Location 0003, Media 0003 |
| New in the stack | The container `location-worker` |
| Unchanged | PostgreSQL, Redis, RabbitMQ, object storage and their settings; secrets and certificates; the web app |

Follow the **Rules** and set the shell up as in [the previous upgrade](upgrade-before-wave-2.md). Build one image at a time.

## 1. Before, and backup

Do steps 1 and 2 of the previous upgrade with these differences:

- Tag the images `before-wave-2-update`. The tags `before-wave-2`, `before-gate` and `before-release-v1` stay as they are. The web image
  does not change.
- Name the backup folder `...-before-wave-2-update`.
- Also run `dc start redis rabbitmq` after their volumes are saved.

Prove that the dumps can be restored into a throwaway PostgreSQL **before** step 3. The rollback depends on them.

## 2. Code and images

```sh
git status --short                                   # must be empty
git fetch origin && git switch release/v1.0.0 && git merge --ff-only origin/release/v1.0.0
for s in $services api-gateway; do dc --profile services build $s || break; done
```

`location-worker` runs from Location's image and needs no build.

## 3. Migrations and services

```sh
jobs=$(for s in $services; do echo $s-migrate; done)
dc --profile migrate up -d --no-build --force-recreate $jobs
for j in $jobs; do echo "$j $(docker wait circleup-$j-1)"; done       # every one 0; stop here if not
dc --profile services up -d --no-build --wait --wait-timeout 240
docker start circleup-web
```

## 4. Accept

| Check | Expected |
| --- | --- |
| `dc --profile services ps` | 14 containers `healthy`: three data stores, object storage, eight services, `location-worker`, the gateway |
| Rows of the tables that existed before | The same as before, except messages that Group has now read |
| Queue `group-svc.audit.recorded` | Empty: Group reads and stores the waiting message, which is expected |
| Published ports | Only `circleup-web` on `127.0.0.1:3000` |
| Logs of all containers | No error, no password, no coordinate |
| In the browser: sign in, open a group, sign out | Works. This is Pranesh's part, with a real account |

The web app has no pages for location and photos yet. They can be used only through the API.

## Roll back

The old services were never tested with the new tables. So go back with the backup, after asking Pranesh: **everything written since the
backup is lost.** Stop the services, restore the eight dumps, set the images back to `before-wave-2-update`, switch the folder to
`583778c`, and start the services. Before the migrations have run, setting back the images and the folder is enough.

## Not tested

This sequence with the development data. CI proves that the migrations run from an empty database and that the whole stack starts.
