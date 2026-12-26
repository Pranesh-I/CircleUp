# feat/web-chat: chat, group pictures and online status in the member web app

26 December 2026. The server part is #62.

| Task | What | State |
| --- | --- | --- |
| CU-195 | Chat page of a group: write, read, delete one's own, older messages, sending again after a failure | Done against stand-ins. Not tried with the real services yet |
| CU-196 | The owner chooses the group's photo and banner in Group settings. Shown on Home, All groups and the half oval | Same |
| CU-197 | Online now, or last seen, in the list of members | Same |

- Chat stands first on the half oval, as in the design. The members are behind the group itself, in the middle. Home and All groups open the chat.
- The page asks for changes every 2 seconds, only while it is in view, and more slowly while the server does not answer. These requests do not keep a session alive.
- A message that failed stays and can be sent again with the same key, so it appears once.
- A photo has to be in the album first. When it is deleted, the initials stand there again.

**Tests:** types, lint and build passed. Unit tests: 285 of 286 in the full run. In `map-source.test.ts`, "stops somebody who copies the map" (610 requests) ran into its limit of 5 seconds. Alone, that file first failed with 2 of 23 tests, then passed with 23 of 23. So it is not reliable on this laptop. This branch does not change the map; CI decides. Browser tests for chat, group settings, groups and members: 27 passed. The rest runs in CI.

**First CI run:** 146 browser tests passed and 2 failed, both because of this change. The online ping failed for somebody who still has to register, and the buttons for choosing a picture could be pressed before the page worked. Both are fixed.

**On the laptop,** the chat tests ran twice in a row after that: 10 of 12 passed. All local traffic stops there at times: during that run, an independent small server also paused three times, for 10 to 30 seconds. So the CI result counts.

**Not built:** the plus button and the cards for photos, expenses, events and pins in the chat, unread counts, notifications for messages.
