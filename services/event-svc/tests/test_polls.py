"""CU-230: polls, votes, and an event from the result."""
from __future__ import annotations

import asyncio
import uuid

import pytest
from test_erasure import delete_account

from circleup.common.v1 import actions_pb2 as a
from circleup.event.v1 import event_pb2 as e
from circleup.group.v1 import group_pb2 as g


async def ask(world, person, group_id, *options, key=None, question="Where to?") -> e.Poll:
    return (await world.call(person, "CreatePoll", e.CreatePollRequest(
        group_id=group_id, question=question, options=options or ("Goa", "Ooty")), key)).poll


async def vote(world, person, poll, text, key=None) -> e.Poll:
    option = next((o.option_id for o in poll.options if o.text == text), text)
    return (await world.call(person, "VotePoll", e.VotePollRequest(
        group_id=poll.group_id, poll_id=poll.poll_id, option_id=option), key)).poll


async def close(world, person, poll) -> e.Poll:
    return (await world.call(person, "ClosePoll", e.ClosePollRequest(group_id=poll.group_id, poll_id=poll.poll_id))).poll


async def polls(world, person, group_id, **page) -> e.ListPollsResponse:
    return await world.call(person, "ListPolls", e.ListPollsRequest(group_id=group_id, **page))


def result(poll) -> dict[str, int]:
    return {o.text: o.votes for o in poll.options}


def leading(poll) -> list[str]:
    return [o.text for o in poll.options if o.option_id in poll.leading_option_ids]


async def test_everybody_has_one_vote_and_may_change_it(world):
    group_id, (owner, one, two) = world.new_group()
    poll = await ask(world, one, group_id, " Goa ", "Ooty", "Munnar")
    assert (poll.question, poll.creator_account_id, poll.closed) == ("Where to?", one, False)
    assert (poll.my_option_id, leading(poll)) == ("", [])
    assert list(result(poll)) == ["Goa", "Ooty", "Munnar"], "in the creator's order"
    await vote(world, owner, poll, "Goa")
    await vote(world, one, poll, "Goa")
    mine = await vote(world, two, poll, "Ooty")
    assert (result(mine), leading(mine)) == ({"Goa": 2, "Ooty": 1, "Munnar": 0}, ["Goa"])
    assert next(o.text for o in mine.options if o.option_id == mine.my_option_id) == "Ooty"
    tied = await vote(world, one, poll, "Ooty")
    assert (result(tied), leading(await vote(world, one, poll, ""))) == ({"Goa": 1, "Ooty": 2, "Munnar": 0}, ["Goa", "Ooty"])


async def test_simultaneous_votes_all_count(world):
    group_id, people = world.new_group(6)
    poll = await ask(world, people[0], group_id)
    await asyncio.gather(*(vote(world, p, poll, text) for p in people for text in ("Goa", "Ooty")))
    assert sum(result((await polls(world, people[0], group_id)).polls[0]).values()) == 6


async def test_votes_of_people_who_left_do_not_count(world):
    group_id, (owner, member, _) = world.new_group()
    poll = await ask(world, owner, group_id)
    await vote(world, member, poll, "Goa")
    world.group.groups[group_id].members.remove(member)
    assert result((await polls(world, owner, group_id)).polls[0]) == {"Goa": 0, "Ooty": 0}


async def test_only_the_creator_or_owner_closes_and_then_nobody_votes(world, fails):
    group_id, (owner, creator, other) = world.new_group()
    poll = await ask(world, creator, group_id)
    with fails("PERMISSION_DENIED"):
        await close(world, other, poll)
    assert (await close(world, creator, poll)).closed
    assert (await close(world, owner, poll)).closed, "repeating it changes nothing"
    with fails("FAILED_PRECONDITION"):
        await vote(world, other, poll, "Goa")


async def test_the_result_becomes_one_event(world, fails):
    group_id, (owner, creator, other) = world.new_group()
    poll = await ask(world, creator, group_id)
    with fails("FAILED_PRECONDITION"):
        await world.create(creator, group_id, poll_id=poll.poll_id)  # still open
    await close(world, creator, poll)
    with fails("PERMISSION_DENIED"):
        await world.create(other, group_id, poll_id=poll.poll_id)
    first = await world.create(creator, group_id, key="k", title="Goa", poll_id=poll.poll_id)
    assert await world.create(creator, group_id, key="k", title="Goa", poll_id=poll.poll_id, start_time=first.start_time) == first
    assert (await polls(world, other, group_id)).polls[0].event_id == first.event_id
    with fails("FAILED_PRECONDITION"):
        await world.create(owner, group_id, poll_id=poll.poll_id)
    events = await world.call(owner, "ListEvents", e.ListEventsRequest(group_id=group_id))
    assert len(events.events) == 1, "what was refused left nothing"


@pytest.mark.parametrize(("question", "options"), [
    ("", ("a", "b")), ("x" * 201, ("a", "b")), ("a\nb", ("a", "b")), ("Q", ("a",)), ("Q", ("Goa", " goa")), ("Q", ("a", " ")),
    ("Q", ("a", "x" * 101)), ("Q", tuple(map(str, range(11))))])
async def test_wrong_polls_are_refused(world, fails, question, options):
    group_id, (owner, *_) = world.new_group()
    with fails("INVALID_ARGUMENT"):
        await ask(world, owner, group_id, *options, question=question)


async def test_other_groups_and_their_options_are_out_of_reach(world, fails):
    group_id, (owner, *_) = world.new_group()
    other_id, (stranger, *_) = world.new_group()
    poll, second = await ask(world, owner, group_id), await ask(world, owner, group_id)
    with fails("PERMISSION_DENIED", "NOT_A_MEMBER"):
        await vote(world, stranger, poll, "Goa")
    for wrong in (second.options[0].option_id, str(uuid.uuid4()), "x"):
        with fails("NOT_FOUND"):
            await vote(world, owner, poll, wrong)
    poll.group_id = other_id
    for attempt in (vote(world, stranger, poll, "Goa"), close(world, stranger, poll),
                    world.create(stranger, other_id, poll_id=poll.poll_id)):
        with fails("NOT_FOUND"):
            await attempt


async def test_a_quiet_group_and_a_switched_off_feature(world, fails):
    group_id, (owner, *_) = world.new_group()
    poll = await ask(world, owner, group_id)
    world.group.groups[group_id].status = g.GROUP_STATUS_RESTRICTED
    for attempt in (ask(world, owner, group_id), vote(world, owner, poll, "Goa")):
        with fails("FAILED_PRECONDITION", "GROUP_NOT_ACTIVE"):
            await attempt
    assert len((await polls(world, owner, group_id)).polls) == 1
    assert (await close(world, owner, poll)).closed
    world.group.groups[group_id].disabled = {a.ACTION_EVENT_VIEW}
    with fails("FAILED_PRECONDITION", "FEATURE_DISABLED"):
        await polls(world, owner, group_id)


async def test_a_repeated_request_asks_once_and_pages_have_the_newest_first(world):
    group_id, (owner, *_) = world.new_group()
    first = await ask(world, owner, group_id, key="k")
    assert await ask(world, owner, group_id, key="k") == first
    second, third = await ask(world, owner, group_id), await ask(world, owner, group_id)
    page = await polls(world, owner, group_id, page_size=2)
    rest = await polls(world, owner, group_id, page_size=2, page_token=page.next_page_token)
    assert [p.poll_id for p in (*page.polls, *rest.polls)] == [third.poll_id, second.poll_id, first.poll_id]
    assert rest.next_page_token == ""


async def test_a_deleted_account_leaves_its_poll_without_its_vote(world):
    group_id, (owner, member, _) = world.new_group()
    poll = await ask(world, member, group_id)
    await vote(world, member, poll, "Goa")
    await delete_account(world.sessions, member)
    now = (await polls(world, owner, group_id)).polls[0]
    assert (now.creator_account_id, result(now)) == ("", {"Goa": 0, "Ooty": 0})
