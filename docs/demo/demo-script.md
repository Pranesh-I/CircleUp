# Demo script for two people

For the review on 28 December 2026. One person uses the web app, the other the phone. Rehearse it once on 27 December, after the
[test sheet](test-sheet-27-december.md).

- **Web** is the person at the laptop. They own the group and are also a platform administrator.
- **Phone** is the second person, with a different account.
- Words in **bold** are on the screen exactly like this, in `apps/web` or `apps/admin` at `82a95ad`.
- **TO CONFIRM** marks every phone step. The phone screens are not built yet. The step says what has to happen, with the screen number of
  the [design](../design/README.md) (M1 to M24). "Web:" gives the name of the same button in the web app; the phone may use another.

**If the phone is not ready:** Phone uses the web app in a private window or a second browser, with the "Web:" buttons. Say so in the
demo: that shows two people, but not the mobile app.

## Before the audience comes

| # | Check | Ready when |
| --- | --- | --- |
| 1 | The stack, the web app and the admin portal run from the same commit. Write the commit down | All services are `healthy` |
| 2 | Web app: `STORAGE_ORIGIN`, `MAP_ORIGIN` and `LIVEKIT_ORIGIN` are set, and LiveKit runs | A group has the pages **Photos**, **Expenses**, **Events**, **Map** and **Calls**, and the map shows streets (needs internet) |
| 3 | Admin portal on `http://localhost:3200`. How it reaches the real gateway is [still open](#open-before-the-demo) | **Continue to sign in** leads to a page that says "You are a platform administrator." |
| 4 | Both accounts are registered, are 18 or older and have a verified address. Web is a platform administrator | Both can sign in |
| 5 | In the admin portal, under **Rules**, all five features are **On** | No **Off** in the list |
| 6 | The browser may use location, microphone and camera for `localhost:3000` | A test call works |
| 7 | One JPEG under 10 MB on the laptop, one photo on the phone | |
| 8 | Phone on the USB cable. **TO CONFIRM:** ports for the API (9490), photos (9480) and calls (7442), and how sound and video reach the phone | The phone shows the groups of its account |
| 9 | Headphones for one of the two, against echo | |
| 10 | No build or other heavy work on the laptop. On 25 December this threw people out of calls | |
| 11 | Windows open: the web app, and the admin portal at **Rules** | |

**Pages do not update by themselves.** After the other person has done something, reload. Exceptions: the live positions on the map, and
what happens inside a call. The group's page and **Calls** also update when you come back to the window.

## 1. Group

| Step | Who | Does | Must appear |
| --- | --- | --- | --- |
| 1.1 | Web | Opens `http://localhost:3000`, clicks **Sign in** and signs in at Cognito | **Your groups** |
| 1.2 | Phone | **TO CONFIRM** (M1): signs in with their own account | Their list of groups |
| 1.3 | Web | Clicks **Create a group**. **Name**: "Weekend trip". Clicks **Create group** | The page **Invite people to Weekend trip** |
| 1.4 | Web | Enters Phone's verified address in **Email address or phone number**, clicks **Send invitation** | "We are sending an invitation to …", and an entry under **Open invitations**. No email arrives: there is no provider yet |
| 1.5 | Phone | **TO CONFIRM** (M5): opens their invitations and joins. Web: **Groups**, then **Join group** under **Invitations for you** | The invitation names the group and Web. After joining, the group opens |
| 1.6 | Web | Clicks **Back to Weekend trip** | **Active**, "2 members", and Phone's name under **Members** |

Another way for 1.4: **Create invitation link**, then **Copy link** ("Copied."). In this setup the link starts with
`http://localhost:3000`, so whether it opens on the phone (M3) is **TO CONFIRM**.

## 2. Location

| Step | Who | Does | Must appear |
| --- | --- | --- | --- |
| 2.1 | Web | Clicks **Map** | The map, and "Nobody shares their location now." under **Live** |
| 2.2 | Web | Under **Share your location**: leaves **15 minutes**, ticks **Show my location to everybody in Weekend trip**, clicks **Start sharing** | At the top: "You share your location with Weekend trip", the end time and **Stop sharing**. Web's face on the map and in the list |
| 2.3 | Phone | **TO CONFIRM** (M9): opens the map | Web's face, without a reload |
| 2.4 | Phone | **TO CONFIRM** (M10): shares for 15 minutes. The app says who sees it and until when, before the phone asks for permission. Web: **Start sharing** | On the laptop, Phone appears under **Live** without a reload. **Show on map** moves the map there |
| 2.5 | Web | Clicks **Stop sharing** | The bar at the top disappears. On the phone Web disappears within 5 seconds |
| 2.6 | Phone | **TO CONFIRM** (M10): stops. Web: **Stop sharing** | On the laptop: "Nobody shares their location now." |

Both sit in one room, so the two faces lie on top of each other on the map. The list under **Live** shows them separately.

## 3. Photos

| Step | Who | Does | Must appear |
| --- | --- | --- | --- |
| 3.1 | Web | Clicks **Photos**, chooses the JPEG at **Photo**, writes a **Caption (optional)**, clicks **Add photo** | "Uploading…", "Checking the photo…", then "Your photo was added." The preview may say "Preview is being prepared" for a few seconds |
| 3.2 | Phone | **TO CONFIRM** (M12): opens the photos | The same photo with its caption and Web's name |
| 3.3 | Phone | **TO CONFIRM** (M11): adds a photo from the camera or library. Web: **Add photo** | Progress, then the photo in the album |
| 3.4 | Web | Reloads and clicks Phone's photo | The large photo with Phone's name, **Download** and **Close** |
| 3.5 | Web | Clicks **Download**, then **Close** | A file `circleup-….jpg` in the downloads |

## 4. Expense

| Step | Who | Does | Must appear |
| --- | --- | --- | --- |
| 4.1 | Web | Clicks **Expenses**, then **Add an expense** | The form. The currency is INR |
| 4.2 | Web | **What was it for?** "Dinner". **Amount in INR**: `1250.00`. **Who paid?** themselves. **Equally**, both ticked. Clicks **Add expense** | "Dinner", "INR 1,250.00, paid by …", **Divided equally**, INR 625.00 for each |
| 4.3 | Phone | **TO CONFIRM** (M13): opens the expenses | Dinner, and that they owe Web INR 625.00 |
| 4.4 | Phone | **TO CONFIRM** (M14): records a payment of INR 625.00. Web: **Record a payment**, then **Record payment** | That Web has to confirm it. The debt stays until then |
| 4.5 | Web | Clicks **Expenses**, reloads | Under **Your debts in this group**: "… paid you INR 625.00. Is that right?" |
| 4.6 | Web | Clicks **Confirm**, and **Confirm** again in the question | Under **Balances** both are **Even**. **All payments** shows the payment as **Confirmed** |

Say: CircleUp records who paid what. It moves no money.

## 5. Call

| Step | Who | Does | Must appear |
| --- | --- | --- | --- |
| 5.1 | Web | Clicks **Calls**, then **Start a video call** | "Nobody is in the call yet.", the switches **Microphone** (on) and **Camera** (off) |
| 5.2 | Web | Switches **Camera** on, clicks **Join call** | **You are in the call**, their own picture, and "It rings for …" with Phone's name |
| 5.3 | Phone | **TO CONFIRM** (M19): joins within 45 seconds, before it stops ringing. Whether the phone rings without a push provider is open. Web: **Open call**, then **Join call** | Both see and hear each other |
| 5.4 | Web | Switches **Microphone** off and on again | On the phone: Web's microphone is off, then on |
| 5.5 | Phone | **TO CONFIRM** (M18): speaks | On the laptop: **Speaking** under Phone's name |
| 5.6 | Web | Clicks **End call for everybody**, then **End call** | **Calls**, with the call and both names under **Earlier calls**. On the phone the call is over |

## 6. Event

| Step | Who | Does | Must appear |
| --- | --- | --- | --- |
| 6.1 | Web | Clicks **Events**, then **Plan an event** | The form |
| 6.2 | Web | **Title** "Trip meeting", **Start** tomorrow at 18:00, **Start an audio call**, reminder **1 hour before**. Clicks **Plan event** | The event with "An audio call starts" and "1 hour before" |
| 6.3 | Phone | **TO CONFIRM** (M16): opens the event and answers yes. Web: **Yes** | Their answer is marked |
| 6.4 | Web | Reloads | "Yes (1)" with Phone's name |
| 6.5 | Web | Clicks **Start a call now**, then **Start call** | "The call was requested. It rings for the members in a moment." and the event is **Started** |
| 6.6 | Web | Clicks **Go to calls**, then **Open call** and **Join call**. If there is no call yet, reloads after a few seconds | "An event started this call.", then **You are in the call** with the microphone off |
| 6.7 | Phone | **TO CONFIRM** (M19): joins. Web: **Open call**, then **Join call** | Both are in the call. **Stay in it for part 7** |

## 7. A rule change without a release

Web and Phone are still in the call. Put the admin portal next to the web app. The rule counts for **every group on this stack**.

| Step | Who | Does | Must appear |
| --- | --- | --- | --- |
| 7.1 | Web | Says that nothing will be installed, built or restarted from here on | |
| 7.2 | Web, admin portal | Under **Rules**, card **Features**, next to **Calls**: clicks **Switch off** | "Switch calls off for …?" and "Running calls end within 5 seconds, and nobody can start or join one." |
| 7.3 | Web, admin portal | **Reason**: "Demo". Clicks **Switch off now** | "Published. Version … counts from now on, without a restart." **Calls** is **Off** |
| 7.4 | Both | Do nothing. **TO CONFIRM** for the phone | Within 5 seconds both are out of the call |
| 7.5 | Web | Opens **Calls** in the web app | "Calls are switched off for this group." No button to start one |
| 7.6 | Web | Opens **Photos** | The album still works: only calls are off |
| 7.7 | Web, admin portal | Next to **Calls**: **Switch on**, **Reason** "Demo over", **Switch on now** | A new version, and **Calls** is **On** |
| 7.8 | Web | Reloads **Calls** in the web app | **Start an audio call** and **Start a video call** are back. The old call does not resume |
| 7.9 | Web, admin portal | Clicks **Earlier versions**, then **Audit log** in the menu | Both versions with name, time, reason and what changed. In the log twice **Published rules** |

**Do not end the demo before 7.7.** Otherwise calls stay off for everybody.

## If something goes wrong

| What | Do |
| --- | --- |
| Something of the other person is missing | Reload |
| No street map | Go on: the list under **Live** and **Pins** shows everything |
| The call does not connect, or somebody falls out | **Join again** or **Join call** once. Then go on with part 6, but plan the event with **Notify everybody**, and use **Photos** instead of **Calls** in part 7 |
| "These rules changed in between" in the admin portal | Look at the version it shows, then press the button again |
| Phone or cable fails | Continue with the second browser, and say so |

Part 7 with **Photos**: switch it off, and the album says "Photos are switched off for this group." Then switch it on again.

## Do not claim

- That email, SMS or push messages arrive. There is no provider.
- That CircleUp is deployed. Everything runs on one laptop.
- That eight people, 4G, the time targets or 5,000 users were tested, unless the test sheet says **PASS**.
- That a step works on the phone that was shown in a browser.

## Open before the demo

1. **Every phone step.** When the mobile app is merged, replace "TO CONFIRM" with its real button names and go through it once.
2. **Admin portal with the real services.** The repository has no instructions for starting it next to the stack. Its default gateway address,
   `https://api-gateway:8080`, exists only inside the Docker network.
3. **Cognito:** `http://localhost:3200/auth/callback` and `http://localhost:3200/` must be registered for the web client. Pranesh checks this.
4. This script was written from the code. **Nobody has gone through it with the real services yet.**
