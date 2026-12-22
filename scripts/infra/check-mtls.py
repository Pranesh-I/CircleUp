"""CU-011 TLS probes only; domain gRPC implementations belong to CU-012."""
import argparse
import socket
import ssl
import time
from pathlib import Path

IDENTITIES = {
    "identity-svc": 50051, "group-svc": 50052, "expense-svc": 50054,
    "location-svc": 50055, "media-svc": 50056, "call-svc": 50057,
    "event-svc": 50058, "notification-svc": 50059,
}
SECRETS = Path("/run/secrets")


def server(name, port):
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.verify_mode = ssl.CERT_REQUIRED
    context.load_verify_locations(SECRETS / "ca.crt")
    context.load_cert_chain(SECRETS / "tls.crt", SECRETS / "tls.key")
    with socket.create_server(("0.0.0.0", port)) as listener:
        print(f"READY: {name}: TLS client certificate required", flush=True)
        while True:
            connection, _ = listener.accept()
            connection.settimeout(5)
            try:
                with context.wrap_socket(connection, server_side=True) as secured:
                    identities = {
                        value for kind, value in secured.getpeercert().get("subjectAltName", ())
                        if kind == "URI"
                    }
                    # Example probe policy, not the future domain authorization policy.
                    authorized = identities == {"spiffe://circleup.local/api-gateway"}
                    secured.sendall(b"OK\n" if authorized else b"DENY\n")
            except (ssl.SSLError, OSError):
                # No raw certificates, network metadata or credentials in logs.
                connection.close()


def connect(host, port, *, hostname=None, certificate="gateway", trust="ca.crt"):
    context = ssl.create_default_context(cafile=SECRETS / trust)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    if certificate:
        context.load_cert_chain(SECRETS / f"{certificate}.crt", SECRETS / f"{certificate}.key")
    with socket.create_connection((host, port), timeout=5) as connection:
        with context.wrap_socket(connection, server_hostname=hostname or host) as secured:
            return secured.recv(32)


def rejected(label, host, port, **options):
    try:
        connect(host, port, **options)
    except ssl.SSLError:
        print(f"PASS: {label}", flush=True)
        return
    raise AssertionError(f"{label}: TLS connection unexpectedly accepted")


def client():
    # Only connection refusal during startup is retried; TLS failures fail immediately.
    for name, port in IDENTITIES.items():
        for attempt in range(30):
            try:
                response = connect(name, port)
                break
            except ConnectionRefusedError:
                if attempt == 29:
                    raise
                time.sleep(1)
        assert response == b"OK\n", f"{name}: authorized request rejected"
        print(f"PASS: {name}: verified server identity and client-certificate handshake", flush=True)
        rejected(f"{name}: missing client certificate rejected", name, port, certificate=None)
        rejected(f"{name}: untrusted client certificate rejected", name, port, certificate="untrusted")
        rejected(f"{name}: untrusted server CA rejected", name, port, trust="untrusted.crt")
        rejected(f"{name}: wrong server hostname rejected", name, port, hostname="wrong-service.invalid")
        assert connect(name, port, certificate="unauthorized") == b"DENY\n", f"{name}: unauthorized workload admitted"
        print(f"PASS: {name}: CA-trusted but unauthorized workload denied", flush=True)
        with socket.create_connection((name, port), timeout=5) as raw:
            raw.settimeout(5)
            raw.sendall(b"GET / HTTP/1.0\r\n\r\n")
            try:
                response = raw.recv(32)
                assert response == b"", f"{name}: plaintext request accepted"
            except ConnectionResetError:
                pass
        print(f"PASS: {name}: plaintext request rejected", flush=True)
    # A runtime container must never see CA signing credentials.
    assert not (SECRETS / "ca.key").exists()
    assert not (SECRETS / "ca.pass").exists()
    print("PASS: all eight services; no signing credentials mounted", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["server", "client", "ready"])
    parser.add_argument("--identity", choices=IDENTITIES)
    args = parser.parse_args()
    if args.mode in {"server", "ready"}:
        if not args.identity:
            parser.error("server/ready requires --identity")
        if args.mode == "ready":
            with socket.create_connection(("127.0.0.1", IDENTITIES[args.identity]), timeout=2):
                pass
        else:
            server(args.identity, IDENTITIES[args.identity])
    else:
        client()
