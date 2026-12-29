"""CU-231: folders of an album."""
from __future__ import annotations

import asyncio
import uuid

import grpc
import pytest
from pictures import picture

from circleup.media.v1 import media_pb2 as m


async def folder(world, person, group_id, name="Goa trip") -> m.Folder:
    return (await world.call(person, "CreateFolder", m.CreateFolderRequest(group_id=group_id, name=name))).folder


async def folders(world, person, group_id) -> dict[str, int]:
    reply = await world.call(person, "ListFolders", m.ListFoldersRequest(group_id=group_id))
    return {f.name: f.photo_count for f in reply.folders}


async def rename(world, person, one, name) -> m.Folder:
    return (await world.call(person, "RenameFolder", m.RenameFolderRequest(
        group_id=one.group_id, folder_id=one.folder_id, name=name))).folder


async def delete(world, person, one) -> None:
    await world.call(person, "DeleteFolder", m.DeleteFolderRequest(group_id=one.group_id, folder_id=one.folder_id))


async def move(world, person, group_id, photo_ids, folder_id="") -> None:
    await world.call(person, "MovePhotos", m.MovePhotosRequest(group_id=group_id, photo_ids=photo_ids, folder_id=folder_id))


async def inside(world, person, group_id, folder_id) -> list[str]:
    reply = await world.call(person, "ListPhotos", m.ListPhotosRequest(group_id=group_id, folder_id=folder_id))
    return [p.photo_id for p in reply.photos]


async def test_a_photo_goes_into_a_folder_and_stays_in_the_album(world):
    group_id, (owner, member) = world.new_group()
    goa = await folder(world, member, group_id, "  Goa trip ")
    assert (goa.name, goa.creator_account_id, goa.photo_count) == ("Goa trip", member, 0)
    first = await world.share(member, group_id, folder_id=goa.folder_id)
    assert first.folder_id == goa.folder_id
    second = await world.share(member, group_id)
    assert await inside(world, owner, group_id, goa.folder_id) == [first.photo_id]
    await move(world, member, group_id, [second.photo_id], goa.folder_id)
    both = [second.photo_id, first.photo_id]
    assert await inside(world, owner, group_id, goa.folder_id) == both == await world.album(owner, group_id)
    assert await folders(world, owner, group_id) == {"Goa trip": 2}
    await move(world, member, group_id, [first.photo_id])
    assert await folders(world, owner, group_id) == {"Goa trip": 1}


async def test_deleting_a_folder_keeps_its_photos_and_running_uploads(world):
    group_id, (owner, member) = world.new_group()
    goa = await folder(world, member, group_id)
    photo = await world.share(owner, group_id, folder_id=goa.folder_id)
    data = picture()
    running = await world.announce(owner, group_id, data, folder_id=goa.folder_id)
    await delete(world, member, goa)
    assert world.send(running.upload, data)[0] == 200
    late = await world.complete(owner, group_id, running.upload_id)
    assert late.folder_id == ""
    assert await world.album(owner, group_id) == [late.photo_id, photo.photo_id]
    assert await folders(world, owner, group_id) == {}
    await world.books_balance(group_id)


async def test_only_the_creator_or_owner_changes_a_folder(world, fails):
    group_id, (owner, creator, other) = world.new_group(3)
    goa = await folder(world, creator, group_id)
    for attempt in (rename(world, other, goa, "Mine"), delete(world, other, goa)):
        with fails("PERMISSION_DENIED"):
            await attempt
    assert (await rename(world, creator, goa, "GOA TRIP")).name == "GOA TRIP", "only other capitals"
    assert (await rename(world, owner, goa, "Goa")).name == "Goa"
    await delete(world, owner, goa)


async def test_only_the_uploader_or_owner_moves_a_photo_and_all_or_none(world, fails):
    group_id, (owner, one, two) = world.new_group(3)
    goa = await folder(world, one, group_id)
    mine, theirs = await world.share(one, group_id), await world.share(two, group_id)
    with fails("PERMISSION_DENIED"):
        await move(world, one, group_id, [mine.photo_id, theirs.photo_id], goa.folder_id)
    for wrong in (str(uuid.uuid4()), "x"):
        with fails("NOT_FOUND"):
            await move(world, one, group_id, [mine.photo_id, wrong], goa.folder_id)
    for count in (0, 101):
        with fails("INVALID_ARGUMENT"):
            await move(world, one, group_id, [mine.photo_id] * count, goa.folder_id)
    assert await folders(world, one, group_id) == {"Goa trip": 0}
    await move(world, owner, group_id, [mine.photo_id, theirs.photo_id], goa.folder_id)
    assert await folders(world, one, group_id) == {"Goa trip": 2}


async def test_folders_of_other_groups_are_out_of_reach(world, fails):
    group_id, (owner, _) = world.new_group()
    other_id, (stranger, _) = world.new_group()
    goa, photo = await folder(world, owner, group_id), await world.share(stranger, other_id)
    for wrong in (goa.folder_id, "x"):
        for attempt in (inside(world, stranger, other_id, wrong), move(world, stranger, other_id, [photo.photo_id], wrong),
                        world.share(stranger, other_id, folder_id=wrong),
                        delete(world, stranger, m.Folder(group_id=other_id, folder_id=wrong))):
            with fails("NOT_FOUND"):
                await attempt
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await folders(world, stranger, group_id)


@pytest.mark.parametrize("name", ["", "  ", "x" * 61, "a\nb"])
async def test_wrong_names_are_refused(world, fails, name):
    group_id, (owner, _) = world.new_group()
    with fails("INVALID_ARGUMENT"):
        await folder(world, owner, group_id, name)


async def test_a_name_is_used_once_also_at_the_same_moment(world, fails):
    group_id, (owner, _) = world.new_group()
    tried = await asyncio.gather(
        *(folder(world, owner, group_id, name) for name in ("Goa", "goa", "GOA")), return_exceptions=True)
    assert sum(isinstance(t, m.Folder) for t in tried) == 1
    assert {t.code() for t in tried if isinstance(t, grpc.aio.AioRpcError)} == {grpc.StatusCode.ALREADY_EXISTS}
    second = await folder(world, owner, group_id, "Ooty")
    with fails("ALREADY_EXISTS"):
        await rename(world, owner, second, "Goa")


async def test_a_quiet_group_can_tidy_up_but_not_add(world, fails):
    group_id, (owner, _) = world.new_group()
    goa = await folder(world, owner, group_id)
    world.group.groups[group_id].active = False
    with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
        await folder(world, owner, group_id, "Ooty")
    await delete(world, owner, goa)
