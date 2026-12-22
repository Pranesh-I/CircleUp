# CircleUp notification-svc image (CU-013). Build from the repository root:
#   docker build -f services/notification-svc/Dockerfile -t circleup/notification-svc:dev .
# The root .dockerignore admits only shared platform code, locks and service
# sources; secrets are mounted at runtime and never copied into the image.

# --- dependencies: hash-locked wheels only, no compilers in the final image ---
FROM python:3.13-alpine@sha256:2dafa4c95926379dcc636436837cce19e084c7c42cf65f141e011529febca06e AS deps
COPY packages/circleup-grpc/requirements.lock.txt /tmp/requirements.lock.txt
COPY packages/circleup-db/requirements.lock.txt /tmp/requirements-db.lock.txt
COPY packages/circleup-events/requirements.lock.txt /tmp/requirements-events.lock.txt
RUN python -m venv /opt/venv \
 && /opt/venv/bin/pip install --no-cache-dir --disable-pip-version-check \
      --only-binary=:all: --require-hashes -r /tmp/requirements.lock.txt -r /tmp/requirements-db.lock.txt \
      -r /tmp/requirements-events.lock.txt \
 && /opt/venv/bin/pip uninstall --quiet --yes pip

# --- this service's own extra dependencies (usually none), kept out of the
#     shared layer so all eight images keep sharing it ---
FROM deps AS extras
COPY services/notification-svc/requirements.lock.txt /tmp/service.lock.txt
RUN mkdir -p /opt/extra \
 && pip install --no-cache-dir --disable-pip-version-check --root-user-action=ignore \
      --only-binary=:all: --require-hashes --no-deps --target /opt/extra -r /tmp/service.lock.txt

# --- runtime ---
FROM python:3.13-alpine@sha256:2dafa4c95926379dcc636436837cce19e084c7c42cf65f141e011529febca06e
ENV PATH=/opt/venv/bin:$PATH \
    PYTHONPATH=/app:/opt/extra \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    CIRCLEUP_TLS_DIR=/run/secrets
# Security fixes newer than the pinned base image. Drop a line once the base has it.
# pip is a build tool; its bundled libraries would only add vulnerabilities here.
RUN apk add --no-cache 'busybox>=1.38.0-r12' 'busybox-binsh>=1.38.0-r12' 'ssl_client>=1.38.0-r12' 'sqlite-libs>=3.54.1-r1' \
 && pip uninstall --quiet --yes --root-user-action=ignore pip \
 && addgroup -S -g 10001 circleup \
 && adduser -S -D -H -u 10001 -G circleup -s /sbin/nologin circleup
COPY --from=deps /opt/venv /opt/venv
COPY packages/circleup-grpc/src/circleup_grpc /app/circleup_grpc
COPY packages/circleup-db/src/circleup_db /app/circleup_db
COPY packages/circleup-events/src/circleup_events /app/circleup_events
COPY packages/circleup-proto/src/circleup /app/circleup
# Everything above is identical in all eight images, so it is built and stored once.
COPY --from=extras /opt/extra /opt/extra
COPY services/notification-svc/src/notification_svc /app/notification_svc
# Precompile so the container can run with a read-only root filesystem.
RUN python -m compileall -q /app
ENV CIRCLEUP_SERVICE_NAME=notification-svc
USER 10001:10001
WORKDIR /app
EXPOSE 50059
STOPSIGNAL SIGTERM
# Timeout covers interpreter + grpc import on a loaded host; the RPC deadline is 3s.
HEALTHCHECK --interval=10s --timeout=10s --start-period=30s --retries=3 \
  CMD ["python", "-m", "circleup_grpc.health_probe", "--timeout", "3"]
ENTRYPOINT ["python", "-m", "notification_svc"]
