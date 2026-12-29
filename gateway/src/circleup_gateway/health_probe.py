"""Container liveness probe over the gateway's own TLS listener. Exit 0 when live."""
from __future__ import annotations

import asyncio
import os
import ssl
import sys
from pathlib import Path

from . import SERVICE_NAME


async def check(ca_file: Path, host: str = "127.0.0.1", port: int = 8080) -> bool:
    context = ssl.create_default_context(cafile=str(ca_file))
    reader, writer = await asyncio.open_connection(host, port, ssl=context, server_hostname=SERVICE_NAME)
    try:
        writer.write(f"GET /healthz HTTP/1.1\r\nHost: {SERVICE_NAME}\r\nConnection: close\r\n\r\n".encode())
        await writer.drain()
        return (await reader.readline()).split()[1:2] == [b"200"]
    finally:
        writer.close()


def main() -> int:
    ca_file = Path(os.environ.get("CIRCLEUP_TLS_DIR") or "/run/secrets") / "ca.crt"
    try:
        live = asyncio.run(asyncio.wait_for(check(ca_file), 3))
    except (OSError, TimeoutError) as exc:
        print(f"health: {type(exc).__name__}", file=sys.stderr)
        return 1
    print("health: live" if live else "health: not live")
    return 0 if live else 1


if __name__ == "__main__":
    raise SystemExit(main())
