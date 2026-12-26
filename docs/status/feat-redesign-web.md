# Status: `feat/redesign-web`

The new design for the web app. The branch starts from `release/v1.0.0` with PR #48 and #49 in it.

| Part | State |
| --- | --- |
| Colours, fonts (Baloo 2, Inter), buttons, fields, cards, badges, faces | DONE |
| A group's pages in its colour, with the half oval instead of the list of pages | DONE |
| Home with the oval and wallpaper, Settings, All groups with search, the narrow menu | DONE |
| Call screen, members, invitations, photos, expenses, events and map in the layout of the design | DONE |
| Create a group, new expense, new event, sign-up, answering an invitation | Only the new colours, fonts and fields |
| Position of incoming calls | OPEN. It needs the web app to ring first (CAL-4) |
| Own photo as wallpaper, group settings, "Add people" in a call, chat | Not built, so not shown |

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

- GitHub, PR #53: `web-verify` passed, with all browser tests. All other checks passed too, except one about a space at the end of two licence lines, which is fixed since.
- On the laptop (Windows) contract, lint and build passed. In the last full run 2 of 239 unit tests and 3 of 126 browser tests ran out of time. The design from before
  failed there in the same way (`calls.spec.ts`, `map-source.test.ts`), so this is the laptop and not the new look.
- **NOT RUN:** with the real services, a screen reader, contrast measured in all nine colours.
