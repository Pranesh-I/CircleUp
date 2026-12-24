"""The decoder's own process: ``python -m media_svc.decoder inspect|thumbnail``. See images.py, which starts it.

It starts for every image, so it imports nothing that it does not need.
"""
from __future__ import annotations

import io
import json
import sys
from typing import TYPE_CHECKING

from .cleaner import Broken, clean

if TYPE_CHECKING:  # the service imports this module too, and does not need the decoders in its memory
    from PIL import Image

#: Memory for one decoded image. Together with the service it must fit into the container's 256 MB.
MAXIMUM_DECODED_BYTES = 100_000_000
#: Also limits the time for formats that decode in little memory.
MAXIMUM_PIXELS = 64_000_000
THUMBNAIL_SIDE = 512
#: Address space of the process: the interpreter and its libraries, and the image.
ADDRESS_SPACE = 512 * 1024 * 1024
CPU_SECONDS = 10
#: Exit status for bytes that are not an acceptable image.
REFUSED = 3
ORIENTATION = 0x0112

#: A JPEG with a second picture inside, as many phones make them, is called MPO by the decoder.
TYPES = {"JPEG": "image/jpeg", "MPO": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}


class NotAnImage(Exception):
    """The bytes are not a complete image of an accepted type, or it is too large to decode."""


def _load(data: bytes, draft: int) -> tuple[Image.Image, tuple[int, int]]:
    """The decoded image and its full size. JPEG may be decoded at a reduced size, but not below ``draft`` pixels a side."""
    from PIL import Image

    try:
        # No other decoder is tried, whatever the bytes look like.
        image: Image.Image = Image.open(io.BytesIO(data), formats=["JPEG", "PNG", "WEBP"])
        size = image.size
        if size[0] * size[1] > MAXIMUM_PIXELS or size[0] * size[1] * _bytes_per_pixel(image) > MAXIMUM_DECODED_BYTES:
            raise NotAnImage
        if image.format in ("JPEG", "MPO"):
            image.draft("RGB", (draft, draft))
        image.load()
    except MemoryError:
        raise
    except Exception as error:  # noqa: BLE001 - the decoders raise many types for damaged files
        raise NotAnImage from error
    return image, size


def _bytes_per_pixel(image: Image.Image) -> float:
    """Peak memory for decoding and shrinking, measured with Pillow 13. A reduced JPEG needs next to nothing."""
    if image.format == "WEBP":
        return 16
    if image.format == "PNG":
        return 8.5 if image.mode in ("RGBA", "LA", "PA") or "transparency" in image.info else 4.5
    return 7 if image.info.get("progressive") else 0.5


def _orientation(image: Image.Image) -> int:
    value = image.getexif().get(ORIENTATION, 1)
    return value if value in range(1, 9) else 1


def inspect(data: bytes) -> tuple[dict[str, str | int], bytes]:
    """What the image is, and the file without its metadata."""
    from PIL import Image

    # Decodes every part of the file, at the smallest scale, which saves memory.
    image, (width, height) = _load(data, draft=1)
    content_type, orientation = TYPES[image.format or ""], _orientation(image)
    del image  # makes room for the second copy of the file
    try:
        cleaned = clean(data, content_type, orientation)
        with Image.open(io.BytesIO(cleaned), formats=["JPEG", "PNG", "WEBP"]) as result:
            if (TYPES[result.format or ""], result.size) != (content_type, (width, height)):
                raise Broken("no longer the same picture")
    except (Broken, OSError, SyntaxError, ValueError) as error:
        raise NotAnImage from error
    if orientation >= 5:  # lying on its side
        width, height = height, width
    return {"content_type": content_type, "width": width, "height": height}, cleaned


def thumbnail(data: bytes) -> bytes:
    from PIL import Image, ImageOps

    image, _ = _load(data, draft=THUMBNAIL_SIDE)
    orientation = _orientation(image)
    if image.mode not in ("RGB", "RGBA", "L"):
        image = image.convert("RGBA" if "transparency" in image.info or image.mode in ("LA", "PA") else "RGB")
    image.thumbnail((THUMBNAIL_SIDE, THUMBNAIL_SIDE))
    # Onto a new image: JPEG has no transparency, and nothing but the pixels is carried over.
    clean = Image.new("RGB", image.size, "white")
    clean.paste(image, mask=image if image.mode == "RGBA" else None)
    if orientation != 1:
        clean.getexif()[ORIENTATION] = orientation
        clean = ImageOps.exif_transpose(clean)
    output = io.BytesIO()
    clean.save(output, "JPEG", quality=80, optimize=True, exif=b"")
    return output.getvalue()


def _limit_resources() -> None:
    if sys.platform == "win32":  # for work on a developer's computer; the service runs on Linux
        return
    import resource

    resource.setrlimit(resource.RLIMIT_AS, (ADDRESS_SPACE, ADDRESS_SPACE))
    resource.setrlimit(resource.RLIMIT_CPU, (CPU_SECONDS, CPU_SECONDS))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    try:
        # If the container runs out of memory, the kernel ends this process and not the service.
        with open("/proc/self/oom_score_adj", "w", encoding="ascii") as file:
            file.write("1000")
    except OSError:
        pass


def main() -> int:
    _limit_resources()
    data = sys.stdin.buffer.read()
    try:
        if sys.argv[1] == "inspect":
            facts, cleaned = inspect(data)
            sys.stdout.buffer.write(json.dumps(facts).encode() + b"\n")
            result = cleaned
        else:
            result = thumbnail(data)
    except NotAnImage:
        return REFUSED
    sys.stdout.buffer.write(result)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
