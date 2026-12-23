"""Verification only: the administrator makes another bucket with an object, which Media must not reach."""
import io
import ssl

import urllib3
from minio import Minio

http = urllib3.PoolManager(ssl_context=ssl.create_default_context(cafile="/run/secrets/ca.crt"))
with open("/run/secrets/object_storage_password", encoding="ascii") as file:
    storage = Minio(endpoint="object-storage:9000", access_key="circleup_bootstrap", secret_key=file.read(),
                    region="ap-south-1", http_client=http)
storage.make_bucket("check-foreign")
storage.put_object("check-foreign", "theirs", io.BytesIO(b"x"), 1)
