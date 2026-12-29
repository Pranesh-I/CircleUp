"""CU-068: one-time pins."""
from __future__ import annotations

import datetime as dt
import uuid

import pytest
from conftest import position
from sqlalchemy import func, select, update

from circleup.group.v1 import group_pb2 as g
from circleup.location.v1 import location_pb2 as l
from location_svc.models import LocationPin
from location_svc.store import MAX_PINS


async def add(world, account, group_id, where=None, label="Meet here") -> l.Pin:
    return (await world.call(account, "CreatePin", l.CreatePinRequest(
        group_id=group_id, position=where or position(), label=label))).pin


async def pins(world, account, group_id):
    return list((await world.call(account, "ListPins", l.ListPinsRequest(group_id=group_id))).pins)


async def test_a_pin_is_seen_by_the_group_for_a_day_and_deleted_by_its_creator_only(world, fails):
    group_id, [ann, ben] = world.group_of()
    pin = await add(world, ann, group_id, label="  Café  ")
    left = pin.expire_time.ToDatetime(tzinfo=dt.UTC) - dt.datetime.now(dt.UTC)
    assert dt.timedelta(hours=23, minutes=59) < left <= dt.timedelta(hours=24, seconds=1)
    assert pin.label == "Café"
    assert await pins(world, ben, group_id) == [pin]
    delete = l.DeletePinRequest(group_id=group_id, pin_id=pin.pin_id)
    with fails("NOT_FOUND"):
        await world.call(ben, "DeletePin", delete)
    world.group.down = True  # deleting one's own pin needs nobody's permission
    await world.call(ann, "DeletePin", delete)
    with fails("NOT_FOUND"):
        await world.call(ann, "DeletePin", delete)
    world.group.down = False
    assert await pins(world, ben, group_id) == []


async def test_an_expired_pin_is_hidden_at_once_and_then_deleted(world):
    group_id, [ann, ben] = world.group_of()
    old, new = await add(world, ann, group_id), await add(world, ann, group_id)
    day = dt.timedelta(days=1)
    async with world.sessions.begin() as session:
        await session.execute(update(LocationPin).where(LocationPin.pin_id == uuid.UUID(old.pin_id)).values(
            create_time=LocationPin.create_time - day, expire_time=LocationPin.expire_time - day))
    assert [p.pin_id for p in await pins(world, ben, group_id)] == [new.pin_id]
    await world.dependencies.upkeep.delete_pins()
    async with world.sessions() as session:
        left = (await session.execute(select(LocationPin.pin_id).where(LocationPin.group_id == uuid.UUID(group_id)))).scalars()
        assert [str(i) for i in left] == [new.pin_id]


async def test_group_decides_who_adds_and_sees_pins(world, fails):
    group_id, [ann, ben] = world.group_of()
    pin = await add(world, ann, group_id)
    stranger, place = str(uuid.uuid4()), world.group.groups[group_id]
    for call in (add, pins):
        with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
            await call(world, stranger, group_id)
    place.status = g.GROUP_STATUS_PENDING
    with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
        await add(world, ann, group_id)
    assert await pins(world, ben, group_id) == [pin]  # existing pins stay visible in a group that is not active
    world.group.down = True
    for call in (add, pins):
        with fails("UNAVAILABLE"):
            await call(world, ann, group_id)


@pytest.mark.parametrize("where", [
    position(90.1, 0), position(0, -180.1), position(float("nan"), 0), position(0, float("inf")), l.Position(latitude=1),
    l.Position(accuracy_meters=-1, capture_time=position().capture_time), position(age=-3600)])
async def test_an_impossible_position_is_refused_without_repeating_it(world, where):
    import grpc

    group_id, [ann, _] = world.group_of()
    with pytest.raises(grpc.aio.AioRpcError) as info:
        await add(world, ann, group_id, where)
    assert info.value.code() == grpc.StatusCode.INVALID_ARGUMENT
    assert not any(c in info.value.details().partition("(request_id")[0] for c in ("90.1", "180.1", "nan", "inf"))


async def test_labels_and_the_number_of_pins_are_limited(world, fails):
    group_id, [ann, ben] = world.group_of()
    for label in ("x" * 101, "two\nlines"):
        with fails("INVALID_ARGUMENT"):
            await add(world, ann, group_id, label=label)
    for _ in range(MAX_PINS):
        await add(world, ann, group_id, label="")
    with fails("RESOURCE_EXHAUSTED"):
        await add(world, ann, group_id)
    await add(world, ben, group_id)
    async with world.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(LocationPin).where(
            LocationPin.group_id == uuid.UUID(group_id))) == MAX_PINS + 1
