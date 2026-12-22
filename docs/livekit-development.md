# LiveKit development access and mobile builds (CU-010)

Status: LiveKit server access independently verified on 22 December 2026 using
owner-supplied development credentials. The previously failing room-list check
now passes before and after cleanup. Android local tooling is available; the
owner confirmed **Android local only, no Expo/Apple access yet**. CU-010's access
inventory is complete, with iOS/Expo build access explicitly blocked. No mobile
app or native build is part of this access check.

## Executed CU-010 access check

The official `livekit-api==2.1.0` SDK passed authenticated room listing,
creation of one uniquely named temporary room, filtered presence before cleanup,
60-second room-scoped participant-token generation, deletion and filtered absence
after cleanup. No room/token/credential value is included in this record.
The original owner-reported room-list failure is resolved by this independent
rerun; its historical cause was not established. RTC/media quality and app
admission tests remain separate follow-up work.

Private configuration is in ignored `.env.livekit`, restricted to the current
Windows account. Keys are not added to `.env.example`, client apps or Git.
The supplied credentials have appeared in chat; rotate them in the provider
console after this development check and update the ignored backend file.
No provider key rotation or account provisioning was performed.

Repeat from the repository root (with valid private credentials):

```powershell
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r scripts/providers/requirements.lock.txt
# Read-only authenticated API check.
.venv/Scripts/python.exe scripts/providers/check-livekit.py --env-file .env.livekit
# Explicitly creates/lists/deletes only its own uniquely named temporary room.
.venv/Scripts/python.exe scripts/providers/check-livekit.py --env-file .env.livekit --room-lifecycle
node scripts/providers/check-mobile-access.mjs
```

The lock records the tested Windows/Python 3.12 dependency set. The access script
uses the official SDK, keeps tokens in memory, suppresses exception details that
could contain credentials, and performs room cleanup in `finally`. It does not
implement the future Call Service or prove RTC publish/subscribe. See the
[combined evidence and blocker record](cu-010-011-validation.md).

Follow [ADR-005/008](adr/README.md), the
[network and port registry](compose-network-and-ports.md),
[V1 business rules](requirements/business-rules-v1.md) and
[mobile/acceptance scope](requirements/mvp-v1.md). Existing CU-008 local runtimes
and [CU-009 AWS configuration](aws-development.md) remain unchanged.

## Existing provider and reported evidence

| Item | Owner-reported value / result | Status |
| --- | --- | --- |
| LiveKit Cloud project | `circleup-dev` | Existing project; no provisioning by this task |
| Analytics data region | EU Frankfurt | Reported setting; RTC routing/region pinning not verified |
| Build plan | 100 concurrent participants | Reported project limit, not measured capacity |
| Development API credentials | Dedicated development credentials created | Reported; no key or secret supplied/read/stored by this task |
| Server API | Authentication and connectivity succeeded | Reported PASS |
| Room creation and cleanup | Both succeeded | Reported PASS; no raw logs/resource names supplied |
| Room-scoped JWT | Generation succeeded | Reported PASS; no JWT retained |
| RTC participant | Authentication, connection and disconnection succeeded | Reported PASS |
| Initial room-list assertion | Initially failed | Resolved by the independent CU-010 API rerun above; original cause unknown |
| WebRTC network-interface/STUN/TURN warnings | Non-fatal warnings occurred | Reported WARN; transport/media impact not verified |
| Audio/video publication and reception | No verified evidence supplied | NOT RUN / unverified |
| Eight-person stable call, latency and mobile builds | No verified evidence supplied | NOT RUN |

The Build plan's participant concurrency is across rooms, not CircleUp's per-call
admission policy. Keep the approved defaults of eight seats per call and 3,600
seconds, with server-side rule enforcement and active revocation. A 100-participant
project limit neither implements those rules nor proves the 500-call/4,000-call-
participant load target. No quota increase, upgrade, chargeable test, recording,
egress service or other paid resource is authorized here.
[LiveKit's quota reference](https://docs.livekit.io/deploy/admin/quotas-and-limits/)
describes the provider limit separately from application policy.

Frankfurt is recorded specifically as the **analytics data region**. It is not
evidence of media/signaling location, all-data residency, or region pinning.
Confirm provider routing, required region controls and pilot/privacy suitability
before claiming those properties or closing OPEN-13/OPEN-14. Region controls are
a separate [LiveKit configuration](https://docs.livekit.io/deploy/admin/regions/region-pinning/).

## Environment and secure credentials

[.env.example](../.env.example) adds only these placeholders:

| Variable | Example | Intended consumer |
| --- | --- | --- |
| `LIVEKIT_URL` | `wss://replace-with-project-host.invalid` | Backend connection configuration; approved URL may also be provided to clients |
| `LIVEKIT_API_KEY` | Empty | Backend server SDK only |
| `LIVEKIT_API_SECRET` | Empty | Backend server SDK/signing only |

The `.invalid` hostname is deliberately non-routable. Copy the actual project URL
from the owner's dashboard into ignored local backend configuration; never guess
it from the project display name. The access check uses owner-supplied credentials from the ignored backend file; it does not rotate keys.
The example is not automatically loaded by PowerShell, Compose or future apps.
Future consumers must reject missing/placeholder values and must never substitute
a shared/demo token or anonymous credentials to make a connection succeed.

Keep actual credentials outside version control: use an existing private local
secret store or ignored backend `.env` for development. Restrict local file access
and clear process credentials after use. An ignored file is not an encrypted vault.
Never place the API key/secret in `EXPO_PUBLIC_*`, `NEXT_PUBLIC_*`, mobile build
profiles, web JavaScript, screenshots, command arguments, CI logs or committed
configuration. A build system's secret variable is still exposed if bundled into
a client. Future production deployments require a reviewed server-side secret
store and rotation/access controls; no such infrastructure is provisioned here.

Room JWTs are bearer credentials too. Return them over authenticated HTTPS only
to the admitted participant; avoid URLs, persistent debug files, analytics and
crash-report payloads. Use short-lived tokens and minimal claims, with no DOB,
email or unnecessary participant metadata. Revoke/rotate leaked development
credentials through a separately authorized provider action; do not paste them
into a report. No real API key, secret, JWT or project hostname is included in this guide.

## Backend-only room admission and token issuance

The future Call Service owns call lifecycle, admission/seat reservation and
LiveKit room authorization; Identity supplies account facts and Group supplies
current membership/rules. The API gateway forwards authenticated control
requests. Media connects directly from clients to LiveKit, outside the business
gateway. This task documents that contract without implementing a token endpoint.

1. Validate the caller's application authentication and current account state;
   CU-009's Cognito JWT exchange/validation remains pending.
2. Check current group membership, feature/rule eligibility and call status;
   deny when required authorization dependencies are unavailable.
3. Reserve a seat transactionally under the approved cap. Derive the participant
   identity and exact room from server-owned data, not a client-provided identity
   or arbitrary room name.
4. Use an established LiveKit server SDK on the backend to sign a short-lived
   participant JWT with `roomJoin` and that exact room. Explicitly scope publish,
   subscribe and data permissions to the caller's approved role. Do not grant
   ordinary participants `roomAdmin`, `roomCreate` or `roomList` privileges.
5. Return only the authorized connection URL and participant token to that
   caller. Keep server API credentials and administrative grants on the backend.
6. Enforce duration, participant removal and committed rule/account/membership
   changes on active sessions; prevent unauthorized fresh/rejoining admission.

Token expiry is an initial-connection control, not proof that an already connected
participant is removed at expiry. Do not treat TTL as enforcement of the 60-minute
call limit or the five-second active-revocation requirement. Those behaviors need
application controls and tests. The manual token/RTC checks do not prove any of
these business checks or room-grant negative cases.
[LiveKit token/grant semantics](https://docs.livekit.io/frontends/reference/tokens-grants/)
describe these transport permissions; they do not replace application authorization.

## Managed development versus local Compose

ADR-005/008 retain the local-first development baseline and conditional managed
provider selection for a pilot. CU-010 records access to an already owner-created
Cloud project as an optional managed development target. It does not amend the
approved ADRs, select production hosting, approve new spend or waive OPEN-14.

| Mode | Network/ports | Current implementation |
| --- | --- | --- |
| Existing managed Cloud project | Provider URL and provider-required outbound signaling/media connectivity; no local SFU/TURN host bindings | Owner-reported API/RTC checks only |
| Planned self-hosted LiveKit | `media_net`; 7880 signaling, 7881/TCP and 50000-60000/UDP per registry; optional TURN 5349/TCP and 3478/UDP | Runtime, certificates and media verification remain future work |

The registry's `livekit`/`turn` containers and host ports describe the self-hosted
option, not a proxy to Cloud. Do not add a fake local service, publish UDP ranges
or attach infrastructure to extra networks merely to use Cloud. Future backend
workloads need reviewed outbound access to the approved provider; the internal
`data_net` alone is not an internet egress path. PostgreSQL, Redis and RabbitMQ
retain their existing private membership and no published host ports.

Check the provider's current firewall guidance for the actual test network.
Do not guess that local port reservations match the provider's media endpoints,
disable TLS validation, or broadly expose host interfaces to suppress warnings.
Local device-to-backend routing also needs a deliberately configured reachable
development endpoint; a phone's localhost is not the Windows host.

## Original room-list failure and media warning follow-up

The earlier room-list assertion failure was preserved in the initial owner
report. The new SDK check explicitly verified presence before cleanup and absence
after deletion, using the same project and exact room filter. Both passed;
the assertion failure is no longer open. Its original root cause remains unknown.

For network-interface, STUN and TURN warnings, record sanitized warning categories,
test environment, selected ICE transport, reconnects and actual track statistics.
The reported connection/disconnection shows that one signaling/RTC path worked;
it does not prove relay fallback, audio/video transmission or acceptable quality.
Reproduce real publish/subscribe and forced-relay scenarios with suitable devices
under a separately approved test plan before closing these limitations.

## Mobile build access inspection and manual setup

`apps/mobile` currently contains only `.gitkeep`; no package manifest, Expo config,
native app project or EAS build profile exists. This task does not scaffold an app,
install mobile packages, launch an emulator, log in to Expo/Apple,
register devices or request a cloud build.

Read-only inspection on 22 December 2026 found Node.js 22.18.0, npm 10.9.3 and
Temurin Java 17.0.18. Android Studio and SDK directories exist; platform-tools
reports ADB 1.0.41 (37.0.0-14910828) at the per-user SDK path, but `adb` is not on
this shell's PATH. These observations establish tool presence only. No Expo/EAS
CLI was found on PATH. The owner confirmed Android-local-only access and no
Expo/Apple access. ADB listed no connected devices. Android SDK platforms
34/35/36/36.1, build-tools 35.0.0/36.0.0 and license files are present; a
license-file inventory is not an independent review of license acceptance.
Native build/signing success remains unverified. LiveKit's Build plan is not an Expo build account.

| Area | Remaining manual setup / evidence |
| --- | --- |
| Mobile project | Scaffold the approved React Native/Expo app in its own task; agree Android package/iOS bundle IDs, select compatible SDK/native dependencies and pin them after validation |
| Expo native integration | Use a development build with the LiveKit/WebRTC native modules and config plugins; Expo Go is insufficient |
| Android local build | Configure SDK/JDK/PATH and select matching platform/build-tools versions; review licenses, signing and a connected device/emulator; produce and install an actual development build |
| Expo/EAS access | MISSING, owner-confirmed; establish owner/team/project access and approved build route; CLI/account login and build profiles remain manual; no build spend authorized |
| iOS build route | BLOCKED: no Expo/Apple access, owner-confirmed; obtain macOS/Xcode or an approved cloud build route; Windows cannot perform native local Xcode builds |
| iOS device signing | Confirm approved Apple signing/provisioning and device access; Expo cloud device builds require the relevant paid Apple developer access; no enrollment or purchase performed |
| Permissions and device testing | Configure camera/microphone permission descriptions and test acceptance, denial, device audio routing, lifecycle and network transitions |
| Application login | Finish CU-009 email/JWT/approved callback + PKCE work and secure token storage; LiveKit participant tokens do not implement Cognito login |
| Call integration | Implement the authenticated backend token/admission contract and reachable development endpoints before claiming an app can join calls |

LiveKit requires native WebRTC code and an Expo development build, as documented
in its [Expo quickstart](https://docs.livekit.io/transport/sdk-platforms/expo/).
Expo documents the separate local/cloud build and host-platform requirements in
[development builds](https://docs.expo.dev/develop/development-builds/introduction/).
SDK packages/configuration must be reviewed when a real app is created; this
guide does not prescribe untested version compatibility.

Do not count an installed tool, Expo login, simulator artifact or Android APK as
proof of iOS device coverage or store access. FR-06/T-07, the stable eight-person
call and full T-01 through T-11 acceptance retain their existing NOT RUN status.
Audio/video, physical Android/iOS media, ringing/mute/leave, relay fallback,
latency, rule revocation and call-duration enforcement need actual evidence.

## Repository checks and handoff

From the repository root, without contacting LiveKit or building a mobile app:

```bash
docker compose -f infra/compose/compose.yaml config --quiet
bash -n scripts/ci/smoke.sh
bash scripts/ci/smoke.sh
git diff --check
git diff --cached --check
```

Prior documentation-only validation, before the access check above: executed
locally on 22 December 2026 on `chore/infrastructure-bootstrap`, based
on `336d537` plus these uncommitted changes: Compose validation, smoke/Bash syntax,
staged/unstaged whitespace, environment placeholder/consistency checks, local
documentation links and changed-file secret-pattern review all passed. CU-008
Compose and CU-009 settings/guide were checked unchanged. No provider credential
was read, mobile dependency installed, native build run or remote CI result claimed.

Also review changed files for accidental secrets, verify empty credential example
values, and verify existing AWS/Cognito settings and CU-008 Compose services are
preserved. These local checks do not rerun the owner's provider tests. Keep the
mobile/build/media gaps open; the room-list assertion was subsequently resolved above. No application authentication,
token-generation service, paid provisioning, commit or PR is implemented here.
