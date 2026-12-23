# Local test image: pinned Python plus hash-locked tools. The repository itself is
# mounted read-only at run time, so editing code never needs a rebuild.
FROM python:3.13-slim-trixie@sha256:608ead88b4be5e5f73e861b3fc7cc07076c9565a907051140a252e4d7be36534
COPY requirements-dev.lock.txt /tmp/requirements-dev.lock.txt
# The cache mount keeps downloaded wheels between lock changes, outside the image.
RUN --mount=type=cache,target=/root/.cache/pip pip install --disable-pip-version-check --only-binary=:all: \
      --require-hashes -r /tmp/requirements-dev.lock.txt
USER 65534:65534
