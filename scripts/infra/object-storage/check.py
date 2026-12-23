"""Checks of verify-object-storage.mjs from inside the storage network, as Media, with the AWS SDK.

    access    who gets in, and what Media's account may do
    bypass    an expired upload link, straight to storage and from the proxy's outer network
    links     print signed links for the browser part, as JSON
"""
from __future__ import annotations

import base64
import datetime as dt
import hashlib
import hmac
import json
import os
import socket
import ssl
import sys
from pathlib import Path
from urllib.parse import quote, urlencode

import boto3
import urllib3
from botocore.config import Config
from botocore.exceptions import ClientError, SSLError
from minio import MinioAdmin
from minio.credentials import StaticProvider

SECRETS = Path("/run/secrets")
HOST, BUCKET, ACCOUNT, REGION = "object-storage", "circleup-media", "media-svc", "ap-south-1"
CA = str(SECRETS / "ca.crt")
KEY = (SECRETS / "media_svc_storage_password").read_text()
PHOTO = b"synthetic photo"


def client(endpoint=f"https://{HOST}:9000", ca=CA, account=ACCOUNT, key=KEY):
    config = Config(signature_version="s3v4", s3={"addressing_style": "path"}, retries={"total_max_attempts": 1},
                    connect_timeout=5, read_timeout=10)
    return boto3.client("s3", endpoint_url=endpoint, verify=ca, region_name=REGION, config=config,
                        aws_access_key_id=account, aws_secret_access_key=key)


def refused(code: str, call, **arguments) -> None:
    try:
        call(**arguments)
    except ClientError as error:
        found = error.response["Error"]["Code"]
        assert found == code, f"{call.__name__}: expected {code}, got {found}"
    else:
        raise AssertionError(f"{call.__name__} was allowed")


def fails(kind, call) -> None:
    try:
        call()
    except kind:
        return
    raise AssertionError(f"expected {kind}")


def access() -> None:
    s3 = client()
    s3.put_object(Bucket=BUCKET, Key="check/own.jpg", Body=PHOTO, ContentType="image/jpeg")
    head = s3.head_object(Bucket=BUCKET, Key="check/own.jpg")
    assert (head["ContentLength"], head["ContentType"]) == (len(PHOTO), "image/jpeg")
    assert s3.get_object(Bucket=BUCKET, Key="check/own.jpg")["Body"].read() == PHOTO
    refused("404", s3.head_object, Bucket=BUCKET, Key="check/missing.jpg")
    s3.delete_object(Bucket=BUCKET, Key="check/own.jpg")
    refused("404", s3.head_object, Bucket=BUCKET, Key="check/own.jpg")
    print("PASS: the AWS SDK stores, reads and deletes objects with Media's account")

    fails(SSLError, client(ca=str(SECRETS / "other-ca.crt")).list_buckets)
    address = socket.gethostbyname(HOST)
    fails(SSLError, client(endpoint=f"https://{address}:9000").list_buckets)
    with socket.create_connection((HOST, 9000), 5) as plain:
        plain.sendall(b"GET /minio/health/live HTTP/1.1\r\nHost: object-storage\r\n\r\n")
        assert b" 200 " not in plain.recv(200).split(b"\r\n")[0], "answered without TLS"
    with socket.create_connection((HOST, 9000), 5) as raw:
        with ssl.create_default_context(cafile=CA).wrap_socket(raw, server_hostname=HOST) as tls:
            assert tls.version() == "TLSv1.3"
    print("PASS: TLS 1.3; plaintext, another CA and another host name refused")

    refused("SignatureDoesNotMatch", client(key="wrong-key").list_objects_v2, Bucket=BUCKET)
    refused("InvalidAccessKeyId", client(account="nobody").list_objects_v2, Bucket=BUCKET)
    http = urllib3.PoolManager(ca_certs=CA)
    s3.put_object(Bucket=BUCKET, Key="check/private.jpg", Body=PHOTO)
    for method, path in (("GET", "check/private.jpg"), ("HEAD", "check/private.jpg"), ("GET", ""), ("GET", "?list-type=2"),
                         ("PUT", "check/anonymous.jpg"), ("DELETE", "check/private.jpg")):
        status = http.request(method, f"https://{HOST}:9000/{BUCKET}/{path}", body=b"x" if method == "PUT" else None).status
        assert status == 403, f"anonymous {method} {path}: {status}"
    print("PASS: no anonymous read, list, write or delete; a wrong key and an unknown account refused")

    public = json.dumps({"Version": "2012-10-17", "Statement": [
        {"Effect": "Allow", "Principal": "*", "Action": ["s3:GetObject"], "Resource": [f"arn:aws:s3:::{BUCKET}/*"]}]})
    refused("AccessDenied", s3.create_bucket, Bucket="another-bucket")
    refused("AccessDenied", s3.delete_bucket, Bucket=BUCKET)
    refused("AccessDenied", s3.put_bucket_policy, Bucket=BUCKET, Policy=public)
    refused("AccessDenied", s3.get_bucket_policy, Bucket=BUCKET)
    refused("AccessDenied", s3.put_bucket_versioning, Bucket=BUCKET, VersioningConfiguration={"Status": "Enabled"})
    # The administrator made this bucket for the check.
    refused("AccessDenied", s3.list_objects_v2, Bucket="check-foreign")
    refused("AccessDenied", s3.put_object, Bucket="check-foreign", Key="x", Body=b"x")
    refused("AccessDenied", s3.get_object, Bucket="check-foreign", Key="theirs")
    assert [b["Name"] for b in s3.list_buckets()["Buckets"]] == [BUCKET]
    admin = MinioAdmin(endpoint=f"{HOST}:9000", credentials=StaticProvider(ACCOUNT, KEY), secure=True, region=REGION,
                       http_client=http)
    for call in (admin.info, admin.user_list, lambda: admin.user_add("intruder", "synthetic-secret"),
                 lambda: admin.policy_info("consoleAdmin")):
        try:
            call()
        except Exception as error:
            assert "AccessDenied" in str(error), error
        else:
            raise AssertionError("Media's account may administer the storage")
    # The policy's own limit, without the proxy: MinIO applies it to downloads.
    direct = f"https://{HOST}:9000"
    assert http.request("GET", aged("GET", "check/private.jpg", 30, 3600, direct)).status == 200
    assert http.request("GET", aged("GET", "check/private.jpg", 75, 3600, direct)).status == 403
    print("PASS: Media's account cannot make the bucket public, change it, see another bucket or administer "
          "the storage; no download 60 seconds after signing")


def aged(method: str, name: str, age: int, expires: int, endpoint: str | None = None) -> str:
    """A link signed `age` seconds ago, by hand, because the SDK always signs with the present time."""
    endpoint = endpoint or os.environ["PUBLIC_ENDPOINT"]
    host = endpoint.split("//")[1]
    at = dt.datetime.now(dt.timezone.utc) - dt.timedelta(seconds=age)
    stamp, scope = at.strftime("%Y%m%dT%H%M%SZ"), f"{at:%Y%m%d}/{REGION}/s3/aws4_request"
    path = f"/{BUCKET}/{name}"
    values = {"X-Amz-Algorithm": "AWS4-HMAC-SHA256", "X-Amz-Credential": f"{ACCOUNT}/{scope}", "X-Amz-Date": stamp,
              "X-Amz-Expires": str(expires), "X-Amz-SignedHeaders": "host"}
    query = urlencode(sorted(values.items()), quote_via=quote, safe="")
    request = f"{method}\n{path}\n{query}\nhost:{host}\n\nhost\nUNSIGNED-PAYLOAD"
    text = f"AWS4-HMAC-SHA256\n{stamp}\n{scope}\n{hashlib.sha256(request.encode()).hexdigest()}"
    key = f"AWS4{KEY}".encode()
    for part in scope.split("/"):
        key = hmac.new(key, part.encode(), hashlib.sha256).digest()
    return f"{endpoint}{path}?{query}&X-Amz-Signature={hmac.new(key, text.encode(), hashlib.sha256).hexdigest()}"


def links() -> None:
    public = client(endpoint=os.environ["PUBLIC_ENDPOINT"])
    checksum = base64.b64encode(hashlib.sha256(PHOTO).digest()).decode()

    def upload(name: str) -> dict:
        headers = {"content-type": "image/jpeg", "x-amz-checksum-sha256": checksum, "if-none-match": "*"}
        url = public.generate_presigned_url("put_object", ExpiresIn=600, Params={
            "Bucket": BUCKET, "Key": name, "ContentType": "image/jpeg", "ContentLength": len(PHOTO),
            "ChecksumSHA256": checksum, "IfNoneMatch": "*"})
        return {"url": url, "headers": headers}

    def download(name: str, expires: int = 60, bucket: str = BUCKET) -> str:
        return public.generate_presigned_url("get_object", ExpiresIn=expires, Params={"Bucket": bucket, "Key": name})

    print(json.dumps({
        "photo": PHOTO.decode(), "upload": upload("links/photo.jpg"), "wrong": upload("links/wrong.jpg"),
        "download": download("links/photo.jpg"),
        "wrongDownload": download("links/wrong.jpg"),
        "foreign": download("theirs", bucket="check-foreign"),
        "long": aged("GET", "links/photo.jpg", 0, 61), "expired": aged("GET", "links/photo.jpg", 65, 60),
        "lateUpload": aged("PUT", "links/late.jpg", 600, 900), "longUpload": aged("PUT", "links/long.jpg", 0, 901),
        "shortUpload": aged("PUT", "links/short.jpg", 0, 300),
        "expiredUpload": aged("PUT", "links/expired.jpg", 905, 900),
    }))


def bypass() -> None:
    """Send an expired link of the browser, with the address it was signed for, by every other way."""
    link, signed_for = aged("PUT", "links/bypass.jpg", 905, 900), os.environ["PUBLIC_ENDPOINT"].removeprefix("http://")
    path, http = link.split(signed_for, 1)[1], urllib3.PoolManager(ca_certs=CA, retries=False, timeout=5)
    if os.environ["FROM"] == "storage_net":
        status = http.request("PUT", f"https://{HOST}:9000{path}", body=b"x", headers={"Host": signed_for}).status
        assert status == 403, f"storage took an expired upload link: {status}"
        fresh = aged("PUT", "links/bypass.jpg", 0, 900).split(signed_for, 1)[1]
        status = http.request("PUT", f"https://{HOST}:9000{fresh}", body=b"x", headers={"Host": signed_for}).status
        assert status == 200, f"the same request with a fresh link must work, or this proves nothing: {status}"
        return
    status = http.request("PUT", f"http://object-storage-edge:8080{path}", body=b"x", headers={"Host": signed_for}).status
    assert status == 403, f"the proxy took an expired upload link: {status}"
    for address in (HOST, os.environ["STORAGE_IP"]):
        try:
            socket.create_connection((address, 9000), 3).close()
        except OSError:
            continue
        raise AssertionError(f"{address} is reachable from {os.environ['FROM']}")


{"access": access, "bypass": bypass, "links": links}[sys.argv[1]]()
