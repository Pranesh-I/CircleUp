"""The rules for the production bucket agree with what Media does (CU-077). They have not been applied to AWS."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from media_svc import objects
from media_svc.config import DOWNLOAD_SECONDS, MAXIMUM_UPLOAD_SECONDS

RULES = Path(__file__).resolve().parents[3] / "infra/s3"
OBJECTS = "arn:aws:s3:::BUCKET_NAME/"


def read(name: str) -> dict:
    return json.loads((RULES / f"{name}.json").read_text(encoding="utf-8"))


def statement(name: str, sid: str) -> dict:
    return next(s for s in read(name)["Statement"] if s["Sid"] == sid)


@pytest.mark.parametrize(("sid", "action", "seconds"), [
    ("NoDownloadLinkOlderThan60Seconds", "s3:GetObject", DOWNLOAD_SECONDS),
    ("NoUploadLinkOlderThan15Minutes", "s3:PutObject", MAXIMUM_UPLOAD_SECONDS),
])
def test_links_end_when_media_says_they_do(sid, action, seconds):
    rule = statement("bucket-policy", sid)
    assert (rule["Effect"], rule["Principal"], rule["Action"], rule["Resource"]) == ("Deny", "*", action, OBJECTS + "*")
    assert rule["Condition"] == {"NumericGreaterThan": {"s3:signatureAge": str(seconds * 1000)}}


def test_the_bucket_policy_allows_nobody_anything():
    assert {s["Effect"] for s in read("bucket-policy")["Statement"]} == {"Deny"}
    assert set(read("public-access-block").values()) == {True}


def test_media_may_use_its_own_folders_and_nothing_else():
    used = {OBJECTS + name("*") for name in (objects.incoming, objects.original, objects.thumbnail)}
    allowed = statement("media-role-policy", "OwnObjectsOnly")
    assert set(allowed["Resource"]) == used
    assert set(allowed["Action"]) == {"s3:GetObject", "s3:PutObject", "s3:DeleteObject"}
    assert [s["Action"] for s in read("media-role-policy")["Statement"][1:]] == ["s3:ListBucket"]


def test_clients_write_only_unchecked_uploads_and_these_do_not_stay():
    assert statement("bucket-policy", "UploadLinksReachOnlyIncoming")["NotResource"] == OBJECTS + objects.incoming("*")
    rule = next(r for r in read("lifecycle")["Rules"] if "Expiration" in r)
    assert (rule["Filter"]["Prefix"], rule["Expiration"]) == (objects.incoming(""), {"Days": 1})


def test_browsers_may_send_the_signed_headers_from_one_origin():
    (rule,) = read("cors")["CORSRules"]
    assert rule["AllowedOrigins"] == ["https://WEB_APP_HOST"] and rule["AllowedMethods"] == ["GET", "PUT"]
    assert set(rule["AllowedHeaders"]) == {"content-type", "if-none-match", "x-amz-checksum-sha256"}
