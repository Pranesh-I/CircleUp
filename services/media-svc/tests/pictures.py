"""Synthetic pictures. No real photo is ever used."""
from __future__ import annotations

import io
import struct
import zlib

from PIL import Image


def picture(kind: str = "JPEG", size: tuple[int, int] = (640, 480), mode: str = "RGB", **options) -> bytes:
    output = io.BytesIO()
    Image.effect_noise(size, 40).convert(mode).save(output, kind, **options)
    return output.getvalue()


def _chunk(name: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + name + data + struct.pack(">I", zlib.crc32(name + data))


def png_bomb(width: int, height: int) -> bytes:
    """A complete, valid PNG of one colour with one bit per pixel: tiny as a file, huge when decoded."""
    packer = zlib.compressobj(9)
    row = b"\x00" * (width // 8 + 1 + 1)
    data = b"".join(packer.compress(row) for _ in range(height)) + packer.flush()
    header = struct.pack(">IIBBBBB", width, height, 1, 0, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", header) + _chunk(b"IDAT", data) + _chunk(b"IEND", b"")


def claiming(data: bytes, width: int, height: int) -> bytes:
    """A small lossless WebP whose header claims other dimensions."""
    at = data.index(b"VP8L") + 9
    bits = int.from_bytes(data[at:at + 4], "little") & ~((1 << 28) - 1)
    return data[:at] + (bits | (width - 1) | (height - 1) << 14).to_bytes(4, "little") + data[at + 4:]
