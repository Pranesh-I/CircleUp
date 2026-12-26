# Report of the night, 26 December 2026

For Pranesh. Laptop 1 worked alone. Nothing was merged, no data was deleted, `main` and the running stack are unchanged, and nothing cost money.

## First three things in the morning

1. **Plug in the phone and unlock it.** It was no longer connected at 03:03 and at 04:30, so **the new app with photos is not installed yet**. Then tell Claude "phone is ready".
   Claude connects the ports and installs it. Your sign-in stays.
2. **Do the demo** with the [phone checklist](../demo/phone-checklist-26-december.md). Web `localhost:3000`, admin portal `localhost:3200`.
3. **Say yes or no to the merges** below.

## Pull requests that need your yes

In this order. #47 comes first, because #50 stands on it.

| PR | What | Checks |
| --- | --- | --- |
| [#47](https://github.com/Pranesh-I/CircleUp/pull/47) | Phone: ringing, groups, map, location | Look at the demo first: it has never been used on a phone |
| [#50](https://github.com/Pranesh-I/CircleUp/pull/50) | Phone: photos, fonts, drawing library | Passed here. GitHub runs no checks, because it does not go to the release branch directly |
| [#48](https://github.com/Pranesh-I/CircleUp/pull/48) | Design values, documents only | 16 of 16 passed |
| [#49](https://github.com/Pranesh-I/CircleUp/pull/49) | Contract: the colour of a group | 16 of 16 passed |
| [#51](https://github.com/Pranesh-I/CircleUp/pull/51) | Web: delete a photo | 16 of 16 passed. The running web app gets it only with a stack update |
| [#53](https://github.com/Pranesh-I/CircleUp/pull/53) | Web: shared parts of the new look | **Draft. Do not merge yet.** The other pages follow |
| [#52](https://github.com/Pranesh-I/CircleUp/pull/52) | Phone: the new look, invitations | **Draft. Do not merge yet.** First try it on the phone |

## Finished

| What | Where |
| --- | --- |
| Notification service restarted alone, healthy, push is on. The image from before is kept | Running stack |
| Admin portal on port 3200 against the real services. The page opens; **nobody has signed in yet** | Container `circleup-admin` |
| Demo app with photos and every native part | `C:\CircleUp-demo-files\circleup-59136a1-photos.apk` |
| The new look as an app, to try **after** the demo | `C:\CircleUp-demo-files\circleup-redesign-preview.apk` |
| Phone's new look: Home, group pages, calls, incoming call, Settings, Profile, sign-in | `feat/mobile-redesign` |
| **Required gap:** invitation link from the phone with the share menu, also right after creating a group | `feat/mobile-redesign` |
| Web's new look, shared parts and the frame of a group | `feat/redesign-web` |
| Plan, phone checklist, [start page](../demo/start-demo.md), [known limits](../requirements/known-limits.md) | `docs/night-26-december` |

Checksums (SHA-256): demo app `0217a28c77ce315ead2ae3dff3709d020ba9ffcc568b4924d90ef1d9c3397dbc`, new look
`650360f469bc439ecf65077c6f305e3ac1030c658dcd099c8e8bfce52fe3d697`. Both have the same name on the phone, so one replaces the other. **Demo first.**

## Tested

- Phone, demo version and new look: contract, types, lint, unit tests and bundle passed.
- New look of the phone: pictures of 23 pages in a browser with sample data. That shows the layout, not that it works.
- New look of the web: `web-verify` passed on GitHub, with all browser tests. On this laptop single tests run out of time, with the old design too.
- The running stack at 04:06: 16 services healthy, web, admin portal and gateway answer.

**Not tested:** everything on the real phone since the ringing version. Photos, map, sharing, expenses, events and the new look have never been used on it.

## Failed or not done

| What | Reason |
| --- | --- |
| Installing the demo app with photos | The phone was not connected |
| `test_500_sessions_are_answered_well_within_a_second` in the Group service | Failed once here while the Android build used the computer. It passed in GitHub's checks of PR #49 |
| `UpdateGroup` with the colour on the server | Not part of tonight. Until then every group has the colour that belongs to its ID |
| Start of the demo after a full restart | Written, not tested. It needs you |
| Browser tests of the web on this laptop | 3 of 126 ran out of time in the last run. The old design fails in the same way here. On GitHub all pass, so trust those |

## The demo network

- The phone reaches the laptop **through the USB cable**. The addresses in the app are `localhost`, so the laptop's IP address and the room's Wi-Fi do not matter for
  sign-in, calls, photos or location. After every reconnection of the cable the ports must be set again.
- **Both need the internet** for sign-in. The phone also needs it for the map and for ringing while it is locked.
- **Corrected in the morning:** calls failed twice with mobile data only and connected with Wi-Fi. So for the review the phone needs a Wi-Fi, or the hotspot of a **second**
  phone that the laptop joins too. To be tested before 28 December.

## My questions

| Question | What I did until you answer |
| --- | --- |
| Which email address should a **third, separate admin account** have? | Two accounts exist, one of them is an administrator. Use the administrator on the laptop and the other one on the phone |
| The contract got only the group's colour, not its photo, banner and rules. Is that right? | Those are extras, and extras are dropped first. They can be added later |
| Links from the phone lead to `localhost:3000`, which opens only on the laptop. Is that enough for the demo? | Yes for now. On the phone, "Open an invitation link" accepts the copied link |
| Should Accept in the app turn on the microphone at once and leave the camera off? | Yes, as in the notification. The design has no switches there |

## For the Mac

Start with the required gaps: Report button, ringing on every page, times in one's own time zone. Then `feat/redesign-web`: its status page
`docs/status/feat-redesign-web.md` says what is there and what is missing.
