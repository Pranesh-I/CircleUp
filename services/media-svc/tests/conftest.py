"""Shared fixtures: ``db_session``, ``db_engine``, ``database``, ``pki`` and ``storage_env``."""
import os

import pytest

pytest_plugins = ["circleup_db.testing", "circleup_grpc.testing"]


@pytest.fixture
def storage_env() -> dict[str, str]:
    """The settings that Compose gives Media, for a private bucket with the real policy.

    Needs ``node scripts/test/run.mjs --with storage services/media-svc``; the test is skipped without it.
    """
    if "CIRCLEUP_TEST_STORAGE" not in os.environ:
        pytest.skip("needs --with storage")
    files, endpoint = os.environ["CIRCLEUP_TEST_BACKEND_FILES"], os.environ["CIRCLEUP_TEST_STORAGE"]
    return {
        "CIRCLEUP_S3_REGION": "ap-south-1", "CIRCLEUP_S3_BUCKET": "circleup-media",
        "CIRCLEUP_S3_ENDPOINT": endpoint, "CIRCLEUP_S3_PUBLIC_ENDPOINT": endpoint, "CIRCLEUP_S3_CA_FILE": f"{files}/ca.crt",
        "CIRCLEUP_S3_ACCESS_KEY": "media-svc", "CIRCLEUP_S3_SECRET_KEY_FILE": f"{files}/media_svc_storage_password",
    }
