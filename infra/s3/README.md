# The production bucket for photos (CU-077)

**Nothing here has been applied, and nothing here has been tested against AWS.** These files describe the bucket
that Media needs. Creating it costs money and needs approval first. For local work and CI, use the
[local object storage](../../docs/local-object-storage.md).

| File | What it is for |
| --- | --- |
| [public-access-block.json](public-access-block.json) | No public access, whatever a policy or ACL says |
| [bucket-policy.json](bucket-policy.json) | TLS only. No download 60 seconds after signing, no upload 15 minutes after signing. A signed upload link reaches only `incoming/` |
| [media-role-policy.json](media-role-policy.json) | All that Media's role may do: its own three folders, and listing the bucket |
| [cors.json](cors.json) | Only pages of the web app may use signed links from a browser |
| [lifecycle.json](lifecycle.json) | Safety net: deletes forgotten uploads after a day. Media's own jobs do it sooner |

`BUCKET_NAME` and `WEB_APP_HOST` are placeholders. The files contain no account number and no credentials.

| Folder in the bucket | Written by | Contains |
| --- | --- | --- |
| `incoming/` | Clients, with a signed link | Unchecked bytes. Never offered for download |
| `photos/` | Media | Checked originals |
| `thumbnails/` | Media | Small pictures without metadata |

## Why the age rules matter

Locally a proxy refuses links that were signed for too long. On AWS, browsers talk to S3 directly, so the
bucket policy must do it (`s3:signatureAge`, in milliseconds). Media also refuses to start with a longer
setting. A test keeps the numbers here equal to those in Media.

## Apply it, after approval

```bash
aws s3api create-bucket --bucket "$BUCKET" --region ap-south-1 --create-bucket-configuration LocationConstraint=ap-south-1
aws s3api put-public-access-block --bucket "$BUCKET" --public-access-block-configuration file://public-access-block.json
aws s3api put-bucket-ownership-controls --bucket "$BUCKET" --ownership-controls 'Rules=[{ObjectOwnership=BucketOwnerEnforced}]'
aws s3api put-bucket-policy --bucket "$BUCKET" --policy file://bucket-policy.json
aws s3api put-bucket-cors --bucket "$BUCKET" --cors-configuration file://cors.json
aws s3api put-bucket-lifecycle-configuration --bucket "$BUCKET" --lifecycle-configuration file://lifecycle.json
```

Replace the placeholders in a copy outside the repository. Attach `media-role-policy.json` to the role of
`media-svc` and to nothing else. Give Media only `CIRCLEUP_S3_REGION` and `CIRCLEUP_S3_BUCKET`: without
endpoints and keys it uses AWS and its role.

- **Versioning stays off.** With it, a deleted photo would remain as an old version. If backups need it, first
  decide how deleted photos leave them (OPEN-12, OPEN-16).
- S3 encrypts new objects by default (SSE-S3). A key of our own (KMS) costs money and needs more rights.

## Check it before use

Against the real bucket, with synthetic photos:

1. A request without a signature is refused for reading, writing and listing.
2. A download link works, and is refused 61 seconds after signing, also if it was signed for an hour.
3. An upload link signed for an hour is refused after 15 minutes. One for `photos/` is refused at once.
4. An upload with another type, length or checksum is refused, and so is a second one.
5. A page from another origin cannot use a link. The web app can.
6. Media's role cannot read another bucket or change this one.
