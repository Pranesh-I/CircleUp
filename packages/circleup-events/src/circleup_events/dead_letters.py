"""Sends the messages of a dead-letter queue again (CU-052).

Services have no rights on dead-letter queues. ``node scripts/infra/dead-letters.mjs`` creates a broker user
for one run, runs this module in the service's container and passes the user on standard input.
"""
from __future__ import annotations

import asyncio
import json
import sys
from dataclasses import replace

import aio_pika

from .config import BrokerSettings

TIMEOUT = 10.0


async def resend(connection: aio_pika.abc.AbstractConnection, queue: str) -> int:
    """Move the messages now in ``<queue>.dead`` back to ``queue``. Returns how many.

    A message leaves the dead-letter queue only after the broker confirmed its copy. An interruption in
    between can duplicate it, and the consumer's inbox then ignores the second one.
    """
    channel = await connection.channel(publisher_confirms=True, on_return_raises=True)
    dead = await channel.get_queue(f"{queue}.dead", ensure=False)
    sent, waiting = 0, 1
    # Not "until empty": a message that fails again comes back while this runs.
    while sent < waiting:
        message = await dead.get(fail=False, timeout=TIMEOUT)
        if message is None:
            break
        if sent == 0:
            waiting += message.message_count or 0
        # user_id is the original producer, which the consumer checks.
        copy = aio_pika.Message(message.body, message_id=message.message_id, user_id=message.user_id,
                                content_type=message.content_type, delivery_mode=aio_pika.DeliveryMode.PERSISTENT)
        await channel.default_exchange.publish(copy, queue, mandatory=True, timeout=TIMEOUT)
        await message.ack()
        sent += 1
    return sent


async def main() -> None:
    given = json.load(sys.stdin)
    settings = replace(BrokerSettings.from_env(), service=given["user"], password=given["password"])
    async with await settings.connect() as connection:
        print(await resend(connection, given["queue"]))


if __name__ == "__main__":
    asyncio.run(main())
