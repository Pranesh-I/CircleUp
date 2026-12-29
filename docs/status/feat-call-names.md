# feat/call-names

## CU-255: a ringing call names the group and the caller

| Part | Status |
| --- | --- |
| Call sends the ID of the person who started the call. Notification looks up both names just before it sends the push message | Code and tests done |
| "Show names and messages" also covers calls. Off: no name is looked up, and none goes to Google | Code and tests done |
| The phone's notification and its page on the locked screen show the names | Code done. **Open:** not yet tried on the phone |

**Ringing never waits for names:** they have one second. Without them the phone rings as before.
**Kept nowhere else:** the names are not stored by Notification, not listed in the app and not logged. The caller's ID is erased when the last push message has ended.
**A call that an event starts** names only the group.

**Contract, approved by Pranesh on 29 December:** the internal `GetGroupName` of Group, for Notification only, and Notification as a caller of
Identity's `GetProfilesForService`. No migration. An older app ignores the names.

**Order of an update:** Group, Identity and Notification before Call. An older Notification would show the caller's ID in the list of notifications.
