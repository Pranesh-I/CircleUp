"""What people read. Notices are general. Only a push message can say more, and only to somebody who has not switched
that off (``PREVIEWS``). A mailbox and the list in the app never get names or words of a conversation."""
from __future__ import annotations

from collections.abc import Mapping

#: Kind to title and body.
NOTICES = {
    "GROUP_INVITATION": ("Group invitation", "You are invited to a group."),
    "ORGANIZATION_INVITATION": ("Organization invitation", "You are invited to an organization."),
    "MEMBERSHIP_CHANGED": ("Group members changed", "The members of a group have changed."),
    "INCOMING_CALL": ("Incoming call", "A group is calling you."),
    "CALL_ENDED": ("Call ended", "A group call has ended."),
    "EVENT_CREATED": ("New event", "There is a new event in one of your groups."),
    "EVENT_CHANGED": ("Event changed", "An event was changed or cancelled."),
    "EVENT_REMINDER": ("Event reminder", "An event starts soon."),
    "EVENT_STARTED": ("Event started", "An event is starting now."),
    "EXPENSE_CHANGED": ("Expense changed", "An expense that includes you was added or changed."),
    "CHAT_MESSAGE": ("New message", "There are new messages in one of your groups."),
    "SETTLEMENT_CHANGED": ("Payment reminder", "Somebody in one of your groups reminds you of an open payment."),
    "ACCOUNT_NOTICE": ("Your account", "There is news about your account."),
}
#: Over in seconds, so an email or SMS would only arrive too late.
LIVE_KINDS = frozenset({"INCOMING_CALL", "CALL_ENDED"})
#: Only in the app and as push: a conversation would fill a mailbox and cost an SMS each time.
APP_ONLY = LIVE_KINDS | {"CHAT_MESSAGE"}

#: What a sender may add for the push message. It is kept apart from the notification's data.
#: ``caller_id`` is the account that started a call. Only its name is sent, and only to people who want to see names.
#: ``creditor_id`` is the account that asks for its money, and ``amount`` how much, as people read it.
PREVIEWS = {"CHAT_MESSAGE": ("group_name", "author_name", "text"), "INCOMING_CALL": ("caller_id",),
            "SETTLEMENT_CHANGED": ("creditor_id", "amount")}

#: Messages to an address, with the data that each one needs.
DIRECT = {
    "CONTACT_VERIFICATION": ("Your CircleUp code", "Your code is {code}. Do not share it with anybody.", ("code",)),
    "ORGANIZATION_INVITATION": (
        "Invitation to {organization_name}",
        "{organization_name} invites you to CircleUp. Sign in with this address and enter this invitation code: {token}",
        ("organization_name", "token")),
    "GROUP_INVITATION": (
        "Invitation to a group",
        "You are invited to the group {group_name} on CircleUp. Open CircleUp and sign in with this address to answer. "
        "If you are new, choose Create an account and use this address.", ("group_name",)),
}


def push(kind: str, preview: Mapping[str, str] | None) -> tuple[str, str]:
    """Title and body of a push message. Without ``preview`` the general ones."""
    # On one line, because people choose the names and write the words.
    group, author, text = (" ".join((preview or {}).get(name, "").split()) for name in PREVIEWS["CHAT_MESSAGE"])
    if kind != "CHAT_MESSAGE" or not group or not text:
        return NOTICES[kind]
    return group, f"{author}: {text}" if author else text


def reminder(amount: str, creditor: str, debtor: str, group: str) -> tuple[str, str]:
    """A friendly push message about a debt. A name that is not known is left out."""
    amount, creditor, debtor, group = (" ".join(part.split()) for part in (amount, creditor, debtor, group))
    if not amount or not creditor:
        return NOTICES["SETTLEMENT_CHANGED"]
    return creditor, f"{f'Hey {debtor}, ' if debtor else ''}{amount} is pending{f' in {group}' if group else ''} \U0001f604"


def direct(kind: str, data: Mapping[str, str], web: str = "") -> tuple[str, str]:
    """``web`` is the address of the website, for an invitation. Whoever got one may not know it."""
    title, body, needed = DIRECT[kind]
    # A name is chosen by a person: on one line it cannot add lines or headers to a message.
    values = {name: " ".join(data[name].split()) for name in needed}
    link = f"\n\n{web}" if web and kind != "CONTACT_VERIFICATION" else ""
    return title.format(**values), body.format(**values) + link
