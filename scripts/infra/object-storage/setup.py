"""Create the private media bucket and Media's scoped account. Safe to repeat; deletes nothing.

Run by scripts/infra/object-storage.mjs. Reads /run/secrets: ca.crt, object_storage_password, media_svc_storage_password.
"""
from __future__ import annotations

import json
import os
import ssl
import sys
import time
from pathlib import Path

import urllib3
from minio import Minio, MinioAdmin
from minio.credentials import StaticProvider

SECRETS = Path("/run/secrets")
BUCKET, ACCOUNT, POLICY = "circleup-media", "media-svc", "circleup-media"
endpoint = os.environ["STORAGE_ENDPOINT"]
http = urllib3.PoolManager(ssl_context=ssl.create_default_context(cafile=str(SECRETS / "ca.crt")),
                           timeout=urllib3.Timeout(connect=3, read=10), retries=False)
root = ("circleup_bootstrap", (SECRETS / "object_storage_password").read_text())
storage = Minio(endpoint=endpoint, access_key=root[0], secret_key=root[1], secure=True, region="ap-south-1", http_client=http)
admin = MinioAdmin(endpoint=endpoint, credentials=StaticProvider(*root), secure=True, region="ap-south-1", http_client=http)

deadline = time.monotonic() + 40
while True:
    try:
        exists = storage.bucket_exists(BUCKET)
        break
    except Exception as error:
        if time.monotonic() > deadline:
            sys.exit(f"object storage does not answer: {type(error).__name__}")
        time.sleep(0.5)
if not exists:
    storage.make_bucket(BUCKET)
# Without a bucket policy nobody gets in anonymously. Remove one that somebody added.
storage.delete_bucket_policy(BUCKET)
admin.policy_add(POLICY, "/policy.json")
admin.user_add(ACCOUNT, (SECRETS / "media_svc_storage_password").read_text())
if json.loads(admin.user_info(ACCOUNT)).get("policyName") != POLICY:
    admin.attach_policy([POLICY], user=ACCOUNT)
assert json.loads(admin.user_info(ACCOUNT))["policyName"] == POLICY
print(f"PASS: private bucket {BUCKET}; account {ACCOUNT} limited to it")
