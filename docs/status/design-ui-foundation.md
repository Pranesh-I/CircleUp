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

## Decided by Pranesh, 25 December 2026

1. The task titles are known. `docs/design/README.md` has them since step C, and marks the screens that no task covers.
2. Faces show initials only in V1. Pictures from `avatarUrl` stay blocked.
3. A web notifications page has no task yet. It stays out of the menu.
