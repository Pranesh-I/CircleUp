# feat/mobile-chat: chat, group pictures and online status in the phone app

26 December 2026. The server part is #62, the web part #63.

| Task | What | State |
| --- | --- | --- |
| CU-195 | Chat of a group: write, read, delete one's own, older messages, sending again after a failure | Built. Not tried on a phone or with the real services yet |
| CU-196 | The owner chooses the group's photo and banner in Group settings. Shown on Home, All groups and the half oval | Same |
| CU-197 | Online now, or last seen, in the list of members | Same |

- Chat stands first on the half oval, as in the design, and a group opens on it. The members are behind the group itself, in the middle.
- Only the messages scroll. While somebody types, a small bar with the group's name replaces the half oval, so that messages stay in view above the keyboard.
- The app asks for changes every 2 seconds, only while the chat is on the screen and the app is in front, and more slowly while the server does not answer.
- A message that failed stays and can be sent again with the same key, so it appears once. Whoever leaves the chat loses a message that was not sent.
- A photo has to be in the album first. When it is deleted, the initials stand there again.
- No new native part, but a new build is needed to have it on the phone.

**Tests:** `npm run verify`: contract, unit tests, types, lint and bundle passed. The pages were looked at in a browser preview with sample data, not on a phone: the keyboard and the pictures are untested there.

**Not built:** the plus button and the cards for photos, expenses, events and pins in the chat, unread counts, notifications for messages.
