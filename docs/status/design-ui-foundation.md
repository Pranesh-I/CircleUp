# design/ui-foundation

From `release/v1.0.0` at 607881d. Status values: OPEN, DONE.

| Step | Status |
| --- | --- |
| A: three directions | DONE. Pranesh chose A, with the large faces of B on the map and the incoming call. The three directions are not in this branch |
| B: design document | DONE, waits for review. `docs/design/README.md`, `tokens.css`, `reference.html` and one font with its licence |
| C: apply it to the web screens | OPEN. PR #32 is merged. Starts after this PR is merged, in its own PR |

## Checked

- Contrast of every pair in `README.md`, calculated from `tokens.css`: lowest text pair 5.44:1 (`muted` on `tint`, light).
- `reference.html` in Chromium, light and dark: lowest contrast of its text 5.94:1. No button, link, field or switch is smaller than
  44 x 44. Nothing is cut off.
- No app code changed, so `npm run verify` was not run. Not checked: a real phone, a screen reader, text at 200%.

## Open points for Pranesh

1. The titles of CU-119 to CU-132 and CU-135 to CU-139 are not in the repository. The screen lists come from the API and the business rules
   and still have to be matched to the task IDs.
2. Profile pictures: the API takes any https address and has no upload. Until this is decided, every face shows initials.
3. Notifications have an API and a place in the menu, but no web task that I know of. The menu item stays out until the page exists.
