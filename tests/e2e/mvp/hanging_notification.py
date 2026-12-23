"""Test only: a Notification service that takes every call and never answers."""
import asyncio
import pathlib

import grpc

from circleup.notification.v1 import notification_pb2_grpc as rpc
from circleup_grpc.registry import SERVICE_PORTS


class Hanging(rpc.NotificationServiceServicer):
    async def SendDirectMessage(self, request, context):
        print("call taken", flush=True)
        await asyncio.sleep(60)

async def main():
    d = pathlib.Path("/run/secrets")

    def read(name):
        return (d / name).read_bytes()

    server = grpc.aio.server()
    rpc.add_NotificationServiceServicer_to_server(Hanging(), server)
    server.add_secure_port(f"0.0.0.0:{SERVICE_PORTS['notification-svc']}", grpc.ssl_server_credentials(
        [(read("tls.key"), read("tls.crt"))], read("ca.crt"), True))
    await server.start()
    print("ready", flush=True)
    await server.wait_for_termination()
asyncio.run(main())
