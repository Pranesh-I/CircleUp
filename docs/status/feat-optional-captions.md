# feat/optional-captions

Asked by Pranesh on 28 December.

| ID | What | State |
| --- | --- | --- |
| CU-226 | Web and phone: each chosen photo can get a caption before it is added. It is optional. Nothing changed on the server | Built. Unit tests, types and style passed. Browser tests run in the PR. Not tried on a phone yet |
| CU-227 | Request limits: 600 requests a minute for each account, half of them at once. Above that the gateway answers 429 with `Retry-After` | Built. Gateway tests passed |
| CU-228 | Block a user, on the web and the phone: from a chat, the list of members or an invitation. Unblock in Settings or in the list of members | Built. Group tests passed. Not tried by hand |
| CU-229 | Unread messages on Home, in the lists and on the Chat button, and one push message for each group until its chat is opened. A switch for it in the notification settings | Built. Group and Notification tests passed. Not tried on a phone |
| CU-230 | Polls with 2 to 10 options and one vote each. Closing one shows the winner, which can become an event | Built. Event tests passed. Not tried by hand |
| CU-231 | Folders for photos: create, rename, delete, move photos, add photos to the open folder. Deleting a folder keeps its photos | Built. Media tests passed. Not tried by hand |

CU-228 to CU-231 add to the contract (approved by Pranesh on 28 December) and need three migrations that only add: Group `0012`, Event `0004`, Media `0004`. The running demo was not changed.

The browser tests of the web app run in the PR. The phone app has unit tests, but no build with these functions exists yet.

After an attempt that failed, the caption of that photo stays as it was sent, because the next attempt continues the first one. A caption cannot be changed after the photo was added.
