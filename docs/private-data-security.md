# Private data security (CU-053)

How PostgreSQL, Redis and RabbitMQ are protected, what each workload may do, and how to move an existing stack to
this configuration and back. Everything here is local Compose; nothing is deployed.

## Who may connect

| Store | Transport | Sign-in | Limits |
| --- | --- | --- | --- |
| PostgreSQL | TLS 1.2 or newer. Clients use `verify-full`: CA and server name are checked | SCRAM password, one role per service and one per migration job | [pg_hba.conf](../infra/compose/runtime/pg_hba.conf): each role only to its own database. The administrator only from inside the container |
| Redis | TLS 1.2 or newer, no plaintext port. Clients check CA and server name | ACL user and password per workload | [redis-entrypoint.sh](../infra/compose/runtime/redis-entrypoint.sh): listed commands, keys and channels only |
| RabbitMQ | AMQPS with client certificates (CU-011) | One user per service (CU-016) | [Broker access](domain-events.md#broker-access) |

PostgreSQL and Redis do not ask for a client certificate. The architecture asks for server verification and scoped
accounts, and the managed Redis planned for production has no client certificates.

| Redis user | May | May not |
| --- | --- | --- |
| `location-svc` | Append samples, remember accepted ones, read and write latest positions, publish and receive changes | Read, confirm or trim the queue |
| `location-worker` | Read, claim, confirm and trim the queue, write latest positions, publish changes, start the file rewrite | Append samples; delete a consumer, because that would drop its open samples |
| `circleup_health` | `PING` | Everything else |
| `circleup_bootstrap` | Everything, for administration by hand | No workload has its password |

No workload may run scripts, `CONFIG`, `KEYS`, `FLUSHALL` or any other administrative command. Other services get no Redis
user until they need one.

**Secrets.** Each container mounts only its own files. New files: `location_svc_redis_password.txt`,
`location_worker_redis_password.txt`, `redis_health_password.txt` and the certificates `postgres` and `redis`.
`node scripts/infra/bootstrap-secrets.mjs` creates what is missing and changes nothing that exists.

## Timeouts and retries

| Connection | Connect | One operation | Retries |
| --- | --- | --- | --- |
| Service to service (gRPC) | Within the call's limit | 5 s | Reads only, 3 tries in total, within the same 5 s |
| PostgreSQL | 5 s | 10 s per statement, 3 s wait for a free connection | None. A broken pooled connection is replaced before use |
| Redis | 2 s | 5 s | 2 after a lost connection or timeout, 0.1 to 1 s apart. Not after an error from Redis |
| RabbitMQ | 10 s | See [events](domain-events.md) | Unsent events stay in the outbox |

## Location data in Redis

**An accepted sample is not lost silently.**

- Redis writes and flushes to disk before it answers (`appendfsync always`). After a crash the sample is still there.
- Memory is limited to 192 MB. When it is full, Redis refuses new data and deletes nothing (`noeviction`). The service
  must answer "unavailable" and the client sends again. The worker can still empty the queue.
- 192 MB hold roughly 300,000 samples of 300 bytes. That is about 25 minutes without a worker at the target of 1,000 people
  sharing every 5 seconds. This is calculated, not load tested.
- Lost anyway: data on a failed disk. There is one Redis, with no replica or backup.

**Coordinates are protected** by TLS, the ACL above, a private network and an unpublished port. **They are not encrypted on
disk by CircleUp**: the volume `redis_data` contains them in plain form. Whoever controls Docker on the computer can read them.

**Trimming.** Two Redis defaults would keep trimmed coordinates in Redis's files, so the configuration changes them:

- Redis frees a block of stream entries only when all of them are deleted. `stream-node-max-entries 1` frees each one
  at once. It costs about twice the memory per sample.
- Deleted entries stay in the AOF file until it is rewritten. Redis does that by itself after 1 MB and 50 % growth, which may
  take long on a quiet system. The worker therefore starts it (`BGREWRITEAOF`).

**This is not secure erasure.** The test proves one thing: after a rewrite, the current AOF files no longer contain the text of a
trimmed sample. It does not search memory, free disk blocks or copies. Redis deletes the old file without overwriting it, so
its blocks may be recoverable from the disk, Docker's virtual disk, a swap file or a volume backup until they are reused.
Protection against that needs disk encryption, which this change does not provide.

### What Location must do

The [Wave 2 rule](status/wave-2-prompts.md#track-b-ccircleup2-featlocation) is: raw coordinates are gone within 1 hour of stop or
expiry. Redis cannot enforce these points; CU-069 to CU-074 must build and test them.

1. Use `location_svc.redis_client`. Keys: `loc:ingest`, `loc:dedup:*`, `loc:latest:*`. Channel: `loc:fanout:*`. Consumer group: `loc-persist`.
2. Accept a sample with `WATCH` on its dedup key, then `SET` and `XADD` in one transaction. Scripts are not allowed.
3. Never use `MAXLEN` or `MINID` with `XADD`: it would delete samples nobody has stored.
4. The worker confirms (`XACK`) after the PostgreSQL commit, then trims with `XTRIM loc:ingest MINID <oldest open ID>` and never beyond it.
5. The worker runs `BGREWRITEAOF` after trimming, often enough for the 1 hour, for example every 15 minutes.
6. Give every `loc:dedup:*` and `loc:latest:*` key an expiry. No coordinates in dedup keys or logs.
7. Block for less than 5 seconds in `XREADGROUP`. Make every write safe to repeat, because the client retries.
8. When Redis refuses or does not answer, tell the client. Never report the sample as accepted.

**`location-worker` in Compose.** Its program `location_svc.worker` comes with CU-070. Until then the service has its own profile, so
that no ordinary start tries to run it. CU-070 then needs one approved Compose change: the profile becomes `services`.
Its health check asks whether Redis answers; it does not prove that the worker makes progress.

## Verify

```bash
node scripts/infra/verify-private-data.mjs                     # real servers, both workloads, refusals, full memory, upgrade, rollback
node scripts/infra/verify-databases.mjs --project <project>    # every role against every database; needs a running PostgreSQL
node scripts/infra/test-pki.mjs                                # adding certificates changes nothing that exists
```

The first and the last use temporary projects or folders. CI runs all three.

## Move an existing stack to this configuration

Not done for the development stack: it needs its own approval, because PostgreSQL, Redis and all services restart.

1. Back up the databases. Keep the images in use under another tag.
2. In the folder that runs the stack: update the code, then run `node scripts/infra/bootstrap-secrets.mjs`. It adds the new files.
   All folders that use the same stack need the same new secrets.
3. Build the images. The database settings are new, so **old service images cannot be used with the new Compose file**:
   they cannot find the CA and refuse to connect.
4. Recreate everything together with `docker compose -f infra/compose/compose.yaml --profile services up -d --wait`.
   Volumes are kept. PostgreSQL's own files are not changed; the access rules are mounted.
5. Check `docker compose ps`, then sign in to the web app.

**Rollback.** Go back to the earlier code and images and run the same command. The volumes work with both configurations;
`verify-private-data.mjs` proves this with synthetic data. The new secret files and certificates can stay.

## Remaining limits

- **Disk encryption:** CircleUp does not encrypt the Redis or PostgreSQL volumes. Without encryption of the computer's disk,
  whoever has the disk can read them. There is no replica or backup of Redis.
- **Performance:** Redis flushes every write to disk, and one stream entry per block costs about twice the memory. Neither was
  load tested; the capacity above is calculated.
- **Location retention:** nothing trims, expires or rewrites by itself yet. The 1 hour rule is unmet until CU-069 to CU-074 build
  and test it, and even then it covers Redis's current files and the database, not the erasure of disk blocks.
- **Certificate renewal:** certificates last 30 days and nothing renews them or warns. Those of the development stack expire on
  21 January 2027. `pki.mjs` adds missing ones but does not replace expired ones; after that date connections fail.
- **Upgrade test:** upgrade and rollback were tested only on small, new volumes with synthetic data, not on the development
  volumes or a copy of them. Back up before moving that stack.
- Someone with Docker access can read secrets, volumes and memory.
- Passwords are not rotated automatically. For PostgreSQL and RabbitMQ replace the file and run the provisioning script;
  for Redis replace the file and restart it.
- The disposable database of `scripts/test/run.mjs` has no TLS. It holds only synthetic data on its own network.
