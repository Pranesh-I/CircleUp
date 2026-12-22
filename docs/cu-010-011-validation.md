# CU-010 and CU-011 validation record

Executed locally on 22 December 2026 against commit `336d537` plus working-tree
changes. Existing owner changes to AWS documentation/configuration were retained.
The task scope comes from the owner's supplied checklist: confirm LiveKit and
Android/iOS build access/missing provider credentials; generate an offline local
CA and unique service certificates, mount secrets and test an mTLS handshake.

## CU-010: access confirmed; mobile provider access blocked

| Check | Result | Evidence / boundary |
| --- | --- | --- |
| LiveKit backend credentials | PASS | Owner supplied configuration saved only in ignored `.env.livekit`; current-user Windows ACL applied; values suppressed |
| Authenticated server API | PASS | Official `livekit-api==2.1.0`, Windows Python 3.12 virtual environment; dependencies locked |
| Room create/list | PASS | Unique temporary room created; exact filtered list contained it before deletion |
| Room-scoped participant token | PASS | Official SDK generated a 60-second join token; no publishing/admin grant; token never printed or persisted |
| Room cleanup | PASS | The same test room deleted; filtered list confirmed absence |
| Previous room-list failure | RESOLVED | Independent rerun above passed; original failure cause remains unknown |
| Android local tools | PASS | Node 22.18.0, npm 10.9.3, Temurin Java 17.0.18, ADB 37.0.0; SDK platforms 34/35/36/36.1 and build-tools 35.0.0/36.0.0 present |
| Android licenses/device | PARTIAL | License files present; no connected device listed; no independent license acceptance review |
| Mobile project/build | NOT RUN | `apps/mobile` has no application/package manifest; no app scaffold or native build requested by these access tasks |
| Expo/EAS access | MISSING | Owner explicitly confirmed Android local only, no Expo/Apple access yet; CLIs absent from PATH |
| iOS build/signing access | BLOCKED | Windows has no local Xcode route; no Expo/Apple access, owner-confirmed |
| RTC/media and full application login/call admission | NOT RUN | Prior owner-reported RTC outcomes retained in the LiveKit guide; this rerun exercises server access only |

The CU-010 access inventory and missing-credentials report are complete. This is
**not** confirmation that both Android and iOS builds can currently run. To clear
the iOS readiness blocker, the owner needs a Mac/Xcode signing route or approved
Expo/EAS access with the relevant Apple signing permissions. No paid account,
cloud build or app-store enrollment was created. For EAS physical-device iOS
builds, see [Expo's account permissions](https://docs.expo.dev/app-signing/apple-developer-program-roles-and-permissions/)
and [device-build setup](https://docs.expo.dev/tutorial/eas/ios-development-build-for-devices/).

Repeatable commands and detailed boundaries are in
[LiveKit development access](livekit-development.md). Credentials shared in chat
should be rotated through the owner-controlled provider console; that rotation
was not performed by this task.

## CU-011: complete local implementation and verification

| Check | Result | Evidence |
| --- | --- | --- |
| Offline local CA | PASS | Local OpenSSL generation; encrypted RSA-3072 signing key; no signing network endpoint or host trust-store change |
| Unique workload certificates | PASS | 12 separate leaf keys/certificates: eight domains, gateway, location worker, RabbitMQ and infrastructure verifier |
| Certificate correctness | PASS | Strict chain/purpose/time checks, key matches, unique public keys, DNS/URI SANs and public fingerprint manifest |
| Existing-secret preservation | PASS | PostgreSQL, Redis and RabbitMQ passwords validated and preserved; repeat generation preserves valid PKI |
| Windows secret-file protection | PASS | Native ACL readback confirmed protected, owner-only access on the private provider file and PKI directory |
| Eight-service secret mounts | PASS | Each running probe mounted only its own certificate/key and public CA, read-only; no authority key/passphrase mount |
| Eight-service mTLS | PASS | Gateway client successfully authenticated each server at its registered private port |
| Eight-service negative checks | PASS | Missing client cert, untrusted client, wrong server trust anchor, wrong server DNS, unauthorized trusted URI and plaintext all rejected/denied |
| Probe isolation/cleanup | PASS | Separate internal network, no published ports/data volumes; containers/network removed after testing |
| RabbitMQ required mTLS | PASS | CA-issued server identity; trusted client certificate required in addition to existing password/vhost authentication |
| Broker negative checks | PASS | Missing/untrusted certificates and invalid/default passwords rejected; server trust/hostname checks retained |
| Durable publish/consume | PASS | Publisher-confirmed persistent message consumed/acknowledged; temporary queues removed |
| Restart persistence | PASS | Redis key and RabbitMQ durable message survived deliberate recreation and were cleaned up |
| Existing topology/regression | PASS | Private network/unpublished ports retained; unauthorized bridge DNS/direct-IP access denied; PostgreSQL local/cross-container SQL and wrong-password rejection passed; its original healthy container/volume retained |
| Credential-free broker/cache metadata/logs | PASS | Existing verifier scanned metadata/logs in memory against local password values without printing them |
| CI coverage | IMPLEMENTED, REMOTE NOT RUN | New `mtls-transport-checks` workflow repeats generated-certificate/probe tests without provider credentials |
| Repository checks | PASS | Smoke/Bash checks, JavaScript syntax, Python compilation, both Compose models, whitespace, local Markdown links and scan for supplied credentials/private keys in changed files |

Commands executed:

```powershell
node scripts/infra/bootstrap-secrets.mjs
node scripts/infra/pki.mjs validate
docker compose -f infra/compose/compose.yaml config --quiet
docker compose -f infra/compose/compose.yaml up -d --no-deps rabbitmq
node scripts/infra/verify-mtls.mjs
node scripts/infra/verify-infrastructure.mjs --recreate
node scripts/providers/check-mobile-access.mjs
.venv/Scripts/python.exe scripts/providers/check-livekit.py --env-file .env.livekit --room-lifecycle
```

The first probe run caught a missing authority-key-identifier extension under
Python 3.13's strict TLS policy. The generator now explicitly issues subject and
authority key identifiers; strict validation stayed enabled and the final suite
passed. Initial development test PKIs were replaced before final verification;
existing user passwords/volumes were not replaced.

Service probes demonstrate transport trust and a URI authorization example.
CU-012 still owns actual shared Python gRPC servers, dependency pins and health
checks; domain actor/job authorization remains future work. No production PKI,
runtime revocation system, T-01 through T-11 acceptance, commit, push, deployment
or remote CI success is claimed. See [the mTLS operating guide](local-mtls.md).

## CI Linux ownership correction

The first GitHub mTLS run failed because Linux-generated private keys belonged
to the runner (0600) while the probes ran as UID 0 with all capabilities dropped.
A stopped probe disappeared from `compose ps -q`, producing the secondary
`invalid container name or ID: value is empty` error. Windows bind-mount behavior
had hidden this portability bug during the initial local verification.

The verifier now supplies the invoking Linux UID/GID to every probe, waits for
healthy server listeners, and inspects stopped containers safely. Probe status
and startup logs are captured before cleanup on failure. Private-key permissions,
capability restrictions, TLS verification and certificate policies are preserved.
A new CI regression reproduces both the failure and the owner-UID fix using a
Linux volume; it does not depend on the host's bind-mount permission behavior.
