# Status: `feat/redesign-admin`

The new design for the admin portal. The branch starts from `release/v1.0.0` with PR #48 (design values) and #49 (colour of a group) in it.

| Part | State |
| --- | --- |
| Colours, fonts (Baloo 2, Inter), dark sidebar with a narrow form, buttons, fields, cards, tables | DONE |
| Overview with numbers, "Needs you" and the rules in force | DONE |
| Users and Groups with Suspend and Reinstate in the list | DONE |
| Reports as cards, Rules and the rule editor in cards | DONE |
| Organizations and Audit log (not in the design, kept) | DONE, in the new look |

## Differences from the design

- **The numbers are never estimated.** The API does not count, so the overview reads one page of 100. More is shown as "100+".
- "Send a warning" and "Time to reach the minimum size" are not built, so they are not shown. "Close group" is called "Suspend", because that is what it does.
- The list of groups has no owner and no storage, because the API does not send them. "Open the app" is left out: the portal does not know the address of the member app.
- Rules are changed on their own page, as before, with a check and a reason before anything counts.
- Light only, like the other two apps.

## Checks

See the pull request. **NOT RUN:** with the real services, a screen reader.
