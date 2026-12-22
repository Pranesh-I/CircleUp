"""Sanitized CU-010 API access check using the official LiveKit SDK."""
import argparse
import asyncio
import os
from datetime import timedelta
from pathlib import Path
from urllib.parse import urlparse
from uuid import uuid4

from livekit import api


def configuration(filename):
    values = {}
    if filename:
        for line in Path(filename).read_text(encoding="utf-8-sig").splitlines():
            if line.strip() and not line.lstrip().startswith("#"):
                key, separator, value = line.partition("=")
                if separator and key.strip() in {"LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"}:
                    values[key.strip()] = value.strip()
    for key in ("LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"):
        values[key] = os.environ.get(key) or values.get(key, "")
        if not values[key] or "replace-with" in values[key]:
            raise ValueError(f"Missing required configuration: {key}")
    url = urlparse(values["LIVEKIT_URL"])
    if url.scheme not in {"wss", "https"} or not url.hostname or url.username or url.password or url.query or url.fragment:
        raise ValueError("LIVEKIT_URL must be an HTTPS/WSS endpoint without embedded credentials")
    return values


async def check(values, room_lifecycle):
    name = f"cu010-access-{uuid4().hex}"
    client = api.LiveKitAPI(url=values["LIVEKIT_URL"], api_key=values["LIVEKIT_API_KEY"], api_secret=values["LIVEKIT_API_SECRET"])
    try:
        await client.room.list_rooms(api.ListRoomsRequest(names=[name]))
        print("PASS: authenticated room-list API access", flush=True)
        if not room_lifecycle:
            return
        # Only the unique room created by this invocation can be removed below.
        created = False
        try:
            await client.room.create_room(api.CreateRoomRequest(name=name, empty_timeout=60, max_participants=8))
            created = True
            print("PASS: temporary room creation", flush=True)
            rooms = await client.room.list_rooms(api.ListRoomsRequest(names=[name]))
            assert any(room.name == name for room in rooms.rooms), "created room absent from filtered room list"
            print("PASS: created room present in filtered list before cleanup", flush=True)
            # Generate via established SDK; never emit the bearer token.
            token = (api.AccessToken(values["LIVEKIT_API_KEY"], values["LIVEKIT_API_SECRET"])
                     .with_identity(f"cu010-probe-{uuid4().hex}")
                     .with_ttl(timedelta(seconds=60))
                     .with_grants(api.VideoGrants(room_join=True, room=name, can_publish=False, can_subscribe=True))
                     .to_jwt())
            assert token
            print("PASS: SDK room-scoped participant token generation (token suppressed)", flush=True)
            del token
        finally:
            if created:
                await client.room.delete_room(api.DeleteRoomRequest(room=name))
                for attempt in range(10):
                    rooms = await client.room.list_rooms(api.ListRoomsRequest(names=[name]))
                    if not any(room.name == name for room in rooms.rooms):
                        break
                    await asyncio.sleep(0.5)
                else:
                    raise RuntimeError("temporary room still listed after cleanup")
                print("PASS: temporary room deletion and filtered-list absence", flush=True)
    finally:
        await client.aclose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env-file", help="Ignored private backend configuration path; values are never printed")
    parser.add_argument("--room-lifecycle", action="store_true", help="Create/list/delete a unique temporary validation room")
    args = parser.parse_args()
    try:
        asyncio.run(asyncio.wait_for(check(configuration(args.env_file), args.room_lifecycle), timeout=60))
    except Exception as error:
        # SDK exception messages can contain URLs/headers: emit only the category.
        print(f"FAIL: LiveKit access check ({type(error).__name__}); no credentials or tokens printed")
        raise SystemExit(1)
