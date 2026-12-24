"""Synthetic pictures. No real photo is ever used."""
from __future__ import annotations

import io
import struct
import zlib

from PIL import Image, PngImagePlugin


def picture(kind: str = "JPEG", size: tuple[int, int] = (640, 480), mode: str = "RGB", **options) -> bytes:
    output = io.BytesIO()
    Image.effect_noise(size, 40).convert(mode).save(output, kind, **options)
    return output.getvalue()


def chunk(name: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + name + data + struct.pack(">I", zlib.crc32(name + data))


def segment(marker: int, body: bytes) -> bytes:
    """One part of a JPEG."""
    return struct.pack(">BBH", 0xFF, marker, len(body) + 2) + body


def profile() -> bytes:
    """The smallest thing that looks like a colour profile."""
    return struct.pack(">I", 132) + bytes(32) + b"acsp" + bytes(92)


def private_picture(kind: str, orientation: int = 1) -> bytes:
    """As from a phone: the place in EXIF and in XMP, the camera, its owner, a comment and a colour profile."""
    exif = Image.Exif()
    exif[0x0112] = orientation
    exif[0x010F], exif[0x013B], exif[0x9286] = "SyntheticCamera", "secret owner", "secret note"
    exif.get_ifd(0x8825).update({1: "N", 2: (12.0, 34.0, 56.0), 3: "E", 4: (65.0, 43.0, 21.0)})
    exif.get_ifd(0x8769)[0xA431] = "secret serial number"
    xmp = (b'<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf exif:GPSLatitude="12,34.56N" exif:GPSLongitude="65,43.21E">secret</rdf>'
           b"</x:xmpmeta>")
    options: dict = {"exif": exif, "icc_profile": profile()}
    if kind == "PNG":
        options["pnginfo"] = PngImagePlugin.PngInfo()
        options["pnginfo"].add_itxt("XML:com.adobe.xmp", xmp.decode())
        options["pnginfo"].add_text("Comment", "secret comment")
    else:
        options["xmp"] = xmp
    if kind == "JPEG":
        options["comment"] = b"secret comment"
    return picture(kind, **options)


def png_bomb(width: int, height: int) -> bytes:
    """A complete, valid PNG of one colour with one bit per pixel: tiny as a file, huge when decoded."""
    packer = zlib.compressobj(9)
    row = b"\x00" * (width // 8 + 1 + 1)
    data = b"".join(packer.compress(row) for _ in range(height)) + packer.flush()
    header = struct.pack(">IIBBBBB", width, height, 1, 0, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", data) + chunk(b"IEND", b"")


def claiming(data: bytes, width: int, height: int) -> bytes:
    """A small lossless WebP whose header claims other dimensions."""
    at = data.index(b"VP8L") + 9
    bits = int.from_bytes(data[at:at + 4], "little") & ~((1 << 28) - 1)
    return data[:at] + (bits | (width - 1) | (height - 1) << 14).to_bytes(4, "little") + data[at + 4:]
