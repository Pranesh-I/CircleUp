# Checklist: the account functions, CU-200 to CU-207

For the person who tests, with the real services, on phone and web. Write **PASS** or **FAIL** over **NOT RUN**, with what you saw. Nobody has tried any of this yet.
A step counts as PASS only if everything in "Must happen" happened. Phone and web must run release commit `5071603` or newer.

## Before you start

- **New test accounts, never a demo account,** for everything marked **TEST**. Each needs an invitation from an organization to register.
- For CU-200 three people in one group: the owner, the person who starts the call, and one more.
- For CU-207 a second organization, made in the admin portal, that invites the address the test account signs in with.
- Phone: USB cable and Wi-Fi, as in the [phone checklist](phone-checklist-26-december.md).

## The functions

| Task | Do this | Must happen | Phone | Web |
| --- | --- | --- | --- | --- |
| CU-200 | A member who is not the owner starts a call, the others join. Look for "End call for everybody" | The starter and the owner have it, the third person does not | NOT RUN | NOT RUN |
| CU-200 | Press it, then "Keep call". Press it again, then "End call" | First the call goes on. Then everybody is out | NOT RUN | NOT RUN |
| CU-201 | Report a member, a photo of somebody else, an event of somebody else, and the group (not as its owner) | "Your report was sent." All four are in the admin portal, with reason and text | NOT RUN | NOT RUN |
| CU-202 | Change your name in the profile, then look on the other device | The new name is there, also in the group's members | NOT RUN | NOT RUN |
| CU-203 **TEST** | Add an address in the profile, and enter a wrong code. The address cannot be removed again | It is "Not verified". The page promises no code, and says that the code is wrong or has expired | NOT RUN | NOT RUN |
| CU-204 | Add an expense of 100 for three people, equally. Then one by percentage | The shares stand next to the names while you type, and are the same after saving | NOT RUN | NOT RUN |
| CU-206 | Switch off "Incoming calls" in Settings, close the app, and let somebody call. Then switch it on and repeat | First the phone stays silent, then it rings. The other device shows the same choice | NOT RUN | NOT RUN |
| CU-207 **TEST** | Decline one invitation of an organization. Accept another one | The first is gone. The second organization is in the list | NOT RUN | NOT RUN |
| CU-207 **TEST** | Leave that organization | It is gone from the list. Your groups are still there | NOT RUN | NOT RUN |
| CU-205 **TEST** | Sign in on the phone and in two browsers. Share your location, then "Sign out on all devices" | Sharing stops. All three are signed out as soon as they are used | NOT RUN | NOT RUN |
| CU-205 **TEST** | Sign in again on each of them | It works everywhere. Watch the second browser: it may keep saying "Your session ended" | NOT RUN | NOT RUN |

## Last: delete the test account

| Do this | Must happen | Phone | Web |
| --- | --- | --- | --- |
| **TEST**, one account for each column. "Delete my account" or "Delete account" in the profile, type DELETE | Signed out at once. Signing in again says that the account is not active | NOT RUN | NOT RUN |

It cannot be undone. The sign-in at Cognito stays until an operator deletes it.

**Not a fault:** a closed phone that still rings after "Sign out on all devices", and a code that never arrives. Both are [known limits](../requirements/known-limits.md).
