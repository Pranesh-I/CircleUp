# LiveKit for calls (CU-100)

A self-hosted LiveKit v1.14.1 carries the media of calls. Call decides who may be in a room; LiveKit never does. This
folder holds its configuration. It is opt-in, on top of `compose.yaml`:

```bash
node scripts/infra/bootstrap-secrets.mjs   # adds LiveKit's certificate and secret, changes no existing one
docker compose -f infra/compose/compose.yaml -f infra/compose/livekit.yaml --profile services up -d --build
```

An existing stack needs the first command once before its next start, also without `livekit.yaml`, because
`infra/pki/identities.json` now contains `livekit`.

Without `livekit.yaml`, Call starts without LiveKit and answers `UNAVAILABLE` when somebody starts or joins a call.

| File | Purpose |
| --- | --- |
| `livekit.yaml` | Ports, TURN, rooms, token revocation, webhooks |
| `Dockerfile` | LiveKit from its official source, with patched Go and network libraries |
| `healthcheck.go` | The health check of the containers; the base image has no `wget` |
| `entrypoint.sh` | Reads the API secret from its secret file |
| `edge.cfg` | HAProxy: TLS in front of LiveKit, and the way of the webhooks to the gateway |
| `edge-local.cfg` | Signalling without TLS on this computer, only with `livekit-local.yaml` |

## Connections

| Port | Who | Protection |
| --- | --- | --- |
| 7443/TCP | Apps: signalling (`/rtc` only) | TLS |
| 7444/TCP, not published | Call: the room API | TLS, signed by Call |
| 7880/TCP, 7890/TCP | LiveKit and its edge, loopback of their shared network namespace | Never leave the namespace |
| 7881/TCP, 50000-60000/UDP | Apps: media | Encrypted by WebRTC |
| 5349/TCP, 3478/UDP | Apps: TURN, for networks that block the above | TLS; WebRTC inside |

## Without TLS on this computer

An antivirus program may replace the certificate of `wss://localhost:7443` by its own, as AVG does. Browsers then refuse the connection, and calls
do not work. With `livekit-local.yaml` the apps use `ws://localhost:7442` instead, also a phone on a USB cable:

```bash
docker compose -f infra/compose/compose.yaml -f infra/compose/livekit.yaml -f infra/compose/livekit-local.yaml --profile services up -d --build
```

Set `LIVEKIT_ORIGIN=ws://localhost:7442` for the web app: it must be the same address. The token of a call, valid for 30 seconds to connect, is then
readable for programs on this computer and on the cable. Sound and video stay encrypted by WebRTC. Never use this file for a deployment.

## Settings that Call relies on

Changing one of these weakens the removal of people from calls:

- `room.auto_create: false`: only Call opens rooms. Otherwise an old token opens the room of an ended call again.
- `token_revocation.enabled: true` (LiveKit's default is off): the tokens of a removed person are refused.
  Otherwise they could return until the next comparison, about a second later, throws them out again.
- `webhook.api_key` must be the key that Call uses.

## Settings of call-svc

| Variable | Meaning |
| --- | --- |
| `CIRCLEUP_LIVEKIT_URL` | The room API, `https://` |
| `CIRCLEUP_LIVEKIT_PUBLIC_URL` | Where apps connect, `wss://`. `ws://` is accepted for `localhost` and loopback addresses only |
| `CIRCLEUP_LIVEKIT_API_KEY` | Name of the key: `circleup-call` |
| `CIRCLEUP_LIVEKIT_API_SECRET_FILE` | File with the secret |
| `CIRCLEUP_LIVEKIT_CA_FILE` | CA of the room API's certificate; optional |
| `CIRCLEUP_CALL_RING_SECONDS` | How long a call rings, 10 to 120, default 45 |

With none of the first four, Call runs without LiveKit. With only some of them, it does not start.

## The image

On 24 December 2026 the newest official image, v1.14.1, had 12 fixable HIGH vulnerabilities, so `Dockerfile` builds the
same release itself. CI builds and scans it on every pull request.

- **Update it** when the scan fails: raise Go, `golang.org/x/net` or the base image to a fixed version, each pinned by digest
  or version. For a new LiveKit release, change `COMMIT` to the commit of its tag.
- **Go back to the official image** as soon as a release passes `node scripts/ci/check.mjs images`: name it by digest in
  `livekit.yaml`, for both `livekit` and `livekit-net`, without `build` and `pull_policy`, add it to the images in
  `check.mjs`, and delete `Dockerfile`, `healthcheck.go` and the build step in `ci-pull-request.yml`. That image has no
  `/healthcheck`; its health check is `["CMD", "wget", "-q", "-T", "2", "-O", "/dev/null", "<the same URL>"]`.

After either change, repeat the checks of tokens, relay and restarts in `docs/status/feat-call.md`.

## Restarts

LiveKit, its edge and the health check share the network of a third container, `livekit-net`, which only sleeps. So each
of them can restart alone. `livekit-net` is healthy while the edge reaches LiveKit. If `livekit-net` itself is replaced, the
other two must be recreated with it: `docker compose ... up -d --force-recreate livekit-net livekit livekit-edge`.
A restart of LiveKit ends the media of all calls; members join again.

## Rollback

```bash
docker compose -f infra/compose/compose.yaml -f infra/compose/livekit.yaml rm --stop livekit-edge livekit livekit-net
docker compose -f infra/compose/compose.yaml --profile services up -d --no-deps call-svc
```

The second command starts Call without LiveKit's settings: starting and joining calls then fails with `UNAVAILABLE`, and
nothing else changes. No data is lost; LiveKit stores none. The certificate and the secret may stay.

## Limits of the development setup

- Another computer or a phone cannot use it: LiveKit announces 127.0.0.1 for media.
- Apps must trust the development CA (`infra/compose/secrets/pki/runtime/ca.crt`); a native app uses the CAs of the operating
  system. A virus scanner may replace the certificate of local connections by its own, as AVG does. Still to be tried in a
  browser, and only with the owner's consent, because both change the computer: trusting the development CA, and excluding
  `localhost` from the scanner. A WebSocket shows no warning that could be accepted, it only fails.
- TURN works from another container, but not for an app on this computer: the client does not use a relay on 127.0.0.1.
  It does not need one there. With UDP blocked, LiveKit's Python client on this computer does not connect either.
- LiveKit accepts media over TCP (7881) only on the first Docker network of `livekit-net`. The published port leads there.

A deployment needs its public address in `NODE_IP`, a public certificate and name (`LIVEKIT_TURN_DOMAIN`), the full UDP
range, **port 443 forwarded to 5349** (LiveKit always announces 443 for TURN over TLS), and firewall rules for the ports above.
