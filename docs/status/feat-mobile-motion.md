# feat/mobile-motion

The dark look, movement and a framed chat for the phone app. The values and the list of the 15 effects are in `docs/design/dark-and-motion.md`.

| Task | What | Status |
| --- | --- | --- |
| CU-212 | Shared parts: dark look for all pages, buttons, cards, dialogs, menus, notices, swipe, hold, order of the groups | Done |
| CU-213 | Chat in a frame of its own: people, search, bubbles with a tail, menu, plus button, pattern | Done |
| CU-214 | The other pages use them: members, photos, expenses, events, calls, settings | Done |

Tests: `npm run verify` in `apps/mobile`. The pages were looked at in a browser with made-up data, in the light and the dark look.

Open: nobody has used it on a real phone yet. That needs a new build of the app.

- Times on the phone were shown in UTC. They now follow the phone's own clock.
- "Copy or share" opens the share menu of Android, which can copy. The app has no module of its own for the clipboard.
- Whoever switched off animations in Android gets none. Only the filling of a held button stays, because it shows how long to hold.
- Nothing new has to be installed for the movement: it uses what React Native has itself.
