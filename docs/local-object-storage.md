# Local object storage

Photos are stored in Amazon S3 in production. For local development and CI, Compose runs an S3-compatible
server with the same access rules, so Media can be built and tested without AWS. It creates no AWS resource.

| Part | What it does |
| --- | --- |
| `object-storage` | MinIO. One private bucket, `circleup-media`. TLS only, on `storage_net`, no published port |
| `object-storage-edge` | HAProxy on `127.0.0.1:9480`. The browser's only way in, for signed object requests. Opt-in, in [storage-browser.yaml](../infra/compose/storage-browser.yaml); the main Compose file publishes no port |
| [media-policy.json](../infra/object-storage/media-policy.json) | What Media's account may do |

## Start it

```bash
node scripts/infra/bootstrap-secrets.mjs    # adds only what is missing
docker compose -f infra/compose/compose.yaml --profile storage up -d --wait object-storage
node scripts/infra/provision-object-storage.mjs   # bucket and Media's account; safe to repeat

# Only if a browser on this computer must use signed links:
docker compose -f infra/compose/compose.yaml -f infra/compose/storage-browser.yaml up -d object-storage-edge
```

The `services` profile starts `object-storage` too. `media-svc` does not start before `bootstrap-secrets.mjs` has made its new
password file. Set `CIRCLEUP_STORAGE_PORT` if port 9480 is taken, and `CIRCLEUP_WEB_ORIGIN` if the web app is not at
`http://localhost:3000`. With another Compose project, add `--project <name>` to the last command.

Check everything in a separate project with its own port and volume, in about a minute:

```bash
node scripts/infra/verify-object-storage.mjs
```

## Who may do what

| Who | May | May not |
| --- | --- | --- |
| Anyone without a signature | Nothing | |
| `media-svc` | Get, put and delete objects in `circleup-media`, list that bucket | Other buckets, bucket settings and policies, administration |
| `circleup_bootstrap` | Everything. Used only by the setup script; no service has its password | |
| Holder of a signed link | The one request that the link names, until it expires | Another name, method, type or length |

- Each password is a file made by `bootstrap-secrets.mjs`, never an environment value or argument.
- The server starts as root to read its files, then runs as user 65532 without any capability.
- The proxy has no password. It passes only signed `GET`, `HEAD` and `PUT` for plain object names in the bucket and
  the browser's `OPTIONS`. It refuses more than 10,000,000 bytes, download links signed for more than 60 seconds and
  upload links for more than 15 minutes. Both limits are approved. `CIRCLEUP_UPLOAD_URL_SECONDS` changes the upload
  limit for the proxy and Media together; the 60 seconds are fixed.
- Storage itself refuses every link after the expiry it was signed with, so an expired link is useless on any route.
  The proxy's limit stops links that were signed for too long. Only containers on `storage_net` can go around the proxy:
  Media and the proxy itself.
- Only pages of the web app may use the links from a browser (CORS).

**Difference from S3.** On S3, a policy can limit the age of both kinds of link (`s3:signatureAge`). MinIO applies that
to downloads only: for an upload it evaluates the policy before it knows the signature's age. A test showed this.
Here the proxy sets the limit for uploads.

**Production must enforce expiry itself.** This proxy does not exist there: browsers talk to S3 directly. So before S3 is
used, all of these must be in place and tested against the real bucket:

- Media signs download links for at most 60 seconds and upload links for at most 15 minutes, and refuses to start with a longer setting.
- The bucket policy denies `s3:GetObject` when `s3:signatureAge` is above 60000 and `s3:PutObject` above 900000 (milliseconds).
- A link signed with temporary role credentials also ends when those credentials do. That is no replacement for the two rules above.

## What Media must do

Compose gives `media-svc` these settings:

| Setting | Local value | Production |
| --- | --- | --- |
| `CIRCLEUP_S3_REGION`, `CIRCLEUP_S3_BUCKET` | `ap-south-1`, `circleup-media` | The real region and bucket |
| `CIRCLEUP_S3_ENDPOINT`, `CIRCLEUP_S3_CA_FILE` | `https://object-storage:9000`, `/run/secrets/ca.crt` | Not set: the SDK's defaults |
| `CIRCLEUP_S3_PUBLIC_ENDPOINT` | `http://localhost:9480` | Not set: same as the endpoint |
| `CIRCLEUP_UPLOAD_URL_SECONDS` | `900` | At most `900` |
| `CIRCLEUP_S3_ACCESS_KEY`, `CIRCLEUP_S3_SECRET_KEY_FILE` | `media-svc` and a file | Not set: the service's IAM role |

- Sign links with a second client that uses the public endpoint, because the address is part of the signature. Use
  signature version 4 and path-style addresses. [check.py](../scripts/infra/object-storage/check.py) has a tested example.
- In an upload link, sign the content type, the content length, the SHA-256 checksum and `If-None-Match: *`. Storage then
  accepts exactly the announced photo, once. This proves neither that the bytes are an image nor that they are harmless:
  Media still reads the stored bytes (CU-079).
- Object names: letters, digits, `_`, `-`, `/` and one lower-case extension. The proxy refuses anything else.
- A link is a password for one object. Never log it.
- The web app's Content-Security-Policy has `connect-src 'self'`. Before the browser can use links, `connect-src` and
  `img-src` must allow the storage address ([security-headers.ts](../apps/web/src/lib/security-headers.ts)).

Tests get the same bucket, policy and account, empty and for one run:

```bash
node scripts/test/run.mjs --with storage services/media-svc
node scripts/test/run.mjs --with redis services/location-svc
```

Without `--with`, the tests that need them are skipped. CI always runs them.

## The images

Checked on 23 December 2026:

| | MinIO | HAProxy |
| --- | --- | --- |
| Image | `cgr.dev/chainguard/minio`, `RELEASE.2026-12-21T00-09-29Z` | `cgr.dev/chainguard/haproxy` |
| Price and access | Free, no account needed | The same |
| Maintained | Built 22 December 2026 from `chainguard-forks/minio`, last changed 21 December. The original `minio/minio` is archived | Yes |
| Signature | Valid, from Chainguard's release workflow, for the pinned digest | The same |
| Known vulnerabilities (Trivy) | 0, image and program | 0 |
| S3 compatibility | The AWS SDK for Python and signed links passed the checks above | Not applicable |
| Licence | AGPL-3.0-or-later | GPL-2.0-or-later |

**Licence.** CircleUp runs MinIO unchanged, as a separate program, for development only, and does not ship it. The AGPL's
duties concern modified versions and distribution. Get legal advice before anyone modifies it, ships it or offers it as a service.

**Rejected:** `minio/minio` and MinIO's `mc` client (no longer maintained), the official Caddy, HAProxy and nginx images
(HIGH vulnerabilities on the day of the check).

### Update an image

Both images are pinned by digest, and CI scans them on every pull request. When a scan fails:

1. Find the new digest: `docker buildx imagetools inspect cgr.dev/chainguard/minio:latest`.
2. Verify its signature:

   ```bash
   docker run --rm cgr.dev/chainguard/cosign verify \
     --certificate-oidc-issuer=https://token.actions.githubusercontent.com \
     --certificate-identity=https://github.com/chainguard-images/images/.github/workflows/release.yaml@refs/heads/main \
     cgr.dev/chainguard/minio@sha256:<digest>
   ```

3. Change the digest in [compose.yaml](../infra/compose/compose.yaml) (MinIO) or
   [storage-browser.yaml](../infra/compose/storage-browser.yaml) (HAProxy) and run `verify-object-storage.mjs`.

If Chainguard stops offering the image for free, or removes the pinned digest, **do not go back to an abandoned or
vulnerable image**. Stop and choose again. How long Chainguard keeps old digests is not known.

## Limits

- Between the browser and the proxy, links and photos travel as plain HTTP. The port is bound to 127.0.0.1, so they do
  not leave this computer. Other programs on it could read them. Never publish the port to a network. Phones cannot use it.
- One server with one disk: no copies, no backup, no encryption of the volume. Use only synthetic photos.
- Nothing is deleted automatically, incomplete uploads and expired reservations included (CU-082).
- This says nothing about the real bucket. Its public access block, encryption, IAM role, CORS and lifecycle need their own check.
- Not load tested.

## Rollback

Existing data and other services are not touched by this change. To remove it from a running stack:

```bash
docker compose -f infra/compose/compose.yaml -f infra/compose/storage-browser.yaml rm --stop object-storage object-storage-edge
```

Then go back to the earlier commit and start `media-svc` again. The volume `object_storage_data`, the certificate and the
passwords may stay: earlier versions ignore them. Going forward again finds the stored objects.
