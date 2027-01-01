# feat/remind-mute-memories

| Task | Status | Notes |
| --- | --- | --- |
| CU-263: remind somebody of a debt | Open | Built for server, website and phone, and tested automatically. Not yet tried by hand |
| CU-264: mute one group | Open | Built for server, website and phone, and tested automatically. Silence on a real phone has to be tried by hand |
| CU-265: "On this day" | Open | Built for website and phone, and tested automatically, except the phone's screen itself. Not yet tried by hand |

**Remind.** Next to a debt, the person who gets the money presses "Remind". The other one gets "Hey Ravi, ₹500 is pending in Goa trip 😄". Once in 24 hours, never for money whose payment already
waits for an answer. The amount comes from the server, never from the app.

**Mute.** A switch on the page "Members" of a group. Phones stay silent for this group and its calls do not ring. Everything still appears in CircleUp, and nobody else is told.

**On this day.** The album shows photos from a week, a month or some years ago, with the event of that day: "1 year ago: Goa trip 📸". Nothing new is stored, and no service was changed for it.

**Database:** Expense `0004` adds the table `payment_reminder`. Notification `0005` adds the muted groups. Both change nothing else.

**Order:** update the server first, then the phone app.
