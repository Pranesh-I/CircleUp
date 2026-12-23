"""The object storage of the test runner is private. scripts/infra/verify-object-storage.mjs checks the rest."""
from __future__ import annotations

import ssl
import urllib.error
import urllib.request
from pathlib import Path

import pytest


@pytest.mark.parametrize("method", ["GET", "PUT", "DELETE"])
def test_nobody_gets_in_without_a_signature(storage_env, method):
    address = f"{storage_env['CIRCLEUP_S3_ENDPOINT']}/{storage_env['CIRCLEUP_S3_BUCKET']}/x.jpg"
    request = urllib.request.Request(address, method=method, data=b"x" if method == "PUT" else None)
    with pytest.raises(urllib.error.HTTPError) as refused:
        urllib.request.urlopen(request, timeout=10, context=ssl.create_default_context(cafile=storage_env["CIRCLEUP_S3_CA_FILE"]))
    assert refused.value.code == 403
    assert Path(storage_env["CIRCLEUP_S3_SECRET_KEY_FILE"]).read_text()


def test_another_authority_is_not_trusted(storage_env, pki):
    with pytest.raises(urllib.error.URLError, match="CERTIFICATE_VERIFY_FAILED"):
        urllib.request.urlopen(storage_env["CIRCLEUP_S3_ENDPOINT"], timeout=10,
                               context=ssl.create_default_context(cafile=pki["media-svc"] / "ca.crt"))
