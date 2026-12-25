# CircleUp design

One design for the member web app, the mobile app and the administration app. Chosen by Pranesh on 25 December 2026: direction A, "Quiet",
with the large faces of direction B on the map and on the incoming call.

- [tokens.css](tokens.css) holds the colours. It is the source: a table below that differs from it is wrong.
- [reference.html](reference.html) shows the design in light and dark. Open it in a browser, about 1700 pixels wide. It is a picture, not
  app code. People, places and amounts are invented, and faces, photos and map are drawn.

**The idea:** white space, thin lines and one teal colour. A page says what is going on and offers the next step. Colour marks what can be
pressed and what needs care. The only large things are people.

## Colours

| Name | Light | Dark | For |
| --- | --- | --- | --- |
| `page` | `#ffffff` | `#0f1b1f` | Page, fields, dialogs |
| `side` | `#eef5f4` | `#15262b` | Sidebar, a button that is busy |
| `ink` | `#10262b` | `#e6f0f1` | Text |
| `muted` | `#48606a` | `#a5bbc0` | Extra text, a switch that is off |
| `line` | `#cfdcdd` | `#2c4249` | Lines between rows. Decoration only |
| `field` | `#48606a` | `#a5bbc0` | Border of fields and ordinary buttons |
| `accent` | `#0a5a66` | `#83d0d6` | Main button, links, chosen item, focus ring, switch that is on |
| `on-accent` | `#ffffff` | `#06282d` | Text on `accent` |
| `tint` | `#d9ecec` | `#1c3f46` | Chosen item, badge, information, changed value |
| `warn` on `warn-tint` | `#8a4b00` on `#fdeed3` | `#ffcf87` on `#3d2d10` | Read this before you go on |
| `danger` on `danger-tint` | `#a8242f` on `#fbe9ea` | `#ff9ca2` on `#3b1d22` | Errors, and actions that end or remove something |

The theme follows the device. There is no switch for it in V1.

### Contrast

Text needs at least 4.5:1. The border of a field, a switch and the focus ring need at least 3:1. Calculated from `tokens.css` with the WCAG 2
formula:

| Pair | Light | Dark |
| --- | --- | --- |
| `ink` on `page` / `side` / `tint` | 15.74 / 14.24 / 12.86 | 15.12 / 13.47 / 9.79 |
| `muted` on `page` / `side` / `tint` | 6.65 / 6.02 / 5.44 | 8.75 / 7.79 / 5.66 |
| `accent` on `page` / `side` / `tint` | 7.87 / 7.12 / 6.43 | 9.99 / 8.90 / 6.47 |
| `on-accent` on `accent` | 7.87 | 8.86 |
| `warn` on `warn-tint` | 5.94 | 9.19 |
| `danger` on `page` / `danger-tint` | 7.10 / 6.07 | 8.80 / 7.60 |
| `field` on `page` | 6.65 | 8.75 |

Use only these pairs for text. `line` has 1.41 in light and 1.66 in dark, so it must never be the only sign that something is a field or a
button. Never fade text with opacity. Text never lies directly on a photo or the map: it gets a `page` background.

**Never by colour alone.** An error has words, a chosen menu item is also bold, a switch also says On or Off, a changed limit also says what
it was before.

## Type

**Atkinson Hyperlegible Next**, made to keep similar letters apart, such as I, l and 1. One variable file, [in `fonts/`](fonts), under the SIL Open Font
License. Every app ships the file itself and never loads it from a font service. The file covers western European letters only: all others use the
font of the device, which must stay the fallback (`system-ui, sans-serif`).

| Use | Size / line height | Weight |
| --- | --- | --- |
| Heading 1, one per page | 32 / 37, on a phone 28 / 32 | 700 |
| Heading 2 | 20 / 26 | 700 |
| Text | 17 / 25 | 400, names and labels 600 |
| Extra text | 16 / 23 | 400 |
| Badge | 15 / 22 | 600 |
| Bottom tabs, the smallest | 14 / 20 | 400, chosen 700 |

Sizes are for the normal text size of the device. Web uses `rem`, mobile leaves font scaling on. At 200% nothing may be cut off: rows grow
and buttons wrap below the text. Sentence case everywhere, no capitals for emphasis.

## Spacing and shape

- Steps: 4, 8, 12, 16, 24, 32, 40. Between a label and its field 4, inside a row 16, between sections 32.
- Page edge: 40 on a wide screen, 18 on a phone.
- Width: text up to 65 characters, forms up to 560, pages up to 1080.
- Corners: 8 for buttons, fields and notes, 6 for photos and badges. Only faces and the switch are round.
- Rows with a 1 px line between them instead of boxes around everything. No shadows.
- **Touch size:** everything that can be pressed is at least 44 x 44. In a list the whole row is pressed where it has only one action.
- Movement only to show a change, at most 200 ms, and none if the device asks for reduced motion.

## Shared parts

| Part | Rule |
| --- | --- |
| Main button | Filled `accent`. One per page or dialog |
| Ordinary button | `page` with a `field` border |
| Button that ends or removes | `danger` text and border. It asks first and says what will happen. Stop sharing, Leave call and Decline act at once |
| Busy button | Dashed border, `side` background, the word changes: "Saving". It stays in place and keeps the focus |
| Field | Label above, always visible. Hint below the label. Error below the field in words that say what to enter, and a 2 px `danger` border |
| Switch | See below |
| Row | Icon or face, title in 600, extra text below, one action on the right |
| Note | `tint` for information, `warn-tint` before a consequence, `danger-tint` for an error, with the way out |
| Badge | A state in one or two words. Not pressable |
| Empty list | One sentence and the action that fills it. No drawing |
| Loading | The heading at once, then a progress bar with a label. Never a blank page |
| Error | What failed, whether anything was saved, and "Try again" |
| Focus | 3 px `accent` ring, 2 px away. Never removed |
| Icons | 24 grid, 2 px line, drawn at 22. Always with a word, or with a spoken label if there is only room for the icon (Back) |

### Switch

- The drawn track is 50 x 30, but the control around it is **52 x 44**. The label belongs to it, so the whole row, at least 52 high, can be
  pressed.
- "On" or "Off" stands beside or below the label. The round part also moves.
- On the web it is a checkbox with `role="switch"`. A screen reader says the state itself, so hide the words On and Off from it.
- A switch either works at once (microphone) or belongs to a form with a button (administration rules). A form then marks what changed.

### Faces

A face stands for a person everywhere: lists, map, calls. **The name is always written next to or below it.** The face is therefore hidden from
screen readers, so the name is not read twice.

| Size | Where |
| --- | --- |
| 32 | Inside a line of text |
| 40 | Lists |
| 72 | Map. The size includes a 5 px `page` border, with a 4 px `accent` ring around it |
| 210 | Incoming call, with an 8 px `accent` ring and a thin outer circle. Smaller if the phone is short: Join and Decline must always be in view |

**Without a picture: initials on a colour.**

- **Initials:** the first letter of the first and of the last word of the name. One word gives one letter. "Tomas Berg" is TB, "Kofi" is K.
  Take whole characters as people see them, not code units, and use capitals where the script has them. If a word starts with a sign or
  an emoji, take its first letter or digit.
- **No letter at all, or no name** (a former member): a person icon in `ink` on `tint`.
- **Colour:** one of eight, always with `face-ink` (`#10262b`), the same in light and dark. The lowest contrast is 9.17:1.

  | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
  | --- | --- | --- | --- | --- | --- | --- | --- |
  | `#f2c09f` | `#f0d47c` | `#c5dc9a` | `#9fdcc4` | `#9fd3e8` | `#b9c6f5` | `#dcbcf0` | `#f3b5c6` |

- **Which colour:** FNV-1a, 32 bits, over the UTF-8 bytes of the account ID, modulo 8, plus 1. So a person has the same colour on web and
  mobile, also after changing their name.
- **The colour means nothing.** Two people can share it, and the initials too. Only the name says who it is. Never write "the green one", use
  the colour for a state, or leave out the name to save space.
- **Text size** in the face: 14, 16, 28 and 80 for the four sizes. In weight 700.
- While a picture loads, and if it fails, the initials are shown.

**On the map** the middle of the face is the place. Your own face says "You". A place is a square pin with an icon, so it does not look like a
person. When faces would cover each other, show one marker with the number of people, and open the list when it is pressed. The list below the map always
has everybody, so nobody needs the map to find out who shares.

**Pictures need a decision first.** The API has `avatarUrl`, but no way to upload a picture, and it accepts any https address. Loading it
would show the address of every member's device to a site that another member chose. The web app blocks such pictures today, and
that should stay. Until there is an answer, every face shows initials.

## Navigation

**Member web, from 1024 wide:** a sidebar, 248 wide. On top the open group with its pages: overview, Photos, Expenses, Events, Map, Calls. Then the
other groups. At the bottom Notifications, Debts, Profile.

**Member web below 1024, and mobile:** four tabs at the bottom: Groups, Notifications, Debts, Profile. A group opens as a list of its pages, and
each page has Back in the top bar. The top bar has the title and at most one action.

- A feature that the rules switch off is not in the menu. Its address says that it is switched off.
- A page that is not built yet gets no menu item.
- While you share your location, a bar with "Stop sharing" is on every page. It is never hidden behind a menu.
- An incoming call and a running call cover the tabs. A running call always shows Leave.

**Administration:** the same sidebar with Reports, Accounts, Groups, Organizations, Rules, Audit log. Its name is "CircleUp admin", so the two apps are
not mixed up. Made for a laptop. Below 1024 the menu goes behind a button, and tables become rows.

## Screens

> **Open:** the titles of CU-119 to CU-132 and CU-135 to CU-139 are only in the tracker, not in this repository. The lists below come from the
> API (`gateway/openapi/openapi.v1.json`) and the [business rules](../requirements/business-rules-v1.md). They have their own
> numbers. Pranesh needs to match them to the task IDs.

Every screen has the states loading, empty, error and "you may not do this". Mobile also has "no connection".

### Member web

| | Screen | State |
| --- | --- | --- |
| W1 | Start, sign in, registration, invitation from a link, account unavailable | Built |
| W2 | Groups, new group | Built |
| W3 | Group overview, members, leave | Built. Today a list of buttons and cards. "What is going on" is new |
| W4 | Invitations of a group | Built |
| W5 | Photos, upload | Built |
| W6 | Expenses: list, one expense, add, change, payments | Built |
| W7 | Debts of all groups | Built |
| W8 | Events: list, one event, plan, change | Built. "Change the end" of an event that has started comes when this design is applied |
| W9 | Map, sharing, pins | In review, PR #32 |
| W10 | Profile, contacts, organizations | Built |
| W11 | Calls: start, join, in a call | CU-117 and CU-118. An incoming call that rings on every page is a later task |
| W12 | Notifications, and what to be told about | API is there. No task known to me |

### Mobile (CU-119 to CU-132)

| | Screen | What is special on a phone |
| --- | --- | --- |
| M1 | Sign in, registration | Opens the sign-in page of the system browser |
| M2 | Invitation from a link | The link opens the app. Without a session: sign in first, then the invitation |
| M3 | Account unavailable | Only sign out |
| M4 | Groups, new group, your invitations | The first tab |
| M5 | Group overview | A list of its pages with one line of news each |
| M6 | Members, invite people, leave, hand over the group | A face for each member |
| M7 | Photos, one photo, add photos | Camera or photo library. Progress for each file |
| M8 | Expenses: list, one expense, add, change | Number keys for amounts |
| M9 | Payments: propose, confirm, reject, cancel | |
| M10 | Debts of all groups | A tab. Also works after leaving a group |
| M11 | Events: list, one event, answer, plan, change | |
| M12 | Map with large faces, pins | The list lies below the map |
| M13 | Share location: 15 minutes, 1 hour, 4 hours | Says who sees it and until when, before the device asks for permission |
| M14 | Incoming call | Large face. Microphone and camera as switches, Join, Decline |
| M15 | In a call, start a call | Up to 8 people. Microphone, camera and Leave are at least 56 high |
| M16 | Notifications | A tab. A notification opens its page |
| M17 | What to be told about | Switches for push, email, SMS and each kind |
| M18 | Profile, email and phone, organizations | A tab |
| M19 | Sign out everywhere, delete account | Says what is deleted and what stays |
| M20 | Report a person, group, photo or event | From the menu of the thing itself |

Ask for a permission (location, camera, microphone, photos, notifications) only when it is needed, and first say why. If it is refused, the
page still works and shows the way to the settings. Whether sharing goes on while the app is in the background is not decided in this document.

### Administration (CU-135 to CU-139)

| | Screen | Who, and what matters |
| --- | --- | --- |
| A1 | Sign in, "you are no administrator" | |
| A2 | Reports: list by status | Organization administrators: reports from groups of their organization. Platform administrators: all others |
| A3 | One report: start the review, look at or delete the reported photo, resolve or dismiss | Looking at the photo is a button that says it is written to the audit log. A closed report cannot be opened again: say so before |
| A4 | Accounts: list, search | Limited to what the administrator may see |
| A5 | One account: suspend, reinstate | Platform administrators only. Needs a reason. Ends calls and sharing within 5 seconds |
| A6 | Groups: list, search, one group, suspend, reinstate | |
| A7 | Organizations: list, new, change | |
| A8 | One organization: members, roles, invitations | The last administrator cannot leave or step down |
| A9 | Rules in force, for everybody, a region or an organization | Shows the wider limit beside each value |
| A10 | Rule editor | Changed values are marked and show the old one. Says what will happen, needs a reason. If somebody else published in between: show it, keep the entries |
| A11 | Earlier versions of the rules | Who, when, why |
| A12 | Audit log | Who, what, when, why. Read only |

An action that this administrator may not do is not shown. The server still decides.

## Taking it over into the web app (step C)

In its own PR, through `globals.css` and the shared components.

| Today in `globals.css` | New |
| --- | --- |
| `page`, `surface` | `page` for both, `side` for the sidebar |
| `ink`, `muted`, `line`, `accent`, `on-accent`, `tint`, `danger`, `danger-tint` | Same name, new value |
| | New: `side`, `field`, `warn`, `warn-tint`, `face-ink`, `face-1` to `face-8` |

- Fields and ordinary buttons use `line` as border today. They change to `field`.
- The security policy allows no inline styles in production. The colour of a face is therefore a class, not a `style`.
