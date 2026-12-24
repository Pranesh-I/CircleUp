"""Reads uploaded images, which nobody has checked yet.

The decoder runs in a process of its own (decoder.py) with limited memory and time. A file that crashes it,
hangs it or fills its memory cannot take the service down with it.

The type comes from the bytes, never from a name or a header. What an image would need when decoded is
estimated from its header first, so a small file that unpacks to gigabytes is refused without unpacking it.
"""
from __future__ import annotations

import asyncio
import json
import os
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field

from .decoder import REFUSED, NotAnImage

__all__ = ["DecoderFailed", "ImageInfo", "ImageReader", "NoRoom", "NotAnImage"]

THUMBNAIL_TYPE = "image/jpeg"
TIMEOUT_SECONDS = 10.0
#: Originals of up to 10 MB in the service's memory at the same time: one being decoded, one being read or written.
ORIGINALS_IN_MEMORY = 2
#: Below the 5 seconds that a caller waits by default, so that it gets an answer.
ROOM_WAIT_SECONDS = 2.0


class NoRoom(Exception):
    """Too many originals are being handled at the moment. Trying again later helps."""


class DecoderFailed(Exception):
    """The decoder crashed or took too long. This says nothing certain about the image."""


@dataclass(frozen=True)
class ImageInfo:
    content_type: str
    #: As displayed, after the rotation that the camera recorded.
    width: int
    height: int
    #: The file without its metadata. Only this may be stored for others.
    data: bytes = field(default=b"", compare=False, repr=False)


class ImageReader:
    """Decodes one image at a time: two would not fit into the container's memory."""

    def __init__(self) -> None:
        self._turn = asyncio.Lock()
        self._room = asyncio.Semaphore(ORIGINALS_IN_MEMORY)

    @asynccontextmanager
    async def room(self) -> AsyncIterator[None]:
        """Hold this from before an original is read until its bytes are no longer needed. In order of arrival."""
        try:
            async with asyncio.timeout(ROOM_WAIT_SECONDS):
                await self._room.acquire()
        except TimeoutError:
            raise NoRoom from None
        try:
            yield
        finally:
            self._room.release()

    async def inspect(self, data: bytes) -> ImageInfo:
        """Decode the whole image, so that a damaged file is refused, and remove its metadata."""
        facts, _, cleaned = (await self._decode("inspect", data)).partition(b"\n")
        return ImageInfo(**json.loads(facts), data=cleaned)

    async def thumbnail(self, data: bytes) -> bytes:
        """A small JPEG without any of the original's metadata, such as the place where it was taken."""
        return await self._decode("thumbnail", data)

    async def _decode(self, command: str, data: bytes) -> bytes:
        async with self._turn:
            # Nothing of the service's environment, which names its credentials.
            environment = {key: os.environ[key] for key in ("PATH", "PYTHONPATH", "SYSTEMROOT") if key in os.environ}
            process = await asyncio.create_subprocess_exec(
                sys.executable, "-m", "media_svc.decoder", command, env=environment, stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
            try:
                async with asyncio.timeout(TIMEOUT_SECONDS):
                    output, _ = await process.communicate(data)
            except TimeoutError:
                raise DecoderFailed("too slow") from None
            finally:
                # Also when the caller gave up.
                if process.returncode is None:
                    process.kill()
                    await process.wait()
        if process.returncode == REFUSED:
            raise NotAnImage
        if process.returncode != 0:
            raise DecoderFailed(f"status {process.returncode}")
        return output
