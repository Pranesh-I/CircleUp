"""Originals say nothing about where, when, how and by whom they were taken (CU-079).

All data is synthetic. "secret" marks whatever must not reach other members.
"""
from __future__ import annotations

import io
import struct
import zlib

import pytest
from pictures import chunk, picture, private_picture, profile, segment
from PIL import Image, PngImagePlugin

from media_svc import decoder
from media_svc.decoder import NotAnImage

KINDS = ["JPEG", "PNG", "WEBP"]


def opened(data: bytes) -> Image.Image:
    image = Image.open(io.BytesIO(data))
    image.load()
    return image


def insert_jpeg(data: bytes, extra: bytes) -> bytes:
    return data[:2] + extra + data[2:]


def insert_png(data: bytes, extra: bytes) -> bytes:
    return data[:33] + extra + data[33:]


def insert_webp(data: bytes, extra: bytes) -> bytes:
    return b"RIFF" + struct.pack("<I", len(data) - 8 + len(extra)) + data[8:] + extra


@pytest.mark.parametrize("orientation", [1, 3, 6])
@pytest.mark.parametrize("kind", KINDS)
def test_only_the_picture_its_colours_and_its_orientation_remain(kind, orientation):
    data = private_picture(kind, orientation)
    before = opened(data)
    assert before.getexif().get_ifd(0x8825) and b"exif:GPSLatitude" in data  # the test means something
    facts, cleaned = decoder.inspect(data)
    after = opened(cleaned)
    assert (after.format, after.mode, after.size) == (kind, before.mode, before.size)
    assert after.tobytes() == before.tobytes()
    assert after.info["icc_profile"] == profile()
    assert dict(after.getexif()) == ({decoder.ORIENTATION: orientation} if orientation != 1 else {})
    assert not after.getexif().get_ifd(0x8825) and not after.getexif().get_ifd(0x8769)
    for trace in (b"secret", b"GPSLatitude", b"xmpmeta", b"SyntheticCamera"):  # long enough not to occur by chance
        assert trace not in cleaned
    assert (facts["width"], facts["height"]) == (before.size[::-1] if orientation == 6 else before.size)
    assert decoder.inspect(cleaned) == (facts, cleaned)  # nothing left to remove


@pytest.mark.parametrize(("kind", "options"), [
    ("JPEG", {}), ("JPEG", {"progressive": True}), ("JPEG", {"mode": "L"}), ("JPEG", {"mode": "CMYK"}),
    ("JPEG", {"restart_marker_blocks": 3}), ("JPEG", {"subsampling": 0, "quality": 100}),
    ("PNG", {"mode": "P"}), ("PNG", {"mode": "RGBA"}), ("PNG", {"mode": "1"}), ("PNG", {"mode": "LA"}),
    ("PNG", {"mode": "P", "transparency": 0}),
    ("WEBP", {}), ("WEBP", {"lossless": True}), ("WEBP", {"mode": "RGBA"}), ("WEBP", {"mode": "RGBA", "lossless": True}),
])
def test_every_kind_of_picture_stays_as_it_was(kind, options):
    data = picture(kind, **options)
    before, after = opened(data), opened(decoder.inspect(data)[1])
    assert (after.mode, after.size, after.info.get("transparency")) == (before.mode, before.size, before.info.get("transparency"))
    assert after.tobytes() == before.tobytes()


@pytest.mark.parametrize("kind", KINDS)
def test_what_follows_the_picture_is_gone(kind):
    data = picture(kind)
    film = b"\x00\x00\x00\x18ftypmp42 secret film" + private_picture("JPEG", 1)
    assert decoder.inspect(data + film)[1] == decoder.inspect(data)[1]


def test_a_phone_picture_with_a_second_one_and_a_film_is_accepted_without_them():
    first, output = Image.effect_noise((64, 32), 40).convert("RGB"), io.BytesIO()
    first.save(output, "MPO", save_all=True, append_images=[Image.new("RGB", (64, 32), "blue")])
    data = output.getvalue() + b"secret film"
    assert opened(data).format == "MPO"
    facts, cleaned = decoder.inspect(data)
    after = opened(cleaned)
    assert facts["content_type"] == "image/jpeg" and after.format == "JPEG"
    assert after.tobytes() == opened(data).tobytes()
    assert cleaned.count(b"\xff\xd8\xff") == 1 and b"MPF\x00" not in cleaned and b"secret" not in cleaned


def test_embedded_thumbnails_and_makers_notes_are_gone():
    small = picture(size=(16, 16))
    data = insert_jpeg(picture(), segment(0xE0, b"JFXX\x00\x10" + small) + segment(0xE1, b"http://ns.adobe.com/xmp/extension/\x00secret")
                       + segment(0xED, b"Photoshop 3.0\x008BIM secret") + segment(0xEB, b"secret") + segment(0xFE, b"secret"))
    cleaned = decoder.inspect(data)[1]
    assert b"secret" not in cleaned and b"JFXX" not in cleaned and cleaned.count(b"\xff\xd8\xff") == 1


def test_a_thumbnail_inside_the_jfif_header_is_gone():
    data = picture()
    assert data[2:4] == b"\xff\xe0"
    header = b"JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x02\x02" + b"secret secret"[:12]
    cleaned = decoder.inspect(data[:2] + segment(0xE0, header) + data[20:])[1]
    assert b"secret" not in cleaned and cleaned[2:20] == segment(0xE0, header[:12] + b"\x00\x00")


def test_text_in_png_is_gone_wherever_it_stands():
    text = PngImagePlugin.PngInfo()
    text.add_text("Author", "secret")
    text.add_text("Comment", "secret", zip=True)
    text.add_itxt("XML:com.adobe.xmp", "<x>secret</x>")
    data = picture("PNG", pnginfo=text)
    data = data[:-12] + chunk(b"tIME", b"\x07\xea\x0c\x18\x0c\x00\x00") + chunk(b"tEXt", b"Late\x00secret") + data[-12:]
    cleaned = decoder.inspect(data)[1]
    names = {cleaned[i:i + 4] for i in range(len(cleaned)) if cleaned[i:i + 4] in (b"tEXt", b"zTXt", b"iTXt", b"tIME")}
    assert not names and b"secret" not in cleaned


def test_the_name_of_a_colour_profile_is_not_kept():
    data = insert_png(picture("PNG"), chunk(b"iCCP", b"secret name\x00\x00" + zlib.compress(profile() + b"secret")))
    cleaned = decoder.inspect(data)[1]
    assert opened(cleaned).info["icc_profile"] == profile() and b"secret" not in cleaned


@pytest.mark.parametrize("kind", KINDS)
def test_a_damaged_colour_profile_is_left_out(kind):
    cleaned = decoder.inspect(picture(kind, icc_profile=b"secret" * 40))[1]
    assert "icc_profile" not in opened(cleaned).info and b"secret" not in cleaned


@pytest.mark.parametrize("kind", ["PNG", "WEBP"])
def test_animations_are_refused(kind):
    frames, output = [Image.effect_noise((32, 32), 40).convert("RGB") for _ in range(3)], io.BytesIO()
    frames[0].save(output, kind, save_all=True, append_images=frames[1:])
    assert opened(output.getvalue()).n_frames == 3
    with pytest.raises(NotAnImage):
        decoder.inspect(output.getvalue())


@pytest.mark.parametrize("data", [
    picture()[:-2],
    insert_jpeg(picture(), b"secret"),
    insert_jpeg(picture(), segment(0xF0, b"secret")),
    insert_jpeg(picture(), b"\xff\xe1\x00\x01"),
    insert_jpeg(picture(), b"\xff\xe1\xff\xff"),
    insert_png(picture("PNG"), chunk(b"SEcr", b"secret")),
    insert_png(picture("PNG"), chunk(b"teXt", b"secret")[:-1] + b"\x00"),
    insert_png(picture("PNG"), chunk(b"gAMA", b"\x00\x00\xb1\x8fsecret")),
    picture("PNG")[:-12] + chunk(b"IEND", b"secret"),
    picture("PNG")[:-12],
    insert_webp(picture("WEBP"), b"XMP \xff\xff\x00\x00secret"),
    insert_webp(picture("WEBP"), picture("WEBP")[12:]),
    picture("WEBP")[:4] + b"\xff\xff\xff\x00" + picture("WEBP")[8:],
], ids=["jpeg-no-end", "jpeg-loose-bytes", "jpeg-marker", "jpeg-size-1", "jpeg-too-long", "png-critical", "png-checksum",
        "png-long-value", "png-long-end", "png-no-end", "webp-too-long", "webp-second-picture", "webp-size"])
def test_a_broken_or_unknown_structure_is_refused(data):
    with pytest.raises(NotAnImage):
        decoder.inspect(data)


def test_a_large_file_is_cleaned_in_time():
    """Close to 10 MB; the process has 10 seconds of processor time for everything."""
    data = picture(size=(4000, 3000), quality=96)
    assert 7_000_000 < len(data)
    with_scans = data[:2] + segment(0xE1, b"Exif\x00\x00secret") + data[2:]
    assert decoder.inspect(with_scans)[1] == data
