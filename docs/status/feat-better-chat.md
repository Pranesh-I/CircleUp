# feat/better-chat

| Task | Status | Notes |
| --- | --- | --- |
| CU-241: reply to a message | Open | Website, phone app and Group service are built, and their tests passed. Only the ID of the message above is stored, never its words. Not yet tried by hand between website and phone |
| CU-242: reactions | Open | As above. Six kinds, one for each person and message. No notification, and not counted as unread |
| CU-243: edit a message | Open | As above. Only the author, for 15 minutes. "edited" stands beside the time |
| CU-244: photos in the chat | Open | As above. Up to 10 at once, one message each, with the words on the first one. They go into the album, so its limits and the removal of location data stay as they are |

**Contract:** opened once for all four, only additions (approved by Pranesh on 31 December). The comparison with `main` passed.

**Database:** migration `0013` of the Group service adds three columns and the table `chat_reactions`. It changes no message. The version of the service from before still works with it.
Going back to `0012` removes reactions and the links to photos, and shows messages that were only a photo as deleted.

**Order:** update the server first, then the phone app. A phone app from before shows a photo without words as an empty message.

**Tests on 31 December, on the laptop:** Group service 351, gateway 76, contract package 156 and phone app 477 passed. Of the website's 306 unit tests, 305 passed. The other one ("stops
somebody who copies the map") sends 610 requests and needs 6 to 7 seconds on this laptop, but may take 5. With more time it passes, and without this change it is as slow. The website's
chat tests in the browser all passed, but not all in one run: the first pages after a start sometimes took longer than the tests wait.
