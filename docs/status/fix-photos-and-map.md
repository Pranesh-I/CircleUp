# fix/photos-and-map

Asked by Pranesh on 28 December, after trying the new design.

| ID | What | State |
| --- | --- | --- |
| CU-215 | Web map: tries a failed connection again, keeps old parts, and loads again by itself | Built. Unit tests passed |
| CU-216 | Web photos: several at once, no caption, the newest at the bottom | Built. Browser tests run in the PR |
| CU-217 | Web: the group's photo and banner are chosen on the device and count at once, without the album | Built. Browser tests run in the PR |
| CU-218 | Phone: the same as CU-216 and CU-217, with the camera as a second choice | Built. Unit tests, types and style passed. Not tried on a phone yet |

**How a group's picture stays out of the album.** The server knows only photos of the album. So a picture that is added in the settings carries the caption `circleup:group-picture`,
and web and phone leave those out of the album. When it is replaced or removed, it is deleted. A photo of the album that was chosen in the old way is never deleted.
Its space still counts for the group. An older app shows such a picture in the album.

**The empty map of 28 December.** The web server got `UNABLE_TO_VERIFY_LEAF_SIGNATURE` from the map provider for some minutes, then everything worked again with the provider's
real certificate. What replaced the certificate is not proven: the antivirus AVG did so for other addresses on 26 December. The checks of certificates stay on.

**On a laptop** the web offers only files. A browser on a phone offers the camera too. A camera window inside the web page is not built.
