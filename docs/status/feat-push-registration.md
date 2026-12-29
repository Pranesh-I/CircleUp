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

## CU-254: every message notifies, with names and words

| Part | Status |
| --- | --- |
| Every message notifies everybody who has not seen it. Before, only the first one until the chat was opened | Code and tests done |
| The wait before a notification is 3 seconds, not 5. Open chats ask every 2 seconds, so less would notify people who are reading | Code and tests done |
| Messages have their own Android channel, "Messages", that appears at the top of the screen. They wake a sleeping phone | Code done. **Open:** not tried on the phone |
| The notification shows group, author and up to 200 letters. "Show names and messages" in Settings hides them, on phone and web | Code and tests done |
| No notification for the chat on the screen. Opening a chat takes its notification away | Code and tests done. **Open:** not tried on the phone |

**Found on 29 December:** the messages of 12:20 to 12:22 and of 12:28 (IST) were never sent to the phone, because of the rule "once until the chat is read". The one of 12:27:46 arrived
at 12:27:54 with the app closed.

**Contract, approved by Pranesh on 29 December:** `Preferences.hide_previews`. Migration `0004` of Notification only adds two columns.
**Privacy:** the words are kept apart from the notification, are never listed or logged, and are erased when the last push message has ended. Somebody who hides them: they are not sent to Google.
**Not built:** names in the notification of a call. That needs two more additions to the contract between the services.
