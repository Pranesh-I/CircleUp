"""The private bucket on S3 or its local emulator: signed links for clients, and Media's own access.

Imported only when the service starts, because its library is installed for this service only.
"""
from __future__ import annotations

import asyncio
import base64
import datetime as dt
import hashlib
import logging
from collections.abc import Callable
from typing import Any
from urllib.parse import parse_qs, urlsplit

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from circleup_grpc import Unavailable

from .config import StorageSettings
from .objects import SignedLink

log = logging.getLogger("media_svc.storage")


class ObjectStorage:
    def __init__(self, settings: StorageSettings) -> None:
        self._bucket = settings.bucket
        self.upload_seconds = settings.upload_seconds
        self._private = _client(settings, settings.endpoint)
        # The address is part of a signature, so links are signed for the one that browsers use.
        self._public = _client(settings, settings.public_endpoint)

    async def upload_link(self, name: str, content_type: str, byte_size: int, sha256: bytes) -> SignedLink:
        """For exactly the announced bytes, once: storage refuses another type, length, checksum or a second upload."""
        checksum = base64.b64encode(sha256).decode()
        return await self._sign("put_object", "PUT", self.upload_seconds, {
            "Key": name, "ContentType": content_type, "ContentLength": byte_size, "ChecksumSHA256": checksum,
            "IfNoneMatch": "*",
        }, {"content-type": content_type, "x-amz-checksum-sha256": checksum, "if-none-match": "*"})

    async def download_link(self, name: str, seconds: int) -> SignedLink:
        return await self._sign("get_object", "GET", seconds, {"Key": name}, {})

    async def _sign(self, operation: str, method: str, seconds: int, parameters: dict[str, Any],
                    headers: dict[str, str]) -> SignedLink:
        # In a thread: with a role, the SDK may first have to fetch new credentials.
        url = await _run(lambda: self._public.generate_presigned_url(
            operation, ExpiresIn=seconds, Params={"Bucket": self._bucket, **parameters}))
        # From the link itself, because this is what storage goes by.
        signed = dt.datetime.strptime(parse_qs(urlsplit(url).query)["X-Amz-Date"][0], "%Y%m%dT%H%M%S%z")
        return SignedLink(method, url, headers, signed + dt.timedelta(seconds=seconds))

    async def read(self, name: str, limit: int) -> bytes | None:
        """The object's bytes, at most ``limit + 1`` of them. None if it does not exist."""

        def get() -> bytes | None:
            try:
                body = self._private.get_object(Bucket=self._bucket, Key=name)["Body"]
            except ClientError as error:
                if error.response["Error"]["Code"] in ("NoSuchKey", "404"):
                    return None
                raise
            with body:
                return body.read(limit + 1)

        return await _run(get)

    async def write(self, name: str, data: bytes, content_type: str) -> None:
        checksum = base64.b64encode(hashlib.sha256(data).digest()).decode()
        await _run(lambda: self._private.put_object(
            Bucket=self._bucket, Key=name, Body=data, ContentType=content_type, ChecksumSHA256=checksum))

    async def delete(self, *names: str) -> None:
        """Deleting an object that does not exist succeeds."""
        for name in names:
            await _run(lambda name=name: self._private.delete_object(Bucket=self._bucket, Key=name))  # type: ignore[misc]


async def _run[T](call: Callable[[], T]) -> T:
    try:
        return await asyncio.to_thread(call)
    except (BotoCoreError, ClientError, OSError) as error:
        # The type only: a message can contain an object's name or address.
        log.warning("object storage failed (%s)", type(error).__name__)
        raise Unavailable("Photo storage is not available") from error


def _client(settings: StorageSettings, endpoint: str | None) -> Any:
    config = Config(signature_version="s3v4", s3={"addressing_style": "path"}, connect_timeout=2, read_timeout=5,
                    retries={"total_max_attempts": 2, "mode": "standard"})
    return boto3.client("s3", region_name=settings.region, endpoint_url=endpoint, verify=settings.ca_file, config=config,
                        aws_access_key_id=settings.access_key, aws_secret_access_key=settings.secret_key)
