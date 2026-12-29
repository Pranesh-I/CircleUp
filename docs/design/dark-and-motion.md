# The dark look, and movement

Both belong to all three apps: the web app, the phone app and the admin portal. The web app is the reference
(`apps/web/src/app/globals.css`, `apps/web/src/lib/motion.ts`). The light colours stay those of `tokens-2.css`.

## The dark look

| Name | Value | | Name | Value |
| --- | --- | --- | --- | --- |
| page | `#111017` | | warn | `#ffd98a` |
| surface | `#1c1b25` | | warn-tint | `#3f3216` |
| ink | `#f2f1f8` | | danger | `#ff93a3` |
| muted | `#b3b0c6` | | danger-tint | `#45202b` |
| line | `#353342` | | leave-call | `#ff7485` |
| field | `#8a87a0` | | | |
| tint | `#2b2939` | | | |

The main colour of a group stays. The others are mixed from it: deep = 55 % main and 45 % white (it is for text and lines, so here it is light),
page-tint = 7 % main on `#111017`, soft-tint = 20 % main on `#1c1b25`, line = 26 % main on `#2c2a38`.
A test in `apps/web/tests/unit/face.test.ts` checks a contrast of at least 4.5 for text, for all nine colours.

The choice is kept on the device: light until somebody chooses dark.

## Movement

One curve: `cubic-bezier(0.2, 0.8, 0.2, 1)`. Small things take 0.15 to 0.25 s, things that travel 0.3 to 0.5 s.
**Whoever asked their device for less movement gets none of it**, and everything still works. A screen reader always finds the real text.
Every movement says something. None is there only for show, and none makes anybody wait.

| Effect | What it says | Web |
| --- | --- | --- |
| Dark mode wipe | the look comes from this button | a circle out of the button |
| Number odometer | the amount changed | total and debts of the expenses |
| Text decode | you are in this group now | the name in the half oval |
| Drag lift | this card is in your hand | the order of the groups |
| Avatar fan-out | who is behind the stack | head of the chat, earlier calls |
| Toast stack | it worked | photo, pin, member, picture of the group |
| Swipe actions | shortcut for a finger | own message, member (the owner); always also in a menu |
| Checkmark draw | sent, done | tick of a message, toast, report |
| Carousel depth | what comes before and after | the open photo |
| Delete collapse | it is gone, the others move up | member, pin, photo, organization |
| Hold to confirm | this cannot be undone | remove, leave, delete a photo, void, cancel an event |
| Skeleton handoff | the page is on its way | outline of the page and of pictures |
| Button progress | it is going on | every button whose label ends with "…" |
| Origin-aware menu | these actions belong to this thing | message, member, plus button |
| Search expand | search here | head of the chat |

Hold to confirm: a keyboard and a screen reader press once, because holding is not possible there. The dialog has asked already.

### In the admin portal

The same rules, in fewer places (`apps/admin/src/app/globals.css`, `apps/admin/src/lib/motion.ts`). It has three more colours in the dark look:
good `#8fe3b0`, good-tint `#173626`, on `#4cc985`. The menu and the heads of tables are dark in both looks.

| Effect | Where |
| --- | --- |
| Dark mode wipe | the menu |
| Number odometer | the four numbers of the overview |
| Text decode | the name of a person or an organization, above its page |
| Toast stack, checkmark draw | what was done, in the corner; published rules |
| Delete collapse | a member and an invitation leave to the side (a row of a table cannot shrink) |
| Hold to confirm | remove a member, withdraw an invitation, delete a reported photo. Suspending can be undone, so it only asks |
| Skeleton handoff, button progress | every page and every action |
| Origin-aware menu | the members of an organization |

Not there, because nothing in the portal needs it: drag lift, avatar fan-out, swipe actions, carousel depth, search expand (its search is always in view).
