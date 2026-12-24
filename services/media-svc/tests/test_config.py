"""Settings of object storage, and what a signed link contains (CU-077, CU-078). Needs no storage."""
from __future__ import annotations

import datetime as dt
import http.server
import ssl
import threading
from urllib.parse import parse_qs, urlsplit

import pytest

from circleup_grpc import ConfigurationError, Unavailable
from media_svc.config import StorageSettings
from media_svc.storage import ObjectStorage


@pytest.fixture
def env(tmp_path):
    (tmp_path / "key").write_text("synthetic-key\n")
    return {"CIRCLEUP_S3_REGION": "ap-south-1", "CIRCLEUP_S3_BUCKET": "circleup-media",
            "CIRCLEUP_S3_ENDPOINT": "https://object-storage:9000", "CIRCLEUP_S3_PUBLIC_ENDPOINT": "http://localhost:9480",
            "CIRCLEUP_S3_ACCESS_KEY": "media-svc", "CIRCLEUP_S3_SECRET_KEY_FILE": str(tmp_path / "key")}


def test_production_needs_only_region_and_bucket():
    settings = StorageSettings.from_env({"CIRCLEUP_S3_REGION": "ap-south-1", "CIRCLEUP_S3_BUCKET": "b"})
    assert (settings.endpoint, settings.public_endpoint, settings.access_key, settings.upload_seconds) == (None, None, None, 900)


def test_the_secret_is_never_shown(env):
    settings = StorageSettings.from_env(env)
    assert settings.secret_key == "synthetic-key" and "synthetic-key" not in repr(settings)


@pytest.mark.parametrize("change", [
    {"CIRCLEUP_UPLOAD_URL_SECONDS": "901"}, {"CIRCLEUP_UPLOAD_URL_SECONDS": "0"}, {"CIRCLEUP_UPLOAD_URL_SECONDS": "x"},
    {"CIRCLEUP_S3_ENDPOINT": "http://object-storage:9000"}, {"CIRCLEUP_S3_PUBLIC_ENDPOINT": "http://photos.example"},
    {"CIRCLEUP_S3_PUBLIC_ENDPOINT": "http://localhost.example"}, {"CIRCLEUP_S3_ACCESS_KEY": ""},
    {"CIRCLEUP_S3_SECRET_KEY_FILE": ""}, {"CIRCLEUP_S3_SECRET_KEY_FILE": "/missing"}, {"CIRCLEUP_S3_CA_FILE": "/missing"},
    {"CIRCLEUP_S3_BUCKET": ""}, {"CIRCLEUP_S3_REGION": " "},
])
def test_a_wrong_setting_stops_the_start(env, change):
    with pytest.raises(ConfigurationError):
        StorageSettings.from_env(env | change)


async def test_an_upload_link_names_the_public_address_and_signs_what_was_announced(env):
    storage = ObjectStorage(StorageSettings.from_env(env | {"CIRCLEUP_UPLOAD_URL_SECONDS": "300"}))
    link = await storage.upload_link("incoming/x", "image/png", 123, bytes(32))
    query = parse_qs(urlsplit(link.url).query)
    assert link.method == "PUT" and link.url.startswith("http://localhost:9480/circleup-media/incoming/x?")
    assert set(query["X-Amz-SignedHeaders"][0].split(";")) == {
        "content-length", "content-type", "host", "if-none-match", "x-amz-checksum-sha256"}
    assert query["X-Amz-Expires"] == ["300"]
    remaining = (link.expire_time - dt.datetime.now(dt.timezone.utc)).total_seconds()
    assert 295 < remaining <= 300
    assert link.url not in repr(link)


async def test_without_a_public_address_links_name_the_ordinary_one(env):
    del env["CIRCLEUP_S3_PUBLIC_ENDPOINT"]
    link = await ObjectStorage(StorageSettings.from_env(env)).download_link("photos/x", 42)
    assert link.url.startswith("https://object-storage:9000/circleup-media/photos/x?")
    assert parse_qs(urlsplit(link.url).query)["X-Amz-Expires"] == ["42"]


@pytest.fixture
def https_storage(pki):
    """An HTTPS server whose certificate the test's own authority signed. It answers every request with ``x``."""

    class Answer(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.send_header("Content-Length", "1")
            self.end_headers()
            self.wfile.write(b"x")

        def log_message(self, *args):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Answer)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(pki["media-svc"] / "tls.crt", pki["media-svc"] / "tls.key")
    server.socket = context.wrap_socket(server.socket, server_side=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"https://localhost:{server.server_port}"
    server.shutdown()
    server.server_close()


@pytest.mark.parametrize(("bundle", "trusted"), [("media-svc", True), ("untrusted-server", False), (None, False)])
async def test_without_a_ca_setting_the_image_decides_whom_to_trust(env, https_storage, pki, monkeypatch, bundle, trusted):
    """As in production: AWS_CA_BUNDLE comes from the Dockerfile. Verification is never off."""
    if bundle:
        monkeypatch.setenv("AWS_CA_BUNDLE", str(pki[bundle] / "ca.crt"))
    else:
        monkeypatch.delenv("AWS_CA_BUNDLE", raising=False)
    storage = ObjectStorage(StorageSettings.from_env(env | {"CIRCLEUP_S3_ENDPOINT": https_storage}))
    if trusted:
        assert await storage.read("photos/x", 1) == b"x"
    else:
        with pytest.raises(Unavailable) as failed:
            await storage.read("photos/x", 1)
        assert "CERTIFICATE_VERIFY_FAILED" in str(failed.value.__cause__)
