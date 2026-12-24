"""What the decoder accepts. The type comes from the bytes (CU-079), bombs are not unpacked (CU-083)."""
from __future__ import annotations

import asyncio
import io
import os
import subprocess
import sys
import time
from pathlib import Path

import pytest
from pictures import claiming, picture, png_bomb
from PIL import Image

from media_svc import decoder, images
from media_svc.images import DecoderFailed, ImageInfo, ImageReader, NoRoom, NotAnImage


@pytest.fixture
def reader():
    return ImageReader()


@pytest.mark.parametrize(("kind", "expected"), [("JPEG", "image/jpeg"), ("PNG", "image/png"), ("WEBP", "image/webp")])
async def test_accepted_types(reader, kind, expected):
    assert await reader.inspect(picture(kind)) == ImageInfo(expected, 640, 480)


async def test_a_phone_picture_with_a_second_one_inside_is_a_jpeg(reader):
    first, output = Image.new("RGB", (64, 32), "red"), io.BytesIO()
    first.save(output, "MPO", save_all=True, append_images=[Image.new("RGB", (64, 32), "blue")])
    assert (await reader.inspect(output.getvalue())).content_type == "image/jpeg"


async def test_dimensions_are_those_that_are_displayed(reader):
    exif = Image.Exif()
    exif[decoder.ORIENTATION] = 6
    data = picture(size=(640, 480), exif=exif)
    assert await reader.inspect(data) == ImageInfo("image/jpeg", 480, 640)
    assert Image.open(io.BytesIO(await reader.thumbnail(data))).size == (384, 512)


@pytest.mark.parametrize("data", [
    b"", b"not an image", b"<svg xmlns='http://www.w3.org/2000/svg'/>", b"%PDF-1.7", b"GIF89a" + bytes(50),
    picture("GIF", mode="P"), picture("BMP"), picture("TIFF"),
    picture("JPEG")[:-2000], picture("PNG")[:-2000], picture("WEBP")[:-2000],
], ids=["empty", "text", "svg", "pdf", "gif-header", "gif", "bmp", "tiff", "cut-jpeg", "cut-png", "cut-webp"])
async def test_everything_else_is_refused(reader, data):
    with pytest.raises(NotAnImage):
        await reader.inspect(data)


@pytest.mark.parametrize("data", [
    png_bomb(12_000, 12_000), png_bomb(60_000, 1_100),
    claiming(picture("WEBP", (16, 16), lossless=True), 16_383, 16_383),
], ids=["png", "wide-png", "webp"])
async def test_a_bomb_is_refused_without_unpacking_it(reader, data, monkeypatch):
    assert len(data) < 200_000
    started = time.monotonic()
    with pytest.raises(NotAnImage):
        await reader.inspect(data)
    with pytest.raises(NotAnImage):
        await reader.thumbnail(data)
    assert time.monotonic() - started < 2 * images.TIMEOUT_SECONDS

    def unpack(*args):
        raise AssertionError("unpacked")

    monkeypatch.setattr("PIL.ImageFile.ImageFile.load", unpack)
    monkeypatch.setattr("PIL.WebPImagePlugin.WebPImageFile.load", unpack)
    with pytest.raises(NotAnImage) as refused:
        decoder.inspect(data)
    assert not isinstance(refused.value.__cause__, AssertionError)


async def test_a_usual_phone_picture_passes(reader):
    data = picture(size=(4000, 3000), quality=60)
    assert (await reader.inspect(data)).width == 4000


@pytest.mark.parametrize(("kind", "mode"), [("JPEG", "RGB"), ("JPEG", "L"), ("JPEG", "CMYK"), ("PNG", "RGBA"), ("PNG", "P"),
                                            ("PNG", "LA"), ("PNG", "1"), ("WEBP", "RGBA")])
async def test_thumbnail_is_a_small_jpeg(reader, kind, mode):
    small = Image.open(io.BytesIO(await reader.thumbnail(picture(kind, (1200, 600), mode))))
    assert (small.format, small.mode, small.size) == ("JPEG", "RGB", (512, 256))


async def test_thumbnail_does_not_enlarge(reader):
    assert Image.open(io.BytesIO(await reader.thumbnail(picture(size=(40, 30))))).size == (40, 30)


async def test_thumbnail_says_nothing_about_where_the_picture_was_taken(reader):
    exif = Image.Exif()
    exif[0x010F] = "SyntheticCamera"
    exif.get_ifd(0x8825)[1] = "N"
    data = picture(exif=exif, comment=b"secret comment")
    assert b"SyntheticCamera" in data
    small = await reader.thumbnail(data)
    assert b"SyntheticCamera" not in small and b"secret" not in small
    assert not Image.open(io.BytesIO(small)).getexif()


async def test_transparency_becomes_white(reader):
    output = io.BytesIO()
    Image.new("RGBA", (20, 20), (0, 0, 0, 0)).save(output, "PNG")
    small = Image.open(io.BytesIO(await reader.thumbnail(output.getvalue())))
    assert min(small.getpixel((10, 10))) > 250


async def test_a_decoder_that_hangs_is_stopped(reader, monkeypatch):
    monkeypatch.setattr(images, "TIMEOUT_SECONDS", 0.01)
    with pytest.raises(DecoderFailed):
        await reader.inspect(picture())
    monkeypatch.undo()
    assert await reader.inspect(picture())  # and does not block the next one


async def test_giving_up_does_not_block_the_next_one(reader):
    task = asyncio.create_task(reader.inspect(picture()))
    await asyncio.sleep(0.05)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert await reader.inspect(picture())


def test_only_the_reviewed_parts_of_pillow_are_used():
    """GHSA-rr9w-vmjp-9cg9 (CVE-2026-137940) crashes ImageMath, for example with a crafted TIFF, and has no fixed release.

    Media is not affected as long as this holds. Review the advisory again before changing it.
    """
    source = Path(decoder.__file__).parent
    assert not [f.name for f in source.rglob("*.py") if "ImageMath" in f.read_text(encoding="utf-8")]
    code = ("import sys; from pictures import picture; from media_svc import decoder\n"
            "for kind in ('JPEG', 'PNG', 'WEBP'): data = picture(kind); decoder.inspect(data); decoder.thumbnail(data)\n"
            "print(*[m for m in sys.modules if 'imagemath' in m.lower() or 'imagingmath' in m.lower()])")
    paths = os.pathsep.join([str(Path(__file__).parent), *sys.path])
    loaded = subprocess.run([sys.executable, "-c", code], env=os.environ | {"PYTHONPATH": paths}, check=True, timeout=60,
                            capture_output=True, text=True).stdout
    assert loaded.strip() == ""


def test_no_other_format_is_ever_opened(monkeypatch):
    opened, real = [], Image.open
    monkeypatch.setattr(Image, "open", lambda *args, **options: opened.append(options["formats"]) or real(*args, **options))
    decoder.inspect(picture())
    decoder.thumbnail(picture())
    assert opened == [["JPEG", "PNG", "WEBP"]] * 3  # the second one is the cleaned file
    assert set(decoder.TYPES) == {"JPEG", "MPO", "PNG", "WEBP"}  # MPO is a JPEG with a second picture inside


async def test_room_is_limited_and_given_back(reader, monkeypatch):
    monkeypatch.setattr(images, "ROOM_WAIT_SECONDS", 0.05)
    async with reader.room(), reader.room():
        for _ in range(3):
            with pytest.raises(NoRoom):
                async with reader.room():
                    raise AssertionError("a third original")
    for _ in range(3):  # also after a failure inside
        with pytest.raises(ZeroDivisionError):
            async with reader.room():
                raise ZeroDivisionError
    async with reader.room(), reader.room():
        pass
