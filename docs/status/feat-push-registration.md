# feat/push-registration

| Task | Status | Notes |
| --- | --- | --- |
| CU-232: the phone registers for notifications again whenever the app opens or returns to the front | Open | Code and its 6 tests pass. Not yet in an app build, and not yet tried on the phone |

**What happened on 29 December (IST):** at 10:15 Google refused the phone's address, and the server removed it, as it should. The app
registered again only at 10:23:46. The messages before that had no phone to go to. The app remembered that it was registered and did not tell the server again.

**Not known:** why Google refused the address after the app update.
