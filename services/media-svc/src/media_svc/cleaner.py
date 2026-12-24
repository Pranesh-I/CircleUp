"""Removes everything from an image file that is not needed to show it, without compressing the picture again.

A photo can say where and when it was taken, with which camera, and by whom. Members can download originals, so
that must not be in them. Only known parts are copied; whatever is not on a list here is left out, or refused if
the picture may depend on it. This runs in the decoder's process, on bytes that the decoder has accepted.

Kept: the picture, its colour profile, and its orientation, written anew.
"""
from __future__ import annotations

import re
import struct
import zlib

__all__ = ["Broken", "clean"]

MAXIMUM_PROFILE_BYTES = 4_000_000


class Broken(Exception):
    """The structure of the file is damaged or unknown."""


def clean(data: bytes, content_type: str, orientation: int) -> bytes:
    """``orientation`` is the EXIF value, 1 to 8, that the result shall have."""
    exif = _exif(orientation) if orientation != 1 else b""
    try:
        return {"image/jpeg": _jpeg, "image/png": _png, "image/webp": _webp}[content_type](memoryview(data), exif)
    except (struct.error, IndexError) as error:
        raise Broken("the file ends too early") from error


def _exif(orientation: int) -> bytes:
    """A TIFF structure with this one value."""
    return struct.pack(">2sHIHHHIHHI", b"MM", 42, 8, 1, 0x0112, 3, 1, orientation, 0, 0)


def _profile(profile: bytes) -> bytes:
    """An ICC profile without anything after it, or nothing: viewers ignore a damaged one too."""
    size = int.from_bytes(profile[:4], "big")
    return profile[:size] if 128 <= size <= len(profile) and profile[36:40] == b"acsp" else b""


# --- JPEG -------------------------------------------------------------------------------------------------

_SOI, _EOI, _SOS, _APP0, _APP1, _APP2, _APP14, _APP15, _COM = 0xD8, 0xD9, 0xDA, 0xE0, 0xE1, 0xE2, 0xEE, 0xEF, 0xFE
_FRAMES = {0xC0, 0xC1, 0xC2, 0xC9, 0xCA}  # baseline, extended, progressive; the last two with arithmetic coding
_TABLES = {0xC4, 0xCC, 0xDB, 0xDD}  # Huffman, arithmetic, quantization, restart interval
#: Ends the compressed data of a scan: any marker but the restarts, which are part of it.
_AFTER_SCAN = re.compile(rb"\xff+[\x01-\xcf\xd8-\xfe]")
_ICC = b"ICC_PROFILE\x00"


def _segment(marker: int, body: bytes | memoryview) -> bytes:
    return struct.pack(">BBH", 0xFF, marker, len(body) + 2) + body


def _jpeg(data: memoryview, exif: bytes) -> bytes:
    if data[:2] != b"\xff\xd8":
        raise Broken("not a JPEG")
    head: list[bytes] = []  # what the file says about itself, written anew
    picture: list[bytes | memoryview] = []
    profile: dict[int, bytes] = {}
    at, frames, scans = 2, 0, 0
    while True:
        if data[at] != 0xFF:
            raise Broken("no marker where one must be")
        while data[at] == 0xFF:  # may be repeated as filling
            at += 1
        marker = data[at]
        at += 1
        if marker == _EOI:
            break  # and with it whatever follows: second pictures, films
        size, = struct.unpack_from(">H", data, at)
        body = data[at + 2:at + size]
        if size < 2 or at + size > len(data):
            raise Broken("a segment ends too early")
        at += size
        if marker in _FRAMES or marker in _TABLES:
            frames += marker in _FRAMES
            picture.append(_segment(marker, body))
        elif marker == _SOS:
            end = _AFTER_SCAN.search(data, at)
            if end is None or frames != 1:
                raise Broken("a scan without its frame or its end")
            picture += [_segment(marker, body), data[at:end.start()]]
            at = end.start()
            scans += 1
        elif marker == _APP0 and body[:5] == b"JFIF\x00" and len(body) >= 14:
            if not head:
                head.append(_segment(marker, bytes(body[:12]) + b"\x00\x00"))  # without its thumbnail
        elif marker == _APP14 and body[:5] == b"Adobe" and len(body) >= 12:
            picture.append(_segment(marker, body[:12]))  # says how the colours are stored
        elif marker == _APP2 and body[:12] == _ICC and len(body) > 14:
            profile[body[12]] = bytes(body[14:])
        elif not (_APP0 <= marker <= _APP15 or marker == _COM):
            raise Broken("an unknown marker")
    if frames != 1 or not scans:
        raise Broken("no picture")
    if exif:
        head.append(_segment(_APP1, b"Exif\x00\x00" + exif))
    colours = _profile(b"".join(part for _, part in sorted(profile.items())))
    parts = [colours[i:i + 65_000] for i in range(0, len(colours), 65_000)]
    head += [_segment(_APP2, _ICC + bytes([number, len(parts)]) + part) for number, part in enumerate(parts, 1)]
    return b"".join([b"\xff\xd8", *head, *picture, b"\xff\xd9"])


# --- PNG --------------------------------------------------------------------------------------------------

_PNG = b"\x89PNG\r\n\x1a\n"
#: What is copied, and how long it may be, so that nothing can hide behind the values.
_PNG_PARTS = {b"IHDR": 13, b"PLTE": 768, b"IDAT": 2**31, b"IEND": 0, b"tRNS": 256,
              b"cHRM": 32, b"gAMA": 4, b"sBIT": 4, b"sRGB": 1, b"cICP": 4, b"mDCV": 24, b"cLLI": 8}


def _chunk(name: bytes, body: bytes) -> bytes:
    return struct.pack(">I", len(body)) + name + body + struct.pack(">I", zlib.crc32(name + body))


def _png_profile(body: bytes) -> bytes:
    """The profile's name is free text, so it is not copied."""
    _, _, packed = body.partition(b"\x00")
    unpacker = zlib.decompressobj()
    try:
        profile = _profile(unpacker.decompress(packed[1:], MAXIMUM_PROFILE_BYTES))
    except zlib.error:
        return b""
    return _chunk(b"iCCP", b"icc\x00\x00" + zlib.compress(profile, 9)) if profile and unpacker.eof else b""


def _png(data: memoryview, exif: bytes) -> bytes:
    if data[:8] != _PNG:
        raise Broken("not a PNG")
    output: list[bytes | memoryview] = [_PNG]
    at, name = 8, b""
    while name != b"IEND":
        size, name = struct.unpack_from(">I4s", data, at)
        end = at + 12 + size
        if end > len(data) or zlib.crc32(data[at + 4:end - 4]) != int.from_bytes(data[end - 4:end], "big"):
            raise Broken("a damaged chunk")
        if (name == b"IHDR") != (at == 8):
            raise Broken("the header is not the first chunk")
        if size > _PNG_PARTS.get(name, size):
            raise Broken("a chunk is too long")
        if name in _PNG_PARTS:
            output.append(data[at:end])
            if name == b"IHDR" and exif:
                output.append(_chunk(b"eXIf", exif))
        elif name == b"iCCP":
            output.append(_png_profile(bytes(data[at + 8:end - 4])))
        elif name == b"acTL" or not name[0] & 0x20:  # an animation, or a chunk that a reader must understand
            raise Broken("an animation or an unknown critical chunk")
        at = end
    return b"".join(output)


# --- WebP -------------------------------------------------------------------------------------------------

_ICC_FLAG, _ALPHA_FLAG, _EXIF_FLAG, _ANIMATION_FLAG = 0x20, 0x10, 0x08, 0x02


def _riff(name: bytes, body: bytes | memoryview) -> bytes:
    return name + struct.pack("<I", len(body)) + body + b"\x00" * (len(body) % 2)


def _webp(data: memoryview, exif: bytes) -> bytes:
    if data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        raise Broken("not a WebP")
    end = 8 + struct.unpack_from("<I", data, 4)[0]
    if end > len(data):
        raise Broken("the file ends too early")
    chunks: dict[bytes, memoryview] = {}
    at = 12
    while at < end:
        name, size = struct.unpack_from("<4sI", data, at)
        body = data[at + 8:at + 8 + size]
        if at + 8 + size > end:
            raise Broken("a chunk ends too early")
        if name in (b"ANIM", b"ANMF"):
            raise Broken("an animation")
        if name in (b"VP8X", b"ICCP", b"ALPH", b"VP8 ", b"VP8L"):
            if name in chunks:
                raise Broken("a second picture")
            chunks[name] = body
        at += 8 + size + size % 2
    if (b"VP8 " in chunks) == (b"VP8L" in chunks):
        raise Broken("not exactly one picture")
    picture = b"".join(_riff(name, chunks[name]) for name in (b"ALPH", b"VP8 ", b"VP8L") if name in chunks)
    if b"VP8X" in chunks:
        header = chunks[b"VP8X"]
        if len(header) != 10 or header[0] & _ANIMATION_FLAG:
            raise Broken("an animation or a damaged header")
        profile = _profile(bytes(chunks.get(b"ICCP", b"")))
        flags = header[0] & _ALPHA_FLAG | (_ICC_FLAG if profile else 0) | (_EXIF_FLAG if exif else 0)
        picture = b"".join([_riff(b"VP8X", bytes([flags, 0, 0, 0]) + header[4:]), _riff(b"ICCP", profile) if profile else b"",
                            picture, _riff(b"EXIF", exif) if exif else b""])
    elif exif or b"ALPH" in chunks:
        raise Broken("extra parts without the header that announces them")
    return b"RIFF" + struct.pack("<I", len(picture) + 4) + b"WEBP" + picture
