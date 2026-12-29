# Status: feat/web-photo-delete (addition to CU-113)

Deleting photos in the web app, from `release/v1.0.0` at c2d8bd2, built on laptop 2. Decided on 26 December 2026. The same for the phone is part of
CU-128 on `feat/mobile-photos`. Status values: OPEN, DONE, BLOCKED.

| Task | Status | Evidence (in `apps/web/tests`) |
| --- | --- | --- |
| CU-113, deleting a photo | DONE against the fakes | `e2e/photos.spec.ts` |

Not run against the real gateway, Group, Media or storage.

## How it works

- An open photo has "Delete photo" for the person who added it and for the group's owner. Nobody else sees it, and Media checks it again.
- It asks first. Afterwards the photo is gone for everybody in the group, and its space is free.
- A photo that is already gone counts as deleted, for example after a lost answer.
- `src/server/bff-routes.ts` now lets this request through. No API, protobuf or service was changed.

## Acceptance criteria

1. The uploader and the owner can delete a photo after a question. Other members do not see the button.
2. The album and the space used are up to date afterwards, also after the last photo.
3. A refusal leaves the photo in place and is explained.

## Known limit

- While photos are switched off for a group, the album cannot be opened, so nothing can be deleted there. The API would allow it.
