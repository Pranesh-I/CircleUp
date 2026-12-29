# feat/public-sign-up

Decided by Pranesh on 28 December: anybody may sign up, there is one administrator, and organizations are out of sight for now.

| ID | What | State |
| --- | --- | --- |
| CU-219 | Identity: registration without an organization's code. A verified address and the age rules are still checked on the server | Built. The first sign-up with a real new email address is open |
| CU-220 | Web: no code, no organization box, no organizations in the profile | Built |
| CU-221 | Phone: the same | Built. Not tried on a phone yet |
| CU-222 | Admin portal: no organizations in the menu, lists and rules | Built. The pages stay under `/organizations` |
| CU-223 | Inviting a phone number: a link that the owner sends with WhatsApp, or on the phone also as a text message | Built. Not tried on a phone yet |
| CU-224 | Web: the note about the age is hidden | Built |
| CU-225 | Web and phone: the profile takes only email addresses, because no code could reach a phone number | Built. Not tried on a phone yet |

**Not built: signing up with a phone number.** The user pool accepts only email addresses, and AWS cannot change that in an existing pool. It needs a new pool, in which everybody has to
register again, and a paid SMS provider. Identity already accepts a verified phone number.

**No SMS provider.** Twilio's trial (read on 28 December, <https://www.twilio.com/docs/usage/trials>) has 100 messages in all, for 30 days, to at most 5 numbers verified before, and only with
Twilio's own example texts. A code or an invitation of CircleUp cannot be sent with it.

**Needed before anybody can sign up:** self-registration in the Cognito user pool, with verification of the email address. Pranesh switches it on.

**Contract:** unchanged. `organization_invitation_token` was never marked as required. No migration.

**Data:** nothing is deleted or moved. Accounts and groups of "CircleUp Pilot" stay as they are, and so do rules that were set for it.
