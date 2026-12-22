"""Checks against the running gateway, run by verify-stack.mjs from edge_net only."""
from __future__ import annotations

import http.client
import json
import socket
import ssl
import sys


def request(path: str, headers: dict[str, str] | None = None) -> tuple[int, dict, dict]:
    context = ssl.create_default_context(cafile="/run/secrets/ca.crt")
    connection = http.client.HTTPSConnection("api-gateway", 8080, context=context, timeout=15)
    connection.request("GET", path, headers=headers or {})
    response = connection.getresponse()
    return response.status, {k.lower(): v for k, v in response.getheaders()}, json.loads(response.read())


def main() -> int:
    status, _, body = request("/healthz")
    assert (status, body) == (200, {"status": "ok"}), body
    status, _, body = request("/readyz")
    assert status == 200 and body["status"] == "ok" and len(body["services"]) == 8, body
    print("PASS: gateway serves TLS as api-gateway and reaches all eight services over mTLS")

    status, headers, body = request("/v1/me", {"X-Request-ID": sys.argv[1]})
    assert status == 401 and headers["x-request-id"] == sys.argv[1], (status, body)
    status, _, body = request("/v1/me", {"X-Request-ID": sys.argv[1], "Authorization": "Bearer invalid"})
    # 501 until the Identity track builds ResolvePrincipal, 401 afterwards.
    assert status in (401, 501) and body["error"]["requestId"] == sys.argv[1], (status, body)
    print(f"PASS: unauthenticated requests are refused (invalid token: {status} {body['error']['reason']})")

    with socket.create_connection(("api-gateway", 8080), 5) as plain:
        plain.sendall(b"GET /healthz HTTP/1.1\r\nHost: api-gateway\r\n\r\n")
        try:
            assert not plain.recv(64).startswith(b"HTTP/1.1 200"), "plaintext accepted"
        except ConnectionResetError:
            pass
    for name in ("identity-svc", "postgres"):
        try:
            socket.getaddrinfo(name, None)
        except socket.gaierror:
            continue
        raise AssertionError(f"{name} is reachable from edge_net")
    print("PASS: plaintext is refused; services and databases are not visible from edge_net")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
