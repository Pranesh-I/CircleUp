# Disposable tool image: MinIO's own Python library for setup, the AWS SDK for checks. Holds no credentials.
FROM python:3.13-alpine@sha256:2dafa4c95926379dcc636436837cce19e084c7c42cf65f141e011529febca06e
COPY requirements.lock.txt /tmp/requirements.lock.txt
RUN pip install --no-cache-dir --disable-pip-version-check --root-user-action=ignore --only-binary=:all: --require-hashes -r /tmp/requirements.lock.txt
USER 65534:65534
