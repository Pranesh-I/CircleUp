# feat/circle-day

| Task | Status | Notes |
| --- | --- | --- |
| CU-260: Circle Day, contract and server | Open | Built and tested automatically. The online server does not have it yet |
| CU-261: Circle Day on the website | Open | Built and tested automatically. Not yet tried by hand |
| CU-262: Circle Day in the phone app | Open | Built and tested automatically, except the screens themselves. No phone build has it yet. Noticing the arrival with the screen off has to be tried by hand |

**What it does.** The page of an event becomes the page of its whole day.

- **Before:** what will appear here. A meeting point can be chosen on the map, and "Directions" opens a map app.
- **On the way,** from 12 hours before the start: "I'm on my way" says yes to the event and, if wanted, shares the location with the group for at most 15 minutes, 1 hour or 4 hours. The page
  shows who is on the way, how far they have to go, and who has arrived. Within 150 metres of the meeting point the arrival is noticed and sharing stops.
- **During:** photos and expenses of that time appear by themselves.
- **After:** a story card with friends, photos, money spent and who was first, and who owes whom.

**Privacy:** the Event service stores only the step (on the way, arrived) and its two times, never a position. Positions stay in the Location service with its old rules. The steps are deleted
with the account, and when the event is moved. Nothing leaves CircleUp unless somebody shares the story or opens the directions.

**Contract:** only additions (approved by Pranesh on 31 December): `GetCircleDay` and `SetJourney`, and a period for the lists of photos and expenses. The comparison with `main` passed.

**Database:** migration `0005` of the Event service adds the table `journey` and changes nothing else. Going back to `0004` loses only who was on the way.

**Order:** update the server first, then the phone app. The new phone app cannot open an event on an old server.
