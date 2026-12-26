# Result of the demo on 26 December 2026

**Pranesh's result for the phone: works.** Given as one answer for the whole [checklist](phone-checklist-26-december.md), not for each step. So the table says what the stored data
shows, and what still needs a look.

| What | Version |
| --- | --- |
| Phone app | `59136a1`, installed at 08:58, signed for development, connected by USB cable and Wi-Fi |
| Services, web, admin | The images that now also have the tag `:demo-fallback` |

| Part | Result | Evidence |
| --- | --- | --- |
| The phone as a whole | PASS | Pranesh's word |
| Photos | PASS | 2 photos added by one account, the last at 09:03 |
| Expense | PASS | 1 added at 09:05 |
| Payment | PARTIAL | 1 recorded at 09:05. The other person has **not confirmed** it |
| Event | PASS | 1 event, 2 people answered "Yes" |
| Location and pin | PASS | 1 sharing that was stopped, 1 pin |
| Call between laptop and phone | PARTIAL | See below |
| Call of at least 3 minutes with the phone | **NOT RUN** | The longest one today had both people in it for 25 seconds |
| Admin switches calls off and on, and handles a report | **NOT RUN** | No sign of it |

## Calls of the day

| Started | Kind | Both in the call | What happened |
| --- | --- | --- | --- |
| 09:07:00 | Video | No | Only one person |
| 09:07:15 | Video | 24 s | |
| 09:07:58 | Audio | 25 s | |
| 09:15:53 | Video | 25 s | |
| 09:19:48 | Video | 10 s | |

"In the call" is what the call server reported. It does not prove sound and picture: in some of these the phone said "We could not connect you to the call", because its Wi-Fi was off
([known limits](../requirements/known-limits.md)). **There was no call after 09:20**, so none since the laptop's restart at 10:09.

## After the update in the afternoon

The Group service with its database, the gateway and the website were updated at about 15:10, and the phone got the new design at 17:27.

| What | Version |
| --- | --- |
| Phone app | `1c10c5e`, release build, signed for development |
| Group service and gateway | Images `:group-update` |
| Web and admin | `circleup-web:settings`, `circleup-admin:redesign` |

| Part | Result | Evidence |
| --- | --- | --- |
| Sign-in on the web | PASS | Pranesh's word, after AVG got one more exception ([start-demo.md](start-demo.md)) |
| Change the group's colour on the web, see it on the phone | PASS | Pranesh's word |
| Short call from the laptop to the phone | PASS | Pranesh's word. Both joined by 17:37:34, and it was ended at 17:37:53, so about 19 seconds |
| The new phone screens | PASS | Pranesh's word. No crash in the first minutes |
| Call of at least 3 minutes with this build | **NOT RUN** | |
| Invitation, and a change of the group, from the phone | **NOT RUN** | |
| Admin portal after the update | **NOT RUN** | |

The gateway answered no request with a server error in the 90 minutes before 17:45.
