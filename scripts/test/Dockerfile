# Local test image: pinned Python plus hash-locked tools. The repository itself is
# mounted read-only at run time, so editing code never needs a rebuild.
FROM python:3.13-alpine@sha256:2dafa4c95926379dcc636436837cce19e084c7c42cf65f141e011529febca06e
COPY requirements-dev.lock.txt /tmp/requirements-dev.lock.txt
# The cache mount keeps downloaded wheels between lock changes, outside the image.
RUN --mount=type=cache,target=/root/.cache/pip pip install --disable-pip-version-check --only-binary=:all: \
      --require-hashes -r /tmp/requirements-dev.lock.txt
USER 65534:65534
