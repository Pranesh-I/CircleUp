# feat/push-registration

| Task | Status | Notes |
| --- | --- | --- |
| CU-232: the phone asks for a new push address when Google has refused the old one | Open | Code and tests are done. Not yet in an app build, and not yet tried on the phone |

**Problem, 29 December (IST):** Google refused the phone's address at 10:15 and 10:36 (`UNREGISTERED`), and the server removed the phone each time.
The phone then registered the same address again: it equals the one in the backup of 09:58, and a test request to Google, which delivers nothing, still
refused it at about 10:40. Firebase on the phone keeps such an address, so every later notification failed too.

**Solution:** the app remembers its device ID, also while it is closed. If the server gives the same address another ID, the server had removed the phone. The app
then deletes the address, asks for a new one and registers that. It registers each time it opens or returns to the front.

**Limits:** the notification that finds the dead address is lost. The phone recovers the next time the app is opened.

**Not known:** why Google dropped the address.

**With the app that is installed now:** signing out and in again also gives a new address.
