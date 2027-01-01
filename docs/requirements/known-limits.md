# Known limits of the review version

One list for the review of 28 December 2026. Every demo adds what failed or did not run. State: 26 December, before the first full demo.

## What people notice

| Limit | Why |
| --- | --- |
| CircleUp sends no text messages | Every provider costs money in real use. For a phone number, the owner sends a ready invitation link from their own phone or with WhatsApp. Invitations by email are delivered where a mail account is set up (`infra/compose/email.yaml`) |
| No code is delivered for a new email address or phone number, so it stays unverified | The same: no mail account is set up, and there is no SMS provider. The pages do not promise a code |
| After "Sign out on all devices" another phone may still ring for calls until CircleUp is opened on it | The sessions end, but the server keeps the phone's address for notifications. Both apps say so |
| Only six kinds of notification have a switch: incoming call, group invitation, event changed, event reminder, event started, new message | The services send no other kinds to phones, so a switch for them would do nothing |
| An invitation link leads to the web app on this laptop | CircleUp runs only here. On the phone, copy the link and use "Open an invitation link" |
| The minimum age is 18. An administrator cannot set it lower | An approved rule |
| Signing up, signing in and the profile take an email address, not a phone number | The Cognito user pool accepts only email addresses, and AWS cannot change that in an existing pool. Codes by SMS cost money |
| At most 50 emails a day for new sign-ups and forgotten passwords | The limit of Cognito's own mail sender, for the whole AWS account. More needs Amazon SES |
| The date of birth is what the person typed. No document is checked | Checking an identity document is planned for later (Pranesh, 28 December). The server refuses everybody whose date says under 18 |
| Organizations are not shown in the apps | Decided on 28 December. The server still has them, and the admin portal keeps their pages under `/organizations`, outside the menu |
| "Fewer payments" is only a suggestion | People settle what they owe each other directly, and the other person confirms it |
| Chat has text only: no editing, no reporting of a single message | Not built |
| Every new message brings a notification, but the phone keeps only the newest one of each group. Never as email or SMS | So that a busy group does not fill the phone |
| With "Show names and messages", the group's name, the author's name and up to 200 letters of a message, and the group's and the caller's name of a call, pass through Google's notification service. The switch is on until somebody turns it off | Decided by Pranesh on 29 December. CircleUp itself erases them as soon as they have been sent |
| A message that is deleted later stays in a notification that is already on a phone | Not built |
| The names on a ringing call also show on the locked screen, whatever the phone's own setting for private notifications says. "Show names and messages" hides them. A call that an event starts names the group only | Like other calling apps. The caller is not a person there |
| If the names are not known within a second, the phone rings without them | Ringing must not wait |
| Blocking somebody hides their chat messages and their invitations inside CircleUp. It does not stop an invitation by email or link, and calls, photos, events and expenses of shared groups work as before | Both people stay members, and a group has to stay complete for everybody |
| A poll cannot be changed or opened again, and has no closing time | Not built |
| A photo is in one folder at most, and a folder has no folders inside | Kept simple |
| An open chat asks the server every 2 seconds | Simple and reliable for a demo. It was not tested with many people |
| A photo sent in the chat is in the album of the group too, and uses its space. Deleting the message does not delete the photo | The album keeps the rules for size, space, location data and who may look. The apps say so before a message is deleted |
| If a photo was uploaded but its message was removed before it was sent, the photo stays in the album | It can be deleted there |
| After 15 minutes a message cannot be edited, only deleted. What it said before an edit is not kept | A later change could turn the meaning of the answers around |
| An open chat learns about a deleted message at once, but a quote of a message that is not loaded changes only when the chat is opened again | The reply itself does not change when the message above it does |
| Somebody can be reminded of a debt once in 24 hours, and only while they are in the group. Nobody sees whether the reminder was read | So that nobody is pestered |
| With "Show names and messages", the name of the person who asks, the amount and the group's name pass through Google's notification service | The same switch as for chat and calls |
| A muted group is silent on all devices of the account. There is no muting for some hours only. Its calls do not ring, but they can be joined inside CircleUp | Kept simple |
| "On this day" goes by when a photo was added to CircleUp, not by when it was taken | The place and time inside a photo are removed when it is uploaded |
| "Online now" can stay for about two minutes after somebody has left | The apps report once a minute |

## Where it runs

- **It runs locally on one laptop and is not deployed.** There is no address on the internet, so there was no test over 4G.
- The phone app is a file for installing. It is in no app store. There is no iPhone version.
- The phone reaches the laptop through a USB cable.
- For the demo the map comes directly from OpenFreeMap. So that provider sees the phone's address and the area it shows. The approved design wants it to come through our own server.

## Size and speed

| Limit | Evidence |
| --- | --- |
| **5,000 users and 500 calls at the same time were not reached and not tested** | [Requirements and their tests](requirement-tests.md), NFR-04 |
| Request limits count per signed-in account and in the memory of each gateway process. They do not stop a flood from people who are not signed in | A flood has to be stopped in front of the gateway, which needs a deployment |
| One process of the gateway serves 192 live streams | [Status of Location](../status/feat-location.md) |
| With 1,000 people sharing their location, the check took 0.85 to 1.39 seconds, with a limit of 1 second. **In one of three runs it ended most of the sharing** | [Requirements and their tests](requirement-tests.md), "Known limit" |
| The times for joining, location, connecting a call and a 10 MB photo were not measured | To be measured in the demos of 26 and 27 December |

## Circle Day

- Photos belong to a day by the time they were added to the group, not by the time they were taken. The page collects them until 24 hours after the event.
- Two events of a group on the same day show the same photos and expenses.
- "Who owes whom" is the balance of the whole group, not of one day.
- The website notices an arrival only while the page of the event is open. The phone also notices it with the screen off, but not after the app was closed completely. "I'm here" always works.
- Without a meeting point on the map there are no distances, and nobody's arrival is noticed automatically.

## Operation

- No dashboards. The online server sends an email when it breaks. It looks at itself, so the failure of the whole server is only told if the alarm in AWS was created.
- No independent penetration test.
- A backup was restored once. That was not timed, and photos were not part of it.
- The online server makes a backup once a day while it is on, and keeps it on the same disk. Whoever deletes the server deletes the backups too.

## From the demos

| Date | Step | Result | Reason |
| --- | --- | --- | --- |
| 26 December | Phone answers a call, on mobile data only | FAIL, 2 of 2 | No connection for sound and picture. In the first attempt port 7881 was also closed. The likely cause of the second is that the mobile network gives the phone no usable IPv4 address; not proven |
| 26 December | Phone answers a call, Wi-Fi on | Connected, 1 of 1 | About 10 seconds long. The call of 3 minutes is still open |
