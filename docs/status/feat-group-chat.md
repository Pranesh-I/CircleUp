# feat/group-chat: the server part of chat, group pictures and online status

26 December 2026. Pranesh asked for these three on 26 December. They need an **additive change of the frozen contract**
(`group.proto`, `actions.proto`, the gateway's OpenAPI document). Nothing was changed or removed, and
`check-compat.mjs` confirms it. Apps from before keep working.

| Task | What | State |
| --- | --- | --- |
| CU-195 | Send, read and delete messages in a group | Server done. Web and phone follow in their own branches |
| CU-196 | The owner chooses a photo of the album as the group's picture and as its banner | Server done. Web and phone follow |
| CU-197 | Online now, and last seen, in the list of members | Server done. Web and phone follow |

## How it behaves

- Any member writes while the group is active and within its age rules. In a group that is too small, messages can be read and one's own deleted.
- Whoever leaves can no longer read. A deleted message loses its text in the database at once.
- A message sent twice with the same key appears once. At most 60 messages a minute from one person in a group.
- An open conversation asks for everything after the last change it knows, so it also learns about deletions.
- After an account is deleted, its messages have no text and its online status is gone.
- Online means: an app reported within the last 130 seconds. Apps report every 60 seconds. Only the last time is stored, no history.
- Group does not know whether a chosen photo still exists. The apps then show the initials again.

## Tests

- Group service: 321 passed (18 new). Contract tests 7, gateway contract tests 15 passed. Lint, types and compatibility passed.
- Migration `0011` only adds. The version of the service from before works with it.

## Not in this version

Notifications and unread counts for messages, editing, reporting a single message, a switch for administrators. Asking every 2 seconds was not
tested with many people.
