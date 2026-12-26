# Status: feat/admin-motion

| Task | State | What |
| --- | --- | --- |
| CU-210 | Done | Dark look, movement, menu, hold button and notes as shared parts of the admin portal |
| CU-211 | Done | Used on the pages: overview, users, groups, rules, reports, organizations, audit log |

Checked with `npm run verify` in `apps/admin` and with pictures of the pages in both looks. Not tried against the real services yet.

Changed for the person who uses it: the actions on a member of an organization are behind three dots, and what cannot be undone must be held for 0.8 seconds.
