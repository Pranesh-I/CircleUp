# Status: `feat/redesign-web`

The new design for the web app. The branch starts from `release/v1.0.0` with PR #48 and #49 in it.

| Part | State |
| --- | --- |
| Colours, fonts (Baloo 2, Inter), buttons, fields, cards, badges, faces | DONE |
| A group's pages in its colour, with the half oval instead of the list of pages | DONE |
| Home with the oval and wallpaper, Settings, All groups with search, the narrow menu | DONE |
| Call screen, members, invitations, photos, expenses, events and map in the layout of the design | DONE |
| New expense, new event | DONE on `feat/web-form-layout` |
| Create a group, sign-up, answering an invitation | Only the new colours, fonts and fields |
| Position of incoming calls | OPEN. It needs the web app to ring first (CAL-4) |
| Group settings: name, description, colour | DONE on `feat/web-group-settings`. Needs the server part of `feat/group-update`, so it must not run before that stack update |
| Own photo as wallpaper, picture and banner of a group, "Add people" in a call, chat | Not built, so not shown |

## For whoever continues

- The wallpaper and the narrow menu are in the cookie `circleup_look` of this browser (`lib/look.ts`). No server stores them.
- `globals.css` has all colours. `body:has(.in-group.colour-blue)` gives a whole page the colour of the group, so `bg-fill`, `text-accent`, `bg-page`, `bg-surface`
  and `border-line` are right in a group and outside. `.colour-blue` on one element gives `--main`, `--deep` and the others to that element only.
- `lib/colours.ts` chooses the colour: what the server sends, or the one that belongs to the ID. The phone app has the same rule and the same test.
- `components/group-oval.tsx` is the half oval, `groups/[groupId]/layout.tsx` loads its group. This is one more request for each full page load. On a call's
  own page there is no oval. Members has the place of Chat, which is not built.
- Changed browser test: the pages of a group are now in the oval on every screen size, so `groups.spec.ts` no longer expects them in the sidebar.
- The dark design is gone: the new one is light only.

## Checks, 26 December 2026

- GitHub, PR #53, commit `2282ff8`: all 16 checks passed, with all unit and browser tests of the web app.
- On the laptop types, lint, build and the 15 browser tests of calls passed.
- **NOT RUN:** with the real services, a screen reader, contrast measured in all nine colours.
- Group settings: types, lint and build passed. 28 browser tests (group settings, groups, invitations, slow start) passed. In the unit tests 270 of 272 passed: one failed
  because of a class name, which was changed, and one ran out of time on the busy laptop. Both files then passed alone, 51 tests.
