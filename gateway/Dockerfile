# CircleUp API gateway image (CU-018). Build from the repository root:
#   docker build -f gateway/Dockerfile -t circleup/api-gateway:dev .

# --- dependencies: hash-locked wheels only, no compilers in the final image ---
FROM python:3.13-slim-trixie@sha256:608ead88b4be5e5f73e861b3fc7cc07076c9565a907051140a252e4d7be36534 AS deps
COPY packages/circleup-grpc/requirements.lock.txt /tmp/requirements.lock.txt
COPY gateway/requirements.lock.txt /tmp/requirements-gateway.lock.txt
RUN python -m venv /opt/venv \
 && /opt/venv/bin/pip install --no-cache-dir --disable-pip-version-check \
      --only-binary=:all: --require-hashes -r /tmp/requirements.lock.txt -r /tmp/requirements-gateway.lock.txt \
 && /opt/venv/bin/pip uninstall --quiet --yes pip

# --- runtime ---
FROM python:3.13-slim-trixie@sha256:608ead88b4be5e5f73e861b3fc7cc07076c9565a907051140a252e4d7be36534
ENV PATH=/opt/venv/bin:$PATH \
    PYTHONPATH=/app \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    CIRCLEUP_TLS_DIR=/run/secrets
# pip is a build tool; its bundled libraries would only add vulnerabilities here.
RUN pip uninstall --quiet --yes --root-user-action=ignore pip \
 && groupadd --system --gid 10001 circleup \
 && useradd --system --no-create-home --uid 10001 --gid circleup --shell /usr/sbin/nologin circleup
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
