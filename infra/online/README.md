# CircleUp on the internet

One server in Mumbai runs the same images as the laptop. The laptop's demo does not depend on it and stays the fallback.

| Address | Leads to |
| --- | --- |
| `NAME.duckdns.org` | Web app |
| `api.NAME…` | The gateway, only `/v1/…`, without webhooks and with limits |
| `photos.NAME…` | Signed photo links only |
| `calls.NAME…` | Signalling of calls. Sound and video use ports 7881, 3478 and 50000 to 50099 |
| `admin.NAME…` | Admin portal, only from `CIRCLEUP_ADMIN_ADDRESS` |

`Caddyfile` is the only way in on ports 80 and 443. `api-edge.cfg` holds the limits: for one internet address 50 requests in 10 seconds without
sign-in, and 500 in all. `online.yaml` comes last:

```sh
docker compose --env-file .env -p circleup -f infra/compose/compose.yaml -f infra/compose/storage-browser.yaml \
  -f infra/compose/livekit.yaml -f infra/compose/phone-gateway.yaml -f infra/compose/push.yaml -f infra/compose/email.yaml \
  -f infra/online/online.yaml --profile services up -d --no-build --wait
```

`.env` on the server needs `CIRCLEUP_DOMAIN`, `CIRCLEUP_PUBLIC_ADDRESS`, `CIRCLEUP_ADMIN_ADDRESS`, `CIRCLEUP_WEB_CLIENT_ID`, `CIRCLEUP_ADMIN_CLIENT_ID` and the SMTP
settings. New passwords and certificates are made on the server with `scripts/infra/bootstrap-secrets.mjs`. The database starts empty.

**The server itself** is described in `infra/terraform`. Creating, changing or deleting it needs Pranesh's yes each time. A stopped server still costs money for its
disk and its fixed address.

**Known limits:** the website's own pages have no limit for one address. Relayed calls over port 443 do not work, because Caddy uses that port.
