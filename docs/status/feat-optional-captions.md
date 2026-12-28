# feat/optional-captions

Asked by Pranesh on 28 December.

| ID | What | State |
| --- | --- | --- |
| CU-226 | Web and phone: each chosen photo can get a caption before it is added. It is optional. Nothing changed on the server | Built. Unit tests, types and style passed. Browser tests run in the PR. Not tried on a phone yet |

After an attempt that failed, the caption of that photo stays as it was sent, because the next attempt continues the first one. A caption cannot be changed after the photo was added.
