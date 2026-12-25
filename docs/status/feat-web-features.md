# Status: feat/web-features (Wave 4, Track D, PR 1)

Tasks CU-110, CU-113 and CU-114, from `release/v1.0.0` at 0852b6d. Status values: OPEN, DONE, BLOCKED. DONE means every
criterion below was met and its tests ran and passed **against the fakes**. The criteria were written for this track, because the
repository defines none per task. They derive from the [business rules](../requirements/business-rules-v1.md), the
[API contracts](../api-contracts.md) and the status files of Group and Media.

**The fakes do not prove that the real services work.** They check every request and response against the frozen OpenAPI document
and follow the rules of Group, Media and the storage proxy as read from their code. Nothing here has run against the real gateway,
Group, Media or storage. The coordination chat tests that later.

| Task | Status | Evidence (in `apps/web/tests`) |
| --- | --- | --- |
| CU-110 | DONE | `e2e/members.spec.ts`, `unit/contact.test.ts` |
| CU-113 | DONE | `e2e/photos.spec.ts`, `unit/config.test.ts` |
| CU-114 | DONE | `e2e/upload.spec.ts`, `unit/photo-upload.test.ts` |

On 24 December 2026, on macOS with Node 24: `npm run verify` passed in full (contract, lint, unit, build with type check, browser
tests in Chromium). Other browsers, screen readers and real phones were not tested.

The same day `release/v1.0.0` at `ba1346a` (with Event) was merged into this branch, and `npm run verify` passed in full again, once, on
the merged code.

## Needs a decision

- **Deleting photos.** The API has `DeletePhoto`, but no task asks for a screen. Without one, members of a full album cannot make room.
- **Two duplicates remain possible** after a lost answer, because Group and Media do not store idempotency keys: a second message for
  one invitation to an address, and a second reservation of space, which ends by itself after 20 minutes. The web app sends the right key.

## For whoever runs this with the real services

- Set `STORAGE_ORIGIN` to the same address as Media's `CIRCLEUP_S3_PUBLIC_ENDPOINT`, locally `http://localhost:9480`, and start the
  opt-in `object-storage-edge` with `CIRCLEUP_WEB_ORIGIN` set to the web app. `localhost` and `127.0.0.1` are different origins.
- The setting is optional, because `tests/e2e/mvp/server.mjs` starts the app without it. Then the security policy is as strict as
  before, and the album says that photos are not set up.
- Worth checking there: a photo of nearly 10,000,000 bytes (the web app waits 10 seconds for each answer, then asks again), two
  photos at once, an expired link, and a real phone photo with a location in it.

## How it works

- **Links to photos** are asked for right before use and exist only in memory. A link that fails is replaced once. Then the person decides.
- **Upload:** reserve space, `PUT` the bytes to storage, complete. After an unclear outcome the next attempt continues where the last
  one stopped, so no photo is added twice. After a clear refusal or a cancellation the space is given back. When Media is
  busy, the app asks again 4 times over 15 seconds.
- **The proxy's own refusals carry no CORS header,** so the browser cannot tell an expired link from a lost connection. After
  14 minutes the app therefore asks for a new link without trying the old one.
- **Removing somebody twice** succeeds: a 404 with `NOT_A_MEMBER` means that they are already gone.
- **No `loading.tsx`.** It made missing pages answer 200 and turned an API failure into an uncaught error in the browser. Links show
  the loading state instead.

## Known limits

- One photo at a time. Leaving the page stops the transfer, and its space is held for up to 20 minutes.
- No picture is shown before it is uploaded: that would need `blob:` in the security policy.
- Downloading holds the file in memory, because browsers ignore the file name of a download from another origin.
- In production, the storage address may be one that Amazon shares between customers, if links are path-style. A bucket address of
  its own would be stricter.

## Acceptance criteria

### CU-110

1. The owner invites by email address or phone number, sees open invitations and withdraws them. A bad address is explained at the
   field. The page never says whether an address belongs to an account.
2. The owner removes a member and hands the group over. Both ask first and say what will happen. Other members see neither.
3. Every member can leave, also in a suspended group. An owner with other members is told to hand the group over first. The only
   member is told that leaving closes the group.
4. A refusal, a lost answer and a double click lead to the right state and an explanation.

### CU-113

1. Members see a paged album with previews, who added each photo and when, and the space used. A missing preview appears when it is ready.
2. A photo opens in full size and can be downloaded. Links are not stored, logged or shown.
3. Expired links, deleted photos, an ended membership, a disabled feature and an empty album are handled and explained.
4. The security policy allows one exact storage address from the configuration, for pictures and transfers only.

### CU-114

1. The file goes from the browser straight to storage, with exactly the signed headers and no cookie or token.
2. A wrong type, an empty file and more than 10,000,000 bytes are refused before anything is sent. The server's refusals are explained.
3. Expired link, full album, lost connection, lost answer, double click and cancelling neither lose the entry nor add a photo twice
   nor keep space reserved.
