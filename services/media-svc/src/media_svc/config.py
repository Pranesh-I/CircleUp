"""Settings for object storage. See docs/local-object-storage.md."""
from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlsplit

from circleup_grpc import ConfigurationError

#: Approved maxima for the life of a signed link. Neither can be configured to be longer.
MAXIMUM_UPLOAD_SECONDS = 900
DOWNLOAD_SECONDS = 60


@dataclass(frozen=True)
class StorageSettings:
    region: str
    bucket: str
    #: None: the SDK's own address for the region (AWS).
    endpoint: str | None = None
    #: The address that browsers use. Signed links name it.
    public_endpoint: str | None = None
    ca_file: str | None = None
    #: None: the credentials of the service's role (AWS).
    access_key: str | None = None
    secret_key: str | None = field(default=None, repr=False)
    upload_seconds: int = MAXIMUM_UPLOAD_SECONDS

    @classmethod
    def from_env(cls, environ: Mapping[str, str] | None = None) -> StorageSettings:
        env = os.environ if environ is None else environ

        def optional(key: str) -> str | None:
            return env.get(key, "").strip() or None

        def required(key: str) -> str:
            value = optional(key)
            if value is None:
                raise ConfigurationError(f"{key} is required")
            return value

        try:
            seconds = int(optional("CIRCLEUP_UPLOAD_URL_SECONDS") or MAXIMUM_UPLOAD_SECONDS)
        except ValueError:
            raise ConfigurationError("CIRCLEUP_UPLOAD_URL_SECONDS must be an integer") from None
        if not 1 <= seconds <= MAXIMUM_UPLOAD_SECONDS:
            raise ConfigurationError(f"CIRCLEUP_UPLOAD_URL_SECONDS must be within [1, {MAXIMUM_UPLOAD_SECONDS}]")

        endpoint, public = optional("CIRCLEUP_S3_ENDPOINT"), optional("CIRCLEUP_S3_PUBLIC_ENDPOINT")
        if endpoint and urlsplit(endpoint).scheme != "https":
            raise ConfigurationError("CIRCLEUP_S3_ENDPOINT must use https")
        if public:
            address = urlsplit(public)
            if address.scheme != "https" and (address.scheme, address.hostname) not in (
                    ("http", "localhost"), ("http", "127.0.0.1")):
                raise ConfigurationError("CIRCLEUP_S3_PUBLIC_ENDPOINT must use https, except on localhost")
        ca_file = optional("CIRCLEUP_S3_CA_FILE")
        if ca_file and not Path(ca_file).is_file():
            raise ConfigurationError(f"storage CA file is not readable: {ca_file}")

        access_key, key_file = optional("CIRCLEUP_S3_ACCESS_KEY"), optional("CIRCLEUP_S3_SECRET_KEY_FILE")
        if bool(access_key) != bool(key_file):
            raise ConfigurationError("CIRCLEUP_S3_ACCESS_KEY and CIRCLEUP_S3_SECRET_KEY_FILE belong together")
        secret_key = None
        if key_file:
            try:
                secret_key = Path(key_file).read_text(encoding="ascii").strip()
            except (OSError, UnicodeDecodeError):
                raise ConfigurationError(f"storage secret key file is not readable: {key_file}") from None
            if not secret_key:
                raise ConfigurationError(f"storage secret key file is empty: {key_file}")
        return cls(region=required("CIRCLEUP_S3_REGION"), bucket=required("CIRCLEUP_S3_BUCKET"), endpoint=endpoint,
                   public_endpoint=public or endpoint, ca_file=ca_file, access_key=access_key, secret_key=secret_key,
                   upload_seconds=seconds)
