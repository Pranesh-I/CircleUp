# LiveKit for calls (CU-100)

A self-hosted LiveKit v1.14.1 carries the media of calls. Call decides who may be in a room; LiveKit never does. This
folder holds its configuration. **No Compose file uses it yet**: that change needs approval, see `docs/status/feat-call.md`.
Until then Call starts without LiveKit and answers `UNAVAILABLE` when somebody starts or joins a call.

| File | Purpose |
| --- | --- |
| `livekit.yaml` | Ports, TURN, rooms, token revocation, webhooks |
| `entrypoint.sh` | Reads the API secret from its secret file |
| `edge.cfg` | HAProxy: TLS in front of LiveKit, and the way of the webhooks to the gateway |

## Connections

| Port | Who | Protection |
| --- | --- | --- |
| 7443/TCP | Apps: signalling (`/rtc` only) | TLS |
| 7444/TCP, not published | Call: the room API | TLS, signed by Call |
| 7880/TCP, 7890/TCP | LiveKit and its edge, loopback of their shared network namespace | Never leave the namespace |
| 7881/TCP, 50000-60000/UDP | Apps: media | Encrypted by WebRTC |
| 5349/TCP, 3478/UDP | Apps: TURN, for networks that block the above | TLS; WebRTC inside |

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
| `CIRCLEUP_LIVEKIT_PUBLIC_URL` | Where apps connect, `wss://` |
| `CIRCLEUP_LIVEKIT_API_KEY` | Name of the key: `circleup-call` |
| `CIRCLEUP_LIVEKIT_API_SECRET_FILE` | File with the secret |
| `CIRCLEUP_LIVEKIT_CA_FILE` | CA of the room API's certificate; optional |
| `CIRCLEUP_CALL_RING_SECONDS` | How long a call rings, 10 to 120, default 45 |

With none of the first four, Call runs without LiveKit. With only some of them, it does not start.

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
- Apps must trust the development CA. A native app uses the CAs of the operating system. A virus scanner may replace the
  certificate of local connections by its own.
- TURN works, but the relay is not needed on one computer, and WebRTC may not use a relay on 127.0.0.1.

A deployment needs its public address in `NODE_IP`, a public certificate and name (`LIVEKIT_TURN_DOMAIN`), the full UDP
range, **port 443 forwarded to 5349** (LiveKit always announces 443 for TURN over TLS), and firewall rules for the ports above.
