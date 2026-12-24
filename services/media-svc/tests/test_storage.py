"""Media's client against the emulator: who may do what with an object (CU-077, CU-078, CU-083)."""
from __future__ import annotations

import datetime as dt
import hashlib
import hmac
import ssl
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from urllib.parse import quote, urlencode, urlsplit

import boto3
import pytest
from botocore.exceptions import ClientError

from circleup_grpc import Unavailable
from media_svc.config import StorageSettings
from media_svc.storage import ObjectStorage


@pytest.fixture
def storage(storage_env):
    return ObjectStorage(StorageSettings.from_env(storage_env))


@pytest.fixture
def send(storage_env):
    def send(url, method="GET", data=None, headers=None) -> int:
        context = ssl.create_default_context(cafile=storage_env["CIRCLEUP_S3_CA_FILE"])
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data, headers or {}, method=method), timeout=10,
                                        context=context) as reply:
                return reply.status
        except urllib.error.HTTPError as error:
            return error.code
    return send


def name() -> str:
    return f"incoming/{uuid.uuid4()}"


def aged(env, method: str, key: str, age: int, expires: int) -> str:
    """A link signed ``age`` seconds ago, by hand, because the SDK always signs with the present time."""
    secret, account = Path(env["CIRCLEUP_S3_SECRET_KEY_FILE"]).read_text(), env["CIRCLEUP_S3_ACCESS_KEY"]
    at = dt.datetime.now(dt.timezone.utc) - dt.timedelta(seconds=age)
    stamp, scope = at.strftime("%Y%m%dT%H%M%SZ"), f"{at:%Y%m%d}/{env['CIRCLEUP_S3_REGION']}/s3/aws4_request"
    path = f"/{env['CIRCLEUP_S3_BUCKET']}/{key}"
    query = urlencode(sorted({
        "X-Amz-Algorithm": "AWS4-HMAC-SHA256", "X-Amz-Credential": f"{account}/{scope}", "X-Amz-Date": stamp,
        "X-Amz-Expires": str(expires), "X-Amz-SignedHeaders": "host"}.items()), quote_via=quote, safe="")
    request = f"{method}\n{path}\n{query}\nhost:{urlsplit(env['CIRCLEUP_S3_ENDPOINT']).netloc}\n\nhost\nUNSIGNED-PAYLOAD"
    text = f"AWS4-HMAC-SHA256\n{stamp}\n{scope}\n{hashlib.sha256(request.encode()).hexdigest()}"
    signing = f"AWS4{secret}".encode()
    for part in scope.split("/"):
        signing = hmac.new(signing, part.encode(), hashlib.sha256).digest()
    signature = hmac.new(signing, text.encode(), hashlib.sha256).hexdigest()
    return f"{env['CIRCLEUP_S3_ENDPOINT']}{path}?{query}&X-Amz-Signature={signature}"


async def test_write_read_delete(storage):
    key = name()
    assert await storage.read(key, 10) is None
    await storage.write(key, b"synthetic", "image/png")
    assert await storage.read(key, 100) == b"synthetic"
    assert await storage.read(key, 3) == b"synt"  # one more than the limit shows that there is more
    await storage.delete(key)
    await storage.delete(key)
    assert await storage.read(key, 10) is None


async def test_an_upload_link_takes_exactly_the_announced_bytes_once(storage, send):
    data, key = b"synthetic photo", name()
    link = await storage.upload_link(key, "image/jpeg", len(data), hashlib.sha256(data).digest())
    # 400: the bytes have another checksum, or a signed header is missing. 403: the signature does not fit.
    assert send(link.url, "PUT", b"another content", link.headers) == 400
    assert send(link.url, "PUT", data + b"!", link.headers) == 403
    assert send(link.url, "PUT", data, link.headers | {"content-type": "text/html"}) == 403
    for header in link.headers:
        # urllib adds a content type of its own, which is then a wrong value.
        assert send(link.url, "PUT", data, {k: v for k, v in link.headers.items() if k != header}) == (
            403 if header == "content-type" else 400)
    assert await storage.read(key, 0) is None
    other = name()
    assert send(link.url.replace(key, other), "PUT", data, link.headers) == 403
    assert await storage.read(other, 0) is None
    assert send(link.url, "PUT", data, link.headers) == 200
    assert send(link.url, "PUT", data, link.headers) == 412
    # The photo exists now, but the link neither reads nor deletes it, even with every signed header.
    assert send(link.url, "GET", data, link.headers) == 403
    assert send(link.url, "DELETE", data, link.headers) == 403
    assert send(link.url) == 400
    assert await storage.read(key, 100) == data


async def test_an_expired_link_is_useless(storage, storage_env, send):
    key = name()
    await storage.write(key, b"x", "image/png")
    assert send(aged(storage_env, "GET", key, 0, 60)) == 200
    assert send(aged(storage_env, "GET", key, 62, 60)) == 403
    assert send(aged(storage_env, "PUT", name(), 0, 900), "PUT", b"x") == 200
    assert send(aged(storage_env, "PUT", name(), 902, 900), "PUT", b"x") == 403


async def test_the_policy_refuses_an_old_download_link_that_was_signed_for_too_long(storage, storage_env, send):
    key = name()
    await storage.write(key, b"x", "image/png")
    assert send(aged(storage_env, "GET", key, 75, 3600)) == 403


def test_media_cannot_change_the_bucket(storage_env):
    client = boto3.client("s3", region_name=storage_env["CIRCLEUP_S3_REGION"], endpoint_url=storage_env["CIRCLEUP_S3_ENDPOINT"],
                          verify=storage_env["CIRCLEUP_S3_CA_FILE"], aws_access_key_id=storage_env["CIRCLEUP_S3_ACCESS_KEY"],
                          aws_secret_access_key=Path(storage_env["CIRCLEUP_S3_SECRET_KEY_FILE"]).read_text())
    bucket = storage_env["CIRCLEUP_S3_BUCKET"]
    for call in (lambda: client.delete_bucket(Bucket=bucket), lambda: client.create_bucket(Bucket="another-bucket"),
                 lambda: client.put_bucket_policy(Bucket=bucket, Policy="{}")):
        with pytest.raises(ClientError, match="AccessDenied"):
            call()


async def test_missing_storage_is_unavailable_and_says_nothing_more(storage_env):
    storage = ObjectStorage(StorageSettings.from_env(storage_env | {"CIRCLEUP_S3_ENDPOINT": "https://127.0.0.1:1"}))
    with pytest.raises(Unavailable) as failed:
        await storage.read("photos/secret-name", 1)
    assert "secret-name" not in str(failed.value) and "127.0.0.1" not in str(failed.value)
