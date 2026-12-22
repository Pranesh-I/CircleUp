# CircleUp API gateway image (CU-018). Build from the repository root:
#   docker build -f gateway/Dockerfile -t circleup/api-gateway:dev .

# --- dependencies: hash-locked wheels only, no compilers in the final image ---
FROM python:3.13-alpine@sha256:2dafa4c95926379dcc636436837cce19e084c7c42cf65f141e011529febca06e AS deps
COPY packages/circleup-grpc/requirements.lock.txt /tmp/requirements.lock.txt
COPY gateway/requirements.lock.txt /tmp/requirements-gateway.lock.txt
RUN python -m venv /opt/venv \
 && /opt/venv/bin/pip install --no-cache-dir --disable-pip-version-check \
      --only-binary=:all: --require-hashes -r /tmp/requirements.lock.txt -r /tmp/requirements-gateway.lock.txt \
 && /opt/venv/bin/pip uninstall --quiet --yes pip

# --- runtime ---
FROM python:3.13-alpine@sha256:2dafa4c95926379dcc636436837cce19e084c7c42cf65f141e011529febca06e
ENV PATH=/opt/venv/bin:$PATH \
    PYTHONPATH=/app \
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
COPY packages/circleup-proto/src/circleup /app/circleup
COPY gateway/src/circleup_gateway /app/circleup_gateway
RUN python -m compileall -q /app
USER 10001:10001
WORKDIR /app
EXPOSE 8080
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=10s --timeout=10s --start-period=30s --retries=3 \
  CMD ["python", "-m", "circleup_gateway.health_probe"]
ENTRYPOINT ["python", "-m", "circleup_gateway"]
